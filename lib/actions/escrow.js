'use server';

// Server Actions for contractor escrow. Reads and manual bookkeeping run lib/core/escrow.js as the signed-in
// user (RLS); Stripe steps (funding checkout, transfers, payout onboarding) happen here, on the server only,
// with amounts taken from the database plan, never from the browser.
import * as core from '@/lib/core/escrow';
import { elevated } from '@/lib/db';
import { runAction } from '@/lib/server/action';
import { createFundingCheckout, escrowStripeEnabled, onboardingLink, transferPayouts } from '@/lib/server/escrow-stripe';
import { sql } from '@/lib/server/pg';

const wrap = (name, fn) => async (...args) => runAction(() => fn(...args), { name: `escrow:${name}` });

/** Live linking uses server privileges: the invited email may belong to someone outside the org so far. */
async function liveLink(contractorId, email) {
  return elevated(async () => {
    const profile = await sql.one('SELECT id FROM public.profiles WHERE lower(email) = ?', [email]);
    if (!profile) return false;
    await sql.one('SELECT private.link_contractor_accounts(?) AS n', [profile.id]);
    return Boolean((await sql.one('SELECT user_id FROM public.contractors WHERE id = ?', [contractorId]))?.user_id);
  });
}

export async function getEscrowConfig() {
  return { data: { demo: false, stripe: escrowStripeEnabled() } };
}

const getEscrowOverviewAction = wrap('overview', core.getEscrowOverview);
const getEscrowProjectAction = wrap('project', core.getEscrowProject);
const getContractorsAction = wrap('contractors', core.getContractors);
const getContractorPortalAction = wrap('portal', core.getContractorPortal);
const inviteContractorAction = wrap('invite', (values) => core.inviteContractor(values, liveLink));
const updateContractorComplianceAction = wrap('compliance', core.updateContractorCompliance);
const addSubcontractorAction = wrap('add-sub', core.addSubcontractor);
const addProjectMemberAction = wrap('add-member', core.addProjectMember);
const createEscrowProjectAction = wrap('create', core.createEscrowProject);
const addMilestoneAction = wrap('add-milestone', core.addMilestone);
const setMilestoneSplitAction = wrap('split', core.setMilestoneSplit);
const setProjectStatusAction = wrap('status', core.setProjectStatus);
const submitMilestoneAction = wrap('submit', core.submitMilestone);
const decideMilestoneAction = wrap('decide', core.decideMilestone);
const openDisputeAction = wrap('dispute', core.openDispute);
const postDisputeMessageAction = wrap('dispute-message', core.postDisputeMessage);
const resolveDisputeAction = wrap('resolve', core.resolveDispute);
const recordLienWaiverAction = wrap('waiver', core.recordLienWaiver);
const proposeChangeOrderAction = wrap('change-order', core.proposeChangeOrder);
const decideChangeOrderAction = wrap('change-order-decide', core.decideChangeOrder);
const refundHeldFundsAction = wrap('refund', core.refundHeldFunds);

/** With Stripe on, funding goes through Checkout (posted by the webhook); otherwise it is recorded manually. */
const fundProjectAction = wrap('fund', async (projectId, values = {}) => {
  if (!escrowStripeEnabled()) return core.recordManualFunding(projectId, values);
  const quote = await core.fundingQuote(projectId);
  if (quote.amount_cents <= 0) throw new Error('This project is fully funded');
  const detail = await core.getEscrowProject(projectId);
  const me = await sql.one('SELECT auth.uid() AS id, (SELECT email FROM public.profiles WHERE id = auth.uid()) AS email, private.current_org_id() AS org_id');
  const session = await createFundingCheckout({ quote, project: detail.project, orgId: me.org_id, userId: me.id, email: me.email });
  return { url: session.url, message: 'Opening secure checkout…' };
});

