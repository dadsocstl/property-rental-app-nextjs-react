import 'server-only';
import { getSiteUrl } from '@/lib/site';
import { sql, withService } from '@/lib/server/pg';
import { stripeIsLive } from '@/lib/server/demo';
import { getStripe } from '@/lib/stripe';

// Stripe Connect for milestone payments: SEPARATE CHARGES AND TRANSFERS.
//   * Contractors onboard as connected accounts with the Express Dashboard; the platform pays Stripe fees
//     and carries negative-balance liability (controller.fees.payer / losses.payments = 'application').
//     They only need the `transfers` capability: they are paid by the platform, they never charge anyone.
//   * The landlord pays the platform (Checkout -> PaymentIntent, ACH bank debit preferred for large amounts)
//     with transfer_group = escrow_project_<id>. Funds sit in the platform balance until a milestone is
//     released, then a Transfer per payee goes to the contractor's connected account (same transfer_group).
//   * Destination charges cannot hold funds for later release, which is why this pattern is used.
// Amounts always come from the database (lib/core/escrow.js); the webhook posts what Stripe reports.

/** Large deposits go by ACH (lower fees, no card limits); smaller ones may also use a card. */
export const CARD_LIMIT_CENTS = Number(process.env.ESCROW_CARD_LIMIT_CENTS) || 500_000;

export const escrowStripeEnabled = () => Boolean(getStripe()) && process.env.ESCROW_STRIPE_ENABLED === 'true';

async function isSampleOrg(orgId) {
  if (!orgId) return false;
  const row = await sql.one('SELECT is_sample FROM public.organizations WHERE id = ?', [orgId]);
  return Boolean(row?.is_sample);
}

async function isSampleProject(projectId) {
  if (!projectId) return false;
  const row = await sql.one(
    `SELECT o.is_sample
       FROM public.escrow_projects p
       JOIN public.organizations o ON o.id = p.org_id
      WHERE p.id = ?`,
    [projectId]
  );
  return Boolean(row?.is_sample);
}


export async function createFundingCheckout({ quote, project, orgId, userId, email }) {
  if (await isSampleOrg(orgId) && (!getStripe() || stripeIsLive())) {
    return { simulated: true, id: `cs_demo_escrow_${project.id}`, livemode: false, label: 'Demo (simulated — no live charge)' };
  }
  const stripe = getStripe();
  const methods = quote.amount_cents > CARD_LIMIT_CENTS ? ['us_bank_account'] : ['us_bank_account', 'card'];
  const metadata = { kind: 'escrow_funding', project_id: String(project.id), org_id: String(orgId ?? ''), user_id: userId };
  return stripe.checkout.sessions.create(
    {
      mode: 'payment',
      customer_email: email || undefined,
      payment_method_types: methods,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: 'usd',
            unit_amount: quote.amount_cents,
            product_data: { name: `Milestone funding: ${project.title}`.slice(0, 120), description: 'Held until milestones are approved' },
          },
        },
      ],
      payment_intent_data: { transfer_group: quote.transfer_group, metadata, description: `Escrow funding, project ${project.id}` },
      metadata,
      success_url: `${getSiteUrl()}/admin/escrow/${project.id}?funding=started`,
      cancel_url: `${getSiteUrl()}/admin/escrow/${project.id}`,
    },
    { idempotencyKey: `escrow-fund-${project.id}-${quote.amount_cents}-${Math.floor(Date.now() / 600000)}` }
  );
}

/** One Transfer per payee; the idempotency key makes a retried release reuse the same transfer. */
export async function transferPayouts({ payees, transferGroup, milestoneId, projectId, keyPrefix }) {
  if (await isSampleProject(projectId) && (!getStripe() || stripeIsLive())) {
    const transfers = {};
    for (const payee of payees) transfers[payee.contractor_id] = `tr_demo_${payee.contractor_id}`;
    return transfers;
  }
  const stripe = getStripe();
  const transfers = {};
  for (const payee of payees) {
    if (!payee.stripe_account_id || !payee.payouts_enabled) {
      throw new Error(`${payee.company_name} has not finished payout onboarding yet`);
    }
    const transfer = await stripe.transfers.create(
      {
        amount: payee.amount_cents,
        currency: 'usd',
        destination: payee.stripe_account_id,
        transfer_group: transferGroup,
        description: milestoneId ? `Milestone ${milestoneId} release` : `Retainage release, project ${projectId}`,
        metadata: { kind: 'escrow_release', project_id: String(projectId), milestone_id: String(milestoneId ?? ''), contractor_id: String(payee.contractor_id) },
      },
      { idempotencyKey: `${keyPrefix}-${payee.contractor_id}` }
    );
    transfers[payee.contractor_id] = transfer.id;
  }
  return transfers;
}

