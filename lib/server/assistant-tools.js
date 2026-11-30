import 'server-only';
import * as admin from '@/lib/core/admin';
import * as escrow from '@/lib/core/escrow';
import * as renter from '@/lib/core/renter';
import * as documents from '@/lib/core/documents';
import { currentUser } from '@/lib/db';
import { sql } from '@/lib/server/pg';
import { WORKFLOW_TOOLS } from '@/lib/workflows/agent-tools';

// Tools the voice/text assistant can call. Each runs inside withUser() for the person in the conversation,
// so the database applies tenant isolation and ABAC; a tool never sees more than that person could in the app.
// Answers are short, speakable summaries (amounts in dollars), not raw rows.

const dollars = (cents) =>
  (Number(cents ?? 0) / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const isManager = (user) => user?.role === 'admin' || user?.role === 'landlord';

export const TOOLS = {
  async whoami() {
    const user = await currentUser();
    return {
      name: user?.username ?? null,
      organization: user?.org_name ?? null,
      role: user?.role ?? 'user',
      can_manage_properties: isManager(user),
    };
  },

  async my_lease() {
    const account = await renter.getRenterAccount();
    if (!account.tenant) return { found: false, message: 'No tenant record is linked to this account.' };
    const lease = account.lease;
    return {
      found: Boolean(lease),
      property: lease?.property_name ?? null,
      unit: lease?.unit_name ?? null,
      start_date: lease?.start_date ?? null,
      end_date: lease?.end_date ?? null,
      monthly_rent: lease ? dollars(lease.rent_cents) : null,
      rent_due_day: lease?.due_day ?? null,
    };
  },

  async my_balance() {
    const account = await renter.getRenterAccount();
    if (!account.tenant) return { found: false, message: 'No tenant record is linked to this account.' };
    const open = (account.charges ?? []).filter((c) => c.status !== 'paid' && c.status !== 'waived');
    return {
      found: true,
      balance_due: dollars(account.balanceCents),
      open_charges: open.slice(0, 6).map((c) => ({ period: c.period, due_date: c.due_date, balance: dollars(c.balance_cents), status: c.status })),
      last_payment: account.payments?.[0]
        ? { date: account.payments[0].paid_on, amount: dollars(account.payments[0].amount_cents) }
        : null,
      how_to_pay: 'Pay online from the Renter page (card or bank account).',
    };
  },

  async my_tickets() {
    const account = await renter.getRenterAccount();
    if (!account.tenant) return { found: false, message: 'No tenant record is linked to this account.' };
    return {
      found: true,
      tickets: (account.workOrders ?? []).slice(0, 8).map((w) => ({
        id: w.id, title: w.title, status: w.status, priority: w.priority, scheduled_for: w.scheduled_for ?? null,
      })),
    };
  },

  async report_maintenance({ title, description, priority } = {}) {
    const result = await renter.submitRenterWorkOrder({
      title: String(title ?? '').slice(0, 200),
      description: String(description ?? '').slice(0, 2000),
      priority: ['low', 'normal', 'high', 'urgent'].includes(priority) ? priority : 'normal',
    });
    return { submitted: true, message: result?.message ?? 'Maintenance request submitted.' };
  },

  async portfolio_overview() {
    const user = await currentUser();
    if (!isManager(user)) return { allowed: false, message: 'Only property managers can see portfolio figures.' };
    const o = await admin.getOverview();
    return {
      allowed: true,
      organization: user.org_name,
      period: o.period,
      total_units: o.totalUnits,
      occupied_units: o.occupiedUnits,
      vacant_units: o.vacantUnits,
      rent_due_this_month: dollars(o.month.dueCents),
      collected_this_month: dollars(o.month.collectedCents),
      overdue_arrears: dollars(o.arrearsCents),
      open_work_orders: (o.workOrders ?? []).length,
      pending_applications: o.pendingApplications,
      leases_expiring_soon: (o.expiring ?? []).length,
    };
  },

  async open_work_orders() {
    const user = await currentUser();
    if (!isManager(user)) return { allowed: false, message: 'Only property managers can see work orders.' };
    const orders = await admin.getWorkOrders();
    return {
      allowed: true,
      work_orders: orders
        .filter((w) => ['open', 'assigned', 'in_progress'].includes(w.status))
        .slice(0, 10)
        .map((w) => ({ id: w.id, title: w.title, status: w.status, priority: w.priority, unit: w.unit_name ?? null, property: w.property_name ?? null })),
    };
  },

  async list_my_documents() {
    const rows = await documents.listDocuments();
    const visible = rows.filter((d) => !d.deleted_at).slice(0, 15);
    return {
      found: true,
      count: visible.length,
      documents: visible.map((d) => ({
        title: d.title,
        category: d.category,
        property: d.property_name ?? null,
        unit: d.unit_name ?? null,
        expires_on: d.expires_on ?? null,
        is_sample: Boolean(d.is_sample),
      })),
    };
  },

  async vacancies() {
    const user = await currentUser();
    if (!isManager(user)) return { allowed: false, message: 'Only property managers can see vacancies.' };
    const rows = await admin.getVacancies();
    return {
      allowed: true,
      vacancies: rows.slice(0, 10).map((v) => ({ unit: v.name, property: v.property_name, market_rent: dollars(v.market_rent_cents), status: v.status, days_vacant: v.days_vacant })),
    };
  },

  // Milestone payments. Landlords get their organization's projects; contractors get only the projects and
  // milestones they are on (a subcontractor only its own scope), the same rows RLS returns in the app.
  async my_project_milestones() {
    const user = await currentUser();
    if (isManager(user)) {
      const overview = await escrow.getEscrowOverview();
      return {
        role: 'landlord',
        held_in_escrow: dollars(overview.totals.held_cents),
        released_to_date: dollars(overview.totals.released_cents),
        retainage_held: dollars(overview.totals.retained_cents),
        awaiting_your_review: overview.awaitingReview,
        upcoming: overview.upcoming.map((m) => ({ project: m.project_title, milestone: m.title, amount: dollars(m.amount_cents), status: m.status, due: m.due_on })),
      };
    }
    const portal = await escrow.getContractorPortal();
    if (!portal.contractors.length) return { found: false, message: 'This account is not linked to a contractor.' };
    return {
      role: 'contractor',
      milestones: portal.milestones.slice(0, 12).map((m) => ({ project: m.project_title, milestone: m.title, amount: dollars(m.amount_cents), status: m.status, due: m.due_on })),
      to_do: portal.todo.slice(0, 6).map((t) => t.title),
      recent_payouts: portal.payouts.slice(0, 5).map((p) => ({ date: String(p.created_at).slice(0, 10), amount: dollars(p.amount_cents), for: p.milestone_title ?? 'Retainage' })),
    };
  },
  // AI workflow tools (maintenance triage, lease Q&A, prescreen and tours): lib/workflows/agent-tools.js
  ...WORKFLOW_TOOLS,
};

export async function runTool(name, args) {
  const tool = TOOLS[name];
  if (!tool) return null;
  await sql.one('SELECT private.log_access(?, ?::jsonb)', [`assistant:${name}`, JSON.stringify({ args: Object.keys(args ?? {}) })]);
  return tool(args ?? {});
}