const releaseMilestoneAction = wrap('release', async (milestoneId) => {
  const plan = await core.planMilestoneRelease(milestoneId);
  if (!escrowStripeEnabled()) return core.postMilestoneRelease(plan);
  const transfers = await transferPayouts({
    payees: plan.payees, transferGroup: plan.transfer_group, milestoneId, projectId: plan.project.id, keyPrefix: `release-${milestoneId}`,
  });
  return core.postMilestoneRelease(plan, { transfers, method: 'stripe' });
});

const releaseRetainageAction = wrap('retainage', async (projectId) => {
  const plan = await core.planRetainageRelease(projectId);
  if (!escrowStripeEnabled()) return core.postRetainageRelease(plan);
  const transfers = await transferPayouts({
    payees: [{ ...plan.payee, amount_cents: plan.amount_cents }], transferGroup: plan.transfer_group, milestoneId: null,
    projectId, keyPrefix: `retainage-${projectId}`,
  });
  return core.postRetainageRelease(plan, { transferId: transfers[plan.payee.contractor_id], method: 'stripe' });
});

/** Payout onboarding link for a contractor: the landlord (for any of theirs) or the contractor (for itself). */
const payoutOnboardingAction = wrap('onboarding', async (contractorId) => {
  if (!escrowStripeEnabled()) throw new Error('Online payouts are not switched on for this site yet');
  const contractor = await sql.one('SELECT id, org_id, company_name, email, stripe_account_id, user_id FROM public.contractors WHERE id = ?', [contractorId]);
  if (!contractor) throw new Error('Contractor not found');
  const role = (await sql.one('SELECT private.org_role() AS role'))?.role;
  const self = (await sql.one('SELECT auth.uid() AS id')).id === contractor.user_id;
  if (!self && role !== 'admin' && role !== 'landlord') throw new Error('Contractor not found');
  return { url: await onboardingLink(contractor) };
});

// 'use server' modules may only export async functions.
export async function getEscrowOverview(...args) {
  return getEscrowOverviewAction(...args);
}
export async function getEscrowProject(...args) {
  return getEscrowProjectAction(...args);
}
export async function getContractors(...args) {
  return getContractorsAction(...args);
}
export async function getContractorPortal(...args) {
  return getContractorPortalAction(...args);
}
export async function inviteContractor(...args) {
  return inviteContractorAction(...args);
}
export async function updateContractorCompliance(...args) {
  return updateContractorComplianceAction(...args);
}
export async function addSubcontractor(...args) {
  return addSubcontractorAction(...args);
}
export async function addProjectMember(...args) {
  return addProjectMemberAction(...args);
}
export async function createEscrowProject(...args) {
  return createEscrowProjectAction(...args);
}
export async function addMilestone(...args) {
  return addMilestoneAction(...args);
}
export async function setMilestoneSplit(...args) {
  return setMilestoneSplitAction(...args);
}
export async function setProjectStatus(...args) {
  return setProjectStatusAction(...args);
}
export async function submitMilestone(...args) {
  return submitMilestoneAction(...args);
}
export async function decideMilestone(...args) {
  return decideMilestoneAction(...args);
}
export async function openDispute(...args) {
  return openDisputeAction(...args);
}
export async function postDisputeMessage(...args) {
  return postDisputeMessageAction(...args);
}
export async function resolveDispute(...args) {
  return resolveDisputeAction(...args);
}
export async function recordLienWaiver(...args) {
  return recordLienWaiverAction(...args);
}
export async function proposeChangeOrder(...args) {
  return proposeChangeOrderAction(...args);
}
export async function decideChangeOrder(...args) {
  return decideChangeOrderAction(...args);
}
export async function refundHeldFunds(...args) {
  return refundHeldFundsAction(...args);
}
export async function fundProject(...args) {
  return fundProjectAction(...args);
}
export async function releaseMilestone(...args) {
  return releaseMilestoneAction(...args);
}
export async function releaseRetainage(...args) {
  return releaseRetainageAction(...args);
}
export async function payoutOnboarding(...args) {
  return payoutOnboardingAction(...args);
}
