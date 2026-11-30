import 'server-only';
import * as admin from '@/lib/core/admin';
import * as renter from '@/lib/core/renter';
import { currentUser } from '@/lib/db';
import { sql } from '@/lib/server/pg';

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

  async vacancies() {
    const user = await currentUser();
    if (!isManager(user)) return { allowed: false, message: 'Only property managers can see vacancies.' };
    const rows = await admin.getVacancies();
    return {
      allowed: true,
      vacancies: rows.slice(0, 10).map((v) => ({ unit: v.name, property: v.property_name, market_rent: dollars(v.market_rent_cents), status: v.status, days_vacant: v.days_vacant })),
    };
  },
};

export async function runTool(name, args) {
  const tool = TOOLS[name];
  if (!tool) return null;
  await sql.one('SELECT private.log_access(?, ?::jsonb)', [`assistant:${name}`, JSON.stringify({ args: Object.keys(args ?? {}) })]);
  return tool(args ?? {});
}