/** Creates the contractor's Express connected account if needed and returns a one-time onboarding link. */
export async function onboardingLink(contractor) {
  if (await isSampleOrg(contractor.org_id) && (!getStripe() || stripeIsLive())) {
    return { simulated: true, url: null, label: 'Demo contractor onboarding is simulated — no live Stripe Connect account is created.' };
  }
  const stripe = getStripe();
  let accountId = contractor.stripe_account_id;
  if (!accountId) {
    const account = await stripe.accounts.create(
      {
        country: 'US',
        email: contractor.email || undefined,
        business_profile: { name: contractor.company_name, product_description: 'Construction and property services' },
        controller: {
          stripe_dashboard: { type: 'express' },
          fees: { payer: 'application' },
          losses: { payments: 'application' },
          requirement_collection: 'stripe',
        },
        capabilities: { transfers: { requested: true } },
        metadata: { contractor_id: String(contractor.id), org_id: String(contractor.org_id) },
      },
      { idempotencyKey: `escrow-account-${contractor.id}` }
    );
    accountId = account.id;
    await withService(() => sql.run('UPDATE public.contractors SET stripe_account_id = ? WHERE id = ? AND stripe_account_id IS NULL', [accountId, contractor.id]));
  }
  const link = await stripe.accountLinks.create({
    account: accountId,
    type: 'account_onboarding',
    refresh_url: `${getSiteUrl()}/contractor?onboarding=retry`,
    return_url: `${getSiteUrl()}/contractor?onboarding=done`,
  });
  return link.url;
}

const post = (row) =>
  sql.run(
    `INSERT INTO public.escrow_ledger (org_id, project_id, milestone_id, contractor_id, entry_type, debit_account, credit_account,
       amount_cents, memo, method, stripe_object_id, idempotency_key)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'stripe', ?, ?) ON CONFLICT (idempotency_key) DO NOTHING`,
    [row.org_id, row.project_id, row.milestone_id ?? null, row.contractor_id ?? null, row.entry_type, row.debit, row.credit,
      row.amount_cents, row.memo, row.stripe_object_id, row.key]
  );

/**
 * Webhook side (service role, signature already verified). Every write is keyed by the Stripe object id, so
 * duplicate and out-of-order deliveries are harmless. Returns true when the event was an escrow event.
 */
export async function applyEscrowEvent(event) {
  const object = event.data.object;
  if (event.type.startsWith('payment_intent.')) {
    if (object.metadata?.kind !== 'escrow_funding') return false;
    const projectId = Number(object.metadata.project_id);
    await withService(async () => {
      const project = await sql.one('SELECT id, org_id FROM public.escrow_projects WHERE id = ?', [projectId]);
      if (!project) return;
      const base = { org_id: project.org_id, project_id: project.id, stripe_object_id: object.id };
      const amount = object.amount_received || object.amount;
      if (event.type === 'payment_intent.processing' || event.type === 'payment_intent.succeeded') {
        await post({ ...base, entry_type: 'funded', debit: 'escrow_clearing', credit: 'owner_funding', amount_cents: amount,
          memo: event.type === 'payment_intent.processing' ? 'Bank payment initiated (settling)' : 'Payment received', key: `pi-funded-${object.id}` });
      }
      if (event.type === 'payment_intent.succeeded') {
        await post({ ...base, entry_type: 'held', debit: 'escrow_held', credit: 'escrow_clearing', amount_cents: object.amount_received,
          memo: 'Funds settled and held', key: `pi-held-${object.id}` });
      }
      if (event.type === 'payment_intent.payment_failed') {
        const funded = await sql.one("SELECT 1 AS ok FROM public.escrow_ledger WHERE idempotency_key = ?", [`pi-funded-${object.id}`]);
        const held = await sql.one("SELECT 1 AS ok FROM public.escrow_ledger WHERE idempotency_key = ?", [`pi-held-${object.id}`]);
        if (funded && !held) {
          await post({ ...base, entry_type: 'refunded', debit: 'owner_funding', credit: 'escrow_clearing', amount_cents: object.amount,
            memo: 'Bank payment failed', key: `pi-failed-${object.id}` });
        }
      }
    });
    return true;
  }
  if (event.type === 'transfer.created' || event.type === 'transfer.reversed') {
    if (object.metadata?.kind !== 'escrow_release') return false;
    await withService(async () => {
      if (event.type === 'transfer.created') return; // posted by the release itself (idempotency key release-*)
      const project = await sql.one('SELECT id, org_id FROM public.escrow_projects WHERE id = ?', [Number(object.metadata.project_id)]);
      if (!project || !object.amount_reversed) return;
      await post({ org_id: project.org_id, project_id: project.id, milestone_id: Number(object.metadata.milestone_id) || null,
        contractor_id: Number(object.metadata.contractor_id), entry_type: 'reversed', debit: 'escrow_held', credit: 'contractor_payout',
        amount_cents: object.amount_reversed, memo: 'Transfer reversed', stripe_object_id: object.id,
        key: `tr-reversed-${object.id}-${object.amount_reversed}` });
    });
    return true;
  }
  if (event.type === 'account.updated') {
    const ready = Boolean(object.payouts_enabled) && object.capabilities?.transfers === 'active';
    await withService(() => sql.run('UPDATE public.contractors SET payouts_enabled = ? WHERE stripe_account_id = ?', [ready, object.id]));
    return true;
  }
  return false;
}

export const ESCROW_EVENTS = ['payment_intent.processing', 'payment_intent.succeeded', 'payment_intent.payment_failed',
  'transfer.created', 'transfer.reversed', 'account.updated'];
