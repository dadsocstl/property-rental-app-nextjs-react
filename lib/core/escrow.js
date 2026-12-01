// Contractor escrow / milestone payments: the business rules, shared by demo mode (browser SQLite) and live
// mode (Supabase Postgres as the signed-in user, RLS enforced). Every amount is computed here from the
// database rows (contract, milestones, retainage, splits, ledger); nothing a client sends is trusted as an
// amount to move. Live mode adds Stripe Connect transfers around these functions (lib/actions/escrow.js),
// and the database re-checks the important invariants in triggers (supabase/migrations/*_contractor_escrow.sql).
import { currentUser, elevated, query, queryOne, transaction } from '@/lib/db';
import { optionalText, requireText, todayIso, toCents } from '@/lib/core/admin';

export const PROJECT_KINDS = ['renovation', 'turnover', 'repair', 'capex'];
export const PROJECT_STATUSES = ['draft', 'active', 'on_hold', 'completed', 'cancelled'];
export const FUNDING_MODES = ['per_milestone', 'full'];
export const CONTRACTOR_TRADES = ['general', 'carpentry', 'electrical', 'plumbing', 'hvac', 'roofing', 'painting',
  'flooring', 'drywall', 'concrete', 'landscaping', 'demolition', 'cleaning', 'inspection'];
export const W9_STATUSES = ['missing', 'requested', 'received'];
export const EVIDENCE_KINDS = ['photo', 'inspection', 'lien_waiver', 'invoice', 'other'];

/** The standard schedule offered when a project is created (share of the contract, in basis points). */
export const STANDARD_SCHEDULE = [
  { title: 'Mobilization / deposit', bps: 1000, photos: false, inspection: false, description: 'Permits pulled, materials ordered, crew scheduled.' },
  { title: 'Rough-in complete', bps: 3000, photos: true, inspection: false, description: 'Framing, rough plumbing, electrical and HVAC in place.' },
  { title: 'Inspection passed', bps: 2000, photos: true, inspection: true, description: 'City rough-in inspection passed; report attached.' },
  { title: 'Substantial completion', bps: 3000, photos: true, inspection: false, description: 'Space usable for its purpose; punch list written.' },
  { title: 'Punch list / final', bps: 1000, photos: true, inspection: true, description: 'Punch list closed, final inspection, keys and warranties handed over.' },
];

const MANAGER_ROLES = ['admin', 'landlord'];
const CONTRACTOR_ROLES = ['contractor', 'subcontractor', 'inspector'];
const now = () => new Date().toISOString();
const bool = (value) => value === true || value === 1 || value === '1' || value === 'true' || value === 'on';

function oneOf(value, allowed, label) {
  if (!allowed.includes(value)) throw new Error(`Unknown ${label}: ${value}`);
  return value;
}

function cents(value, label, { allowZero = false, allowNegative = false } = {}) {
  const amount = toCents(value);
  if (!Number.isInteger(amount)) throw new Error(`${label} must be a dollar amount`);
  if (!allowNegative && amount < 0) throw new Error(`${label} cannot be negative`);
  if (!allowZero && amount === 0) throw new Error(`${label} must be greater than zero`);
  if (Math.abs(amount) > 100_000_000_000) throw new Error(`${label} is too large`);
  return amount;
}

function optionalDate(value, label) {
  const text = String(value ?? '').trim();
  if (!text) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) throw new Error(`${label} must be a valid date`);
  return text;
}

function percentToBps(value, fallback) {
  if (value === '' || value === null || value === undefined) return fallback;
  const pct = Number(String(value).replace('%', ''));
  if (!Number.isFinite(pct) || pct < 0 || pct > 20) throw new Error('Retainage must be between 0% and 20%');
  return Math.round(pct * 100);
}

function httpsUrl(value) {
  const text = optionalText(value);
  if (!text) return null;
  if (!/^https:\/\/\S+$/i.test(text) || text.length > 1000) throw new Error('Links must start with https://');
  return text;
}

/* ---------- Who is asking ---------- */

async function caller() {
  const user = await currentUser();
  if (!user) throw new Error('You must be signed in to do that');
  return user;
}

async function requireManager() {
  const user = await caller();
  if (!MANAGER_ROLES.includes(user.role)) throw new Error('Only the landlord or an administrator can do that');
  return user;
}

/** Contractor records linked to the signed-in account (live: in the current organization, via RLS). */
async function myContractors(user) {
  return query('SELECT id, kind, parent_id, company_name, trade FROM contractors WHERE user_id = ?', [user.id]);
}

/**
 * The caller's relationship to a project: 'manager', or the project role ('gc' | 'sub' | 'inspector') of
 * one of their contractor records. Throws when they have none, so a contractor cannot reach other projects
 * even in demo mode, where there is no RLS.
 */
async function projectAccess(projectId) {
  const user = await caller();
  const project = await queryOne('SELECT * FROM escrow_projects WHERE id = ?', [projectId]);
  if (!project) throw new Error('Project not found');
  if (MANAGER_ROLES.includes(user.role)) return { user, project, role: 'manager', contractorIds: [] };
  const mine = await myContractors(user);
  const ids = mine.map((c) => c.id);
  const memberships = ids.length
    ? await query(
        `SELECT contractor_id, role FROM project_members WHERE project_id = ? AND contractor_id IN (${ids.map(() => '?').join(', ')})`,
        [projectId, ...ids]
      )
    : [];
  if (!memberships.length) throw new Error('Project not found');
  const roles = memberships.map((m) => m.role);
  const role = roles.includes('gc') ? 'gc' : roles.includes('inspector') ? 'inspector' : 'sub';
  return { user, project, role, contractorIds: ids, memberships };
}

const inScope = (access, milestone, splits) =>
  access.role === 'manager' ||
  access.role === 'gc' ||
  access.role === 'inspector' ||
  access.contractorIds.includes(milestone.assignee_contractor_id) ||
  splits.some((s) => s.milestone_id === milestone.id && access.contractorIds.includes(s.contractor_id));

/* ---------- Money math (pure) ---------- */

/** Retainage withheld from a milestone, in cents (rounded half up). */
export function retainageFor(milestone, project) {
  const bps = milestone.retainage_bps ?? project.retainage_bps ?? 0;
  return Math.round((milestone.amount_cents * bps) / 10000);
}

/**
 * Who gets paid what when a milestone is released: the milestone amount less retainage; pass-through splits
 * go straight to the named subs, the rest to the GC (or the assigned contractor when no GC is set).
 */
export function releasePlan(milestone, project, splits) {
  const retained = retainageFor(milestone, project);
  const net = milestone.amount_cents - retained;
  const mine = splits.filter((s) => s.milestone_id === milestone.id);
  const passThrough = mine.reduce((sum, s) => sum + s.amount_cents, 0);
  if (passThrough > net) throw new Error('Pass-through splits are larger than the amount released after retainage');
  const primary = project.gc_contractor_id ?? milestone.assignee_contractor_id;
  const payees = mine.map((s) => ({ contractor_id: s.contractor_id, amount_cents: s.amount_cents, split: true }));
  if (net - passThrough > 0) payees.unshift({ contractor_id: primary, amount_cents: net - passThrough, split: false });
  return { amount_cents: milestone.amount_cents, retained_cents: retained, net_cents: net, payees };
}

/** Balances per ledger account from double-entry rows. */
export function balances(entries) {
  const totals = { owner_funding: 0, escrow_clearing: 0, escrow_held: 0, retainage_held: 0, contractor_payout: 0 };
  let funded = 0;
  let refunded = 0;
  for (const e of entries) {
    totals[e.debit_account] += e.amount_cents;
    totals[e.credit_account] -= e.amount_cents;
    if (e.entry_type === 'funded') funded += e.amount_cents;
    if (e.entry_type === 'refunded') refunded += e.amount_cents;
  }
  return {
    funded_cents: funded - refunded,
    pending_cents: totals.escrow_clearing,
    held_cents: totals.escrow_held,
    retained_cents: totals.retainage_held,
    released_cents: totals.contractor_payout,
  };
}

/* ---------- Reads ---------- */

const PROJECT_SELECT = `
  SELECT p.*, pr.name AS property_name, pr.street AS property_street, pr.city AS property_city, pr.state AS property_state,
    u.name AS unit_name, g.company_name AS gc_name
  FROM escrow_projects p
  LEFT JOIN properties pr ON pr.id = p.property_id
  LEFT JOIN units u ON u.id = p.unit_id
  LEFT JOIN contractors g ON g.id = p.gc_contractor_id`;

const LEDGER_SELECT = `
  SELECT l.id, l.project_id, l.milestone_id, l.contractor_id, l.entry_type, l.debit_account, l.credit_account,
    l.amount_cents, l.memo, l.method, l.stripe_object_id, l.created_at, c.company_name AS contractor_name, m.title AS milestone_title
  FROM escrow_ledger l
  LEFT JOIN contractors c ON c.id = l.contractor_id
  LEFT JOIN milestones m ON m.id = l.milestone_id`;

function blockersFor(milestone, project, { waivers, disputes, held, splits }) {
  const blockers = [];
  if (project.status !== 'active') blockers.push('Project is not active');
  if (milestone.status !== 'approved') blockers.push(milestone.status === 'disputed' ? 'In dispute' : 'Not approved yet');
  if (bool(milestone.requires_inspector_approval) && !milestone.inspector_approved_at) blockers.push('Inspector sign-off needed');
  if (disputes.some((d) => d.milestone_id === milestone.id && d.status === 'open')) blockers.push('Open dispute');
  let plan = null;
  try {
    plan = releasePlan(milestone, project, splits);
  } catch (error) {
    blockers.push(error.message);
  }
  if (plan && bool(milestone.requires_lien_waiver)) {
    for (const payee of plan.payees) {
      const ok = waivers.some(
        (w) => w.milestone_id === milestone.id && w.contractor_id === payee.contractor_id && w.kind === 'conditional' &&
          w.through_amount_cents >= payee.amount_cents
      );
      if (!ok) blockers.push('Conditional lien waiver missing');
    }
  }
  if (plan && held < plan.amount_cents) blockers.push('Not enough funds held');
  return { plan, blockers: [...new Set(blockers)] };
}

/** Landlord dashboard: totals across the organization's projects, projects, and milestones coming up. */
export async function getEscrowOverview() {
  await requireManager();
  const [projects, ledger, milestones, contractors] = await Promise.all([
    query(`${PROJECT_SELECT} ORDER BY CASE p.status WHEN 'active' THEN 0 WHEN 'draft' THEN 1 WHEN 'on_hold' THEN 2 ELSE 3 END, p.created_at DESC`),
    query('SELECT project_id, entry_type, debit_account, credit_account, amount_cents FROM escrow_ledger'),
    query(
      `SELECT m.id, m.project_id, m.title, m.amount_cents, m.due_on, m.status, p.title AS project_title
       FROM milestones m JOIN escrow_projects p ON p.id = m.project_id
       WHERE m.status IN ('pending', 'submitted', 'approved', 'disputed') AND p.status IN ('active', 'draft', 'on_hold')
       ORDER BY CASE m.status WHEN 'submitted' THEN 0 WHEN 'disputed' THEN 1 WHEN 'approved' THEN 2 ELSE 3 END, m.due_on, m.position`
    ),
    query('SELECT id, company_name, coi_expires_on, w9_status, status FROM contractors'),
  ]);
  const byProject = new Map();
  for (const e of ledger) {
    if (!byProject.has(e.project_id)) byProject.set(e.project_id, []);
    byProject.get(e.project_id).push(e);
  }
  const today = todayIso();
  const soon = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  const milestoneSums = new Map();
  for (const m of await query("SELECT project_id, status, amount_cents FROM milestones WHERE status <> 'cancelled'")) {
    const row = milestoneSums.get(m.project_id) ?? { total: 0, released: 0, count: 0, done: 0 };
    row.total += m.amount_cents;
    row.count += 1;
    if (m.status === 'released') { row.released += m.amount_cents; row.done += 1; }
    milestoneSums.set(m.project_id, row);
  }
  return {
    totals: balances(ledger),
    projects: projects.map((p) => ({
      ...p,
      ...balances(byProject.get(p.id) ?? []),
      milestone_count: milestoneSums.get(p.id)?.count ?? 0,
      milestones_released: milestoneSums.get(p.id)?.done ?? 0,
      scheduled_cents: milestoneSums.get(p.id)?.total ?? 0,
    })),
    upcoming: milestones.slice(0, 8),
    awaitingReview: milestones.filter((m) => m.status === 'submitted').length,
    openDisputes: milestones.filter((m) => m.status === 'disputed').length,
    complianceAlerts: contractors
      .filter((c) => c.status !== 'inactive')
      .flatMap((c) => [
        ...(c.coi_expires_on && c.coi_expires_on < today ? [{ id: c.id, name: c.company_name, issue: 'Insurance certificate expired' }] : []),
        ...(c.coi_expires_on && c.coi_expires_on >= today && c.coi_expires_on <= soon ? [{ id: c.id, name: c.company_name, issue: 'Insurance certificate expires within 30 days' }] : []),
        ...(!c.coi_expires_on ? [{ id: c.id, name: c.company_name, issue: 'No insurance certificate on file' }] : []),
        ...(c.w9_status !== 'received' ? [{ id: c.id, name: c.company_name, issue: 'W-9 not received' }] : []),
      ]),
  };
}

/** One project with everything the detail page needs, scoped to what the caller may see. */
export async function getEscrowProject(projectId) {
  const access = await projectAccess(projectId);
  const id = access.project.id;
  const [projectRow, milestones, splits, submissions, evidence, waivers, changeOrders, disputes, messages, ledger, documents, members] =
    await Promise.all([
      queryOne(`${PROJECT_SELECT} WHERE p.id = ?`, [id]),
      query('SELECT * FROM milestones WHERE project_id = ? ORDER BY position, id', [id]),
      query(
        `SELECT s.milestone_id, s.contractor_id, s.amount_cents, c.company_name FROM milestone_splits s
         JOIN milestones m ON m.id = s.milestone_id LEFT JOIN contractors c ON c.id = s.contractor_id WHERE m.project_id = ?`,
        [id]
      ),
      query(
        `SELECT s.*, c.company_name FROM milestone_submissions s JOIN milestones m ON m.id = s.milestone_id
         LEFT JOIN contractors c ON c.id = s.contractor_id WHERE m.project_id = ? ORDER BY s.created_at DESC, s.id DESC`,
        [id]
      ),
      query(
        `SELECT e.* FROM milestone_evidence e JOIN milestone_submissions s ON s.id = e.submission_id
         JOIN milestones m ON m.id = s.milestone_id WHERE m.project_id = ? ORDER BY e.id`,
        [id]
      ),
      query(
        `SELECT w.*, c.company_name FROM lien_waivers w LEFT JOIN contractors c ON c.id = w.contractor_id
         WHERE w.project_id = ? ORDER BY w.signed_on, w.id`,
        [id]
      ),
      query(
        `SELECT o.*, c.company_name FROM change_orders o LEFT JOIN contractors c ON c.id = o.requested_by_contractor_id
         WHERE o.project_id = ? ORDER BY o.created_at DESC, o.id DESC`,
        [id]
      ),
      query('SELECT * FROM disputes WHERE project_id = ? ORDER BY created_at DESC, id DESC', [id]),
      query(
        `SELECT dm.* FROM dispute_messages dm JOIN disputes d ON d.id = dm.dispute_id WHERE d.project_id = ? ORDER BY dm.created_at, dm.id`,
        [id]
      ),
      query(`${LEDGER_SELECT} WHERE l.project_id = ? ORDER BY l.created_at, l.id`, [id]),
      query(
        `SELECT d.id, d.title, d.category, d.milestone_id, d.current_version, d.created_at FROM documents d
         WHERE d.project_id = ? AND d.deleted_at IS NULL ORDER BY d.created_at DESC`,
        [id]
      ),
      query(
        `SELECT pm.contractor_id, pm.role, c.company_name, c.trade, c.kind, c.payouts_enabled, c.stripe_account_id IS NOT NULL AS has_payout_account
         FROM project_members pm JOIN contractors c ON c.id = pm.contractor_id WHERE pm.project_id = ? ORDER BY pm.role, c.company_name`,
        [id]
      ),
    ]);
  const project = projectRow;
  const totals = balances(ledger);
  const visible = milestones.filter((m) => inScope(access, m, splits));
  const visibleIds = new Set(visible.map((m) => m.id));
  const isWide = access.role === 'manager' || access.role === 'gc' || access.role === 'inspector';
  const mineOnly = (row) => isWide || access.contractorIds.includes(row.contractor_id);

  const scheduled = milestones.filter((m) => m.status !== 'cancelled').reduce((s, m) => s + m.amount_cents, 0);
  const releasedOrRetained = ledger
    .filter((e) => e.entry_type === 'released' || e.entry_type === 'retained')
    .reduce((s, e) => s + e.amount_cents, 0);
  const owed = scheduled - releasedOrRetained; // still to be paid out of escrow
  const fundingNeeded = Math.max(0, owed - totals.held_cents - totals.pending_cents);

  return {
    role: access.role,
    project: { ...project, scheduled_cents: scheduled },
    totals: { ...totals, funding_needed_cents: fundingNeeded },
    milestones: visible.map((m) => {
      const mySplits = splits.filter((s) => s.milestone_id === m.id);
      const { plan, blockers } = blockersFor(m, project, { waivers, disputes, held: totals.held_cents, splits });
      return {
        ...m,
        requires_photos: bool(m.requires_photos),
        requires_inspection: bool(m.requires_inspection),
        requires_lien_waiver: bool(m.requires_lien_waiver),
        requires_inspector_approval: bool(m.requires_inspector_approval),
        retainage_cents: retainageFor(m, project),
        splits: isWide ? mySplits : mySplits.filter(mineOnly),
        plan: isWide ? plan : null,
        blockers: m.status === 'approved' ? blockers : [],
        submissions: submissions
          .filter((s) => s.milestone_id === m.id)
          .map((s) => ({ ...s, evidence: evidence.filter((e) => e.submission_id === s.id) })),
        dispute: disputes.find((d) => d.milestone_id === m.id && d.status === 'open') ?? null,
      };
    }),
    waivers: waivers.filter((w) => (w.milestone_id === null || visibleIds.has(w.milestone_id)) && mineOnly(w)),
    changeOrders: isWide ? changeOrders : [],
    disputes: disputes
      .filter((d) => isWide || visibleIds.has(d.milestone_id))
      .map((d) => ({ ...d, messages: messages.filter((x) => x.dispute_id === d.id) })),
    ledger: isWide ? ledger : ledger.filter(mineOnly),
    members: isWide ? members : members.filter((m) => access.contractorIds.includes(m.contractor_id) || m.role === 'gc'),
    // Library documents on this project; subs only see those on their milestones (live: RLS does this too).
    documents: isWide ? documents : documents.filter((d) => d.milestone_id !== null && visibleIds.has(Number(d.milestone_id))),
  };
}

export async function getContractors() {
  const user = await caller();
  if (MANAGER_ROLES.includes(user.role)) {
    return query(
      `SELECT c.*, p.company_name AS parent_name,
         (SELECT COUNT(*) FROM project_members pm JOIN escrow_projects ep ON ep.id = pm.project_id
          WHERE pm.contractor_id = c.id AND ep.status IN ('draft', 'active', 'on_hold')) AS active_projects,
         (SELECT COALESCE(SUM(l.amount_cents), 0) FROM escrow_ledger l
          WHERE l.contractor_id = c.id AND l.entry_type IN ('released', 'retainage_released')) AS paid_cents
       FROM contractors c LEFT JOIN contractors p ON p.id = c.parent_id
       ORDER BY CASE c.kind WHEN 'general' THEN 0 ELSE 1 END, lower(c.company_name)`
    );
  }
  const mine = await myContractors(user);
  if (!mine.length) return [];
  const ids = mine.map((c) => c.id);
  const marks = ids.map(() => '?').join(', ');
  return query(
    `SELECT c.*, NULL AS parent_name, 0 AS active_projects, 0 AS paid_cents FROM contractors c
     WHERE c.id IN (${marks}) OR c.parent_id IN (${marks}) ORDER BY lower(c.company_name)`,
    [...ids, ...ids]
  );
}

/** Contractor portal: the caller's projects, milestones in their scope, payouts, and paperwork that is due. */
export async function getContractorPortal() {
  const user = await caller();
  const mine = await myContractors(user);
  if (!mine.length) return { contractors: [], projects: [], milestones: [], payouts: [], todo: [] };
  const ids = mine.map((c) => c.id);
  const marks = ids.map(() => '?').join(', ');
  const memberships = await query(
    `SELECT pm.project_id, pm.contractor_id, pm.role FROM project_members pm WHERE pm.contractor_id IN (${marks})`,
    ids
  );
  const projectIds = [...new Set(memberships.map((m) => m.project_id))];
  const projects = [];
  const milestones = [];
  const todo = [];
  for (const projectId of projectIds) {
    const detail = await getEscrowProject(projectId);
    projects.push({ ...detail.project, role: detail.role, totals: detail.role === 'sub' ? null : detail.totals });
    for (const m of detail.milestones) {
      milestones.push({ ...m, project_title: detail.project.title, project_role: detail.role });
      const mineOnMilestone = ids.filter((cid) => cid === m.assignee_contractor_id || cid === detail.project.gc_contractor_id ||
        m.splits.some((s) => s.contractor_id === cid));
      for (const cid of mineOnMilestone) {
        const has = (kind) => detail.waivers.some((w) => w.milestone_id === m.id && w.contractor_id === cid && w.kind === kind);
        if (m.status === 'approved' && m.requires_lien_waiver && !has('conditional')) {
          todo.push({ milestone_id: m.id, project_id: projectId, contractor_id: cid, title: `Sign a conditional lien waiver for "${m.title}"` });
        }
        if (m.status === 'released' && m.requires_lien_waiver && !has('unconditional')) {
          todo.push({ milestone_id: m.id, project_id: projectId, contractor_id: cid, title: `Record the unconditional lien waiver for "${m.title}"` });
        }
      }
      if (m.status === 'pending' && detail.project.status === 'active' && (detail.role === 'gc' || ids.includes(m.assignee_contractor_id))) {
        todo.push({ milestone_id: m.id, project_id: projectId, title: `Submit "${m.title}" when the work is done` });
      }
    }
  }
  const payouts = await query(
    `${LEDGER_SELECT} WHERE l.contractor_id IN (${marks}) AND l.entry_type IN ('released', 'retainage_released', 'reversed')
     ORDER BY l.created_at DESC, l.id DESC`,
    ids
  );
  return { contractors: mine, projects, milestones, payouts, todo };
}

/* ---------- Directory ---------- */

export async function inviteContractor(values, link = linkContractorAccount) {
  await requireManager();
  const email = optionalText(values.email)?.toLowerCase() ?? null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid email');
  const row = {
    company_name: requireText(values.companyName, 'Company name').slice(0, 120),
    contact_name: optionalText(values.contactName),
    email,
    phone: optionalText(values.phone),
    trade: oneOf(values.trade || 'general', CONTRACTOR_TRADES, 'trade'),
    kind: values.parentId ? 'sub' : 'general',
    parent_id: values.parentId ? Number(values.parentId) : null,
    license_number: optionalText(values.licenseNumber),
    license_state: optionalText(values.licenseState)?.toUpperCase() ?? null,
    coi_expires_on: optionalDate(values.coiExpiresOn, 'Insurance expiry'),
    w9_status: oneOf(values.w9Status || 'missing', W9_STATUSES, 'W-9 status'),
  };
  if (row.license_state && !/^[A-Z]{2}$/.test(row.license_state)) throw new Error('License state must be a two-letter code');
  const created = await transaction(async ({ get }) =>
    get(
      `INSERT INTO contractors (company_name, contact_name, email, phone, trade, kind, parent_id, license_number, license_state,
         coi_expires_on, w9_status, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'invited') RETURNING id`,
      [row.company_name, row.contact_name, row.email, row.phone, row.trade, row.kind, row.parent_id, row.license_number,
        row.license_state, row.coi_expires_on, row.w9_status]
    )
  );
  let linked = false;
  if (email) linked = await link(created.id, email);
  return {
    id: created.id,
    message: linked
      ? `${row.company_name} added and linked to their account`
      : `${row.company_name} added. They get portal access when they sign in with ${email ?? 'the invited email'}.`,
  };
}

/** Demo: link to an existing profile by email. Live: lib/actions/escrow.js links with server privileges. */
async function linkContractorAccount(contractorId, email) {
  const profile = await queryOne('SELECT id FROM profiles WHERE lower(email) = ?', [email]);
  if (!profile) return false;
  await transaction(async ({ run }) => {
    await run("UPDATE contractors SET user_id = ?, status = 'active' WHERE id = ? AND user_id IS NULL", [profile.id, contractorId]);
    await run("UPDATE profiles SET role = 'contractor' WHERE id = ? AND role = 'user'", [profile.id]);
  });
  return true;
}

export async function updateContractorCompliance(contractorId, values) {
  await requireManager();
  const changes = await transaction(async ({ run }) =>
    run(
      `UPDATE contractors SET coi_expires_on = ?, w9_status = ?, license_number = ?, license_state = ?, status = ? WHERE id = ?`,
      [
        optionalDate(values.coiExpiresOn, 'Insurance expiry'),
        oneOf(values.w9Status || 'missing', W9_STATUSES, 'W-9 status'),
        optionalText(values.licenseNumber),
        optionalText(values.licenseState)?.toUpperCase() ?? null,
        oneOf(values.status || 'active', ['invited', 'active', 'inactive'], 'status'),
        contractorId,
      ]
    )
  );
  if (!changes) throw new Error('Contractor not found');
  return { message: 'Compliance details saved' };
}

/** A GC adds a subcontractor (optionally straight onto one of its projects); managers may too. */
export async function addSubcontractor(values) {
  const user = await caller();
  let parentId = values.parentId ? Number(values.parentId) : null;
  if (!MANAGER_ROLES.includes(user.role)) {
    const gc = (await myContractors(user)).find((c) => c.kind === 'general');
    if (!gc) throw new Error('Only a general contractor can add subcontractors');
    parentId = gc.id;
  }
  if (!parentId) throw new Error('Choose the general contractor this sub works for');
  const email = optionalText(values.email)?.toLowerCase() ?? null;
  const created = await transaction(async ({ get }) =>
    get(
      `INSERT INTO contractors (company_name, contact_name, email, phone, trade, kind, parent_id, license_number, coi_expires_on, w9_status, status)
       VALUES (?, ?, ?, ?, ?, 'sub', ?, ?, ?, 'missing', 'invited') RETURNING id`,
      [
        requireText(values.companyName, 'Company name').slice(0, 120),
        optionalText(values.contactName),
        email,
        optionalText(values.phone),
        oneOf(values.trade || 'general', CONTRACTOR_TRADES, 'trade'),
        parentId,
        optionalText(values.licenseNumber),
        optionalDate(values.coiExpiresOn, 'Insurance expiry'),
      ]
    )
  );
  if (values.projectId) await addProjectMember(Number(values.projectId), created.id, 'sub');
  return { id: created.id, message: 'Subcontractor added' };
}

export async function addProjectMember(projectId, contractorId, role = 'sub') {
  const access = await projectAccess(projectId);
  if (access.role !== 'manager' && !(access.role === 'gc' && role === 'sub')) throw new Error('Only the landlord or the GC can add people');
  oneOf(role, ['sub', 'inspector', 'gc'], 'project role');
  if (role === 'gc' && access.role !== 'manager') throw new Error('Only the landlord picks the general contractor');
  const contractor = await queryOne('SELECT id, parent_id FROM contractors WHERE id = ?', [contractorId]);
  if (!contractor) throw new Error('Contractor not found');
  if (access.role === 'gc' && !access.contractorIds.includes(contractor.parent_id)) throw new Error('You can only add your own subcontractors');
  await transaction(async ({ run }) =>
    run('INSERT INTO project_members (project_id, contractor_id, role) VALUES (?, ?, ?) ON CONFLICT (project_id, contractor_id) DO NOTHING', [
      projectId,
      contractorId,
      role,
    ])
  );
  return { message: 'Added to the project' };
}

/* ---------- Projects and milestones ---------- */

export async function createEscrowProject(values) {
  const user = await requireManager();
  const contract = cents(values.contract, 'Contract amount');
  const retainageBps = percentToBps(values.retainagePct, 1000);
  const gcId = values.gcContractorId ? Number(values.gcContractorId) : null;
  const property = await queryOne('SELECT id FROM properties WHERE id = ?', [requireText(values.propertyId, 'Property')]);
  if (!property) throw new Error('Property not found');
  const startsOn = optionalDate(values.startsOn, 'Start date');
  const targetOn = optionalDate(values.targetCompletionOn, 'Target completion');
  if (startsOn && targetOn && targetOn < startsOn) throw new Error('Target completion must be after the start date');

  const id = await transaction(async ({ run, get }) => {
    const created = await get(
      `INSERT INTO escrow_projects (property_id, unit_id, gc_contractor_id, title, kind, scope, contract_cents, retainage_bps,
         funding_mode, status, starts_on, target_completion_on, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?) RETURNING id`,
      [
        property.id,
        values.unitId ? Number(values.unitId) : null,
        gcId,
        requireText(values.title, 'Project title').slice(0, 140),
        oneOf(values.kind || 'renovation', PROJECT_KINDS, 'project type'),
        optionalText(values.scope),
        contract,
        retainageBps,
        oneOf(values.fundingMode || 'per_milestone', FUNDING_MODES, 'funding mode'),
        startsOn,
        targetOn,
        user.id,
      ]
    );
    if (gcId) {
      await run("INSERT INTO project_members (project_id, contractor_id, role) VALUES (?, ?, 'gc')", [created.id, gcId]);
    }
    if (bool(values.standardSchedule)) {
      let allocated = 0;
      for (const [index, step] of STANDARD_SCHEDULE.entries()) {
        const last = index === STANDARD_SCHEDULE.length - 1;
        const amount = last ? contract - allocated : Math.round((contract * step.bps) / 10000);
        allocated += amount;
        await run(
          `INSERT INTO milestones (project_id, position, title, description, amount_cents, requires_photos, requires_inspection,
             requires_lien_waiver, requires_inspector_approval, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, TRUE, FALSE, 'pending')`,
          [created.id, index + 1, step.title, step.description, amount, step.photos ? 1 : 0, step.inspection ? 1 : 0]
        );
      }
    }
    return created.id;
  });
  return { id, message: 'Project created as a draft. Review the milestones, then activate it.' };
}

export async function addMilestone(projectId, values) {
  const access = await projectAccess(projectId);
  if (access.role !== 'manager') throw new Error('Only the landlord can change milestones');
  if (['completed', 'cancelled'].includes(access.project.status)) throw new Error('This project is closed');
  const next = await queryOne('SELECT COALESCE(MAX(position), 0) + 1 AS n FROM milestones WHERE project_id = ?', [projectId]);
  await transaction(async ({ run }) =>
    run(
      `INSERT INTO milestones (project_id, position, title, description, amount_cents, retainage_bps, due_on, assignee_contractor_id,
         requires_photos, requires_inspection, requires_lien_waiver, requires_inspector_approval, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
      [
        projectId,
        Math.min(next.n, 100),
        requireText(values.title, 'Milestone title').slice(0, 140),
        optionalText(values.description),
        cents(values.amount, 'Milestone amount'),
        values.retainagePct === '' || values.retainagePct === undefined ? null : percentToBps(values.retainagePct, null),
        optionalDate(values.dueOn, 'Due date'),
        values.assigneeContractorId ? Number(values.assigneeContractorId) : null,
        bool(values.requiresPhotos) ? 1 : 0,
        bool(values.requiresInspection) ? 1 : 0,
        values.requiresLienWaiver === undefined || bool(values.requiresLienWaiver) ? 1 : 0,
        bool(values.requiresInspectorApproval) ? 1 : 0,
      ]
    )
  );
  return { message: 'Milestone added' };
}

/** Pass-through (joint-check style) split of a milestone's release to a subcontractor on the project. */
export async function setMilestoneSplit(milestoneId, values) {
  const milestone = await queryOne('SELECT * FROM milestones WHERE id = ?', [milestoneId]);
  if (!milestone) throw new Error('Milestone not found');
  const access = await projectAccess(milestone.project_id);
  if (access.role !== 'manager') throw new Error('Only the landlord sets pass-through payments');
  if (['released', 'cancelled'].includes(milestone.status)) throw new Error('This milestone is closed');
  const contractorId = Number(values.contractorId);
  const member = await queryOne("SELECT 1 AS ok FROM project_members WHERE project_id = ? AND contractor_id = ? AND role = 'sub'", [
    milestone.project_id,
    contractorId,
  ]);
  if (!member) throw new Error('Add the subcontractor to the project first');
  const amount = cents(values.amount, 'Split amount', { allowZero: true });
  const others = await queryOne('SELECT COALESCE(SUM(amount_cents), 0) AS n FROM milestone_splits WHERE milestone_id = ? AND contractor_id <> ?', [
    milestoneId,
    contractorId,
  ]);
  if (others.n + amount > milestone.amount_cents - retainageFor(milestone, access.project)) {
    throw new Error('Splits cannot be more than the milestone amount after retainage');
  }
  await transaction(async ({ run }) => {
    if (amount === 0) return run('DELETE FROM milestone_splits WHERE milestone_id = ? AND contractor_id = ?', [milestoneId, contractorId]);
    return run(
      `INSERT INTO milestone_splits (milestone_id, contractor_id, amount_cents) VALUES (?, ?, ?)
       ON CONFLICT (milestone_id, contractor_id) DO UPDATE SET amount_cents = excluded.amount_cents`,
      [milestoneId, contractorId, amount]
    );
  });
  return { message: amount ? 'Pass-through payment saved' : 'Pass-through payment removed' };
}

export async function setProjectStatus(projectId, status) {
  const access = await projectAccess(projectId);
  if (access.role !== 'manager') throw new Error('Only the landlord can change the project status');
  oneOf(status, ['active', 'on_hold', 'cancelled'], 'status');
  const { project } = access;
  if (status === 'active') {
    if (!project.gc_contractor_id) throw new Error('Choose a general contractor before activating');
    const sum = await queryOne("SELECT COALESCE(SUM(amount_cents), 0) AS n, COUNT(*) AS c FROM milestones WHERE project_id = ? AND status <> 'cancelled'", [projectId]);
    if (!sum.c) throw new Error('Add milestones before activating');
    if (sum.n !== project.contract_cents) {
      throw new Error(`Milestones add up to $${(sum.n / 100).toLocaleString()} but the contract is $${(project.contract_cents / 100).toLocaleString()}. Adjust them or approve a change order.`);
    }
  }
  if (status === 'cancelled') {
    const held = balances(await query('SELECT * FROM escrow_ledger WHERE project_id = ?', [projectId]));
    if (held.held_cents || held.retained_cents || held.pending_cents) throw new Error('Refund or release the funds held for this project first');
  }
  await transaction(async ({ run }) => run('UPDATE escrow_projects SET status = ? WHERE id = ?', [status, projectId]));
  return { message: status === 'active' ? 'Project is active: the contractor can now submit milestones' : `Project ${status.replace('_', ' ')}` };
}

/* ---------- Funding ---------- */

/** How much the landlord should put in now: everything still owed (full) or the next unfunded milestones. */
export async function fundingQuote(projectId) {
  const detail = await getEscrowProject(projectId);
  if (detail.role !== 'manager') throw new Error('Only the landlord funds a project');
  const { project, totals } = detail;
  if (!['active', 'draft', 'on_hold'].includes(project.status)) throw new Error('This project is closed');
  const open = detail.milestones.filter((m) => !['released', 'cancelled'].includes(m.status));
  let amount = totals.funding_needed_cents;
  if (project.funding_mode === 'per_milestone' && open.length) {
    // Cover the next milestone that is not yet covered by what is held or on its way.
    let covered = totals.held_cents + totals.pending_cents;
    amount = 0;
    for (const m of open) {
      if (covered >= m.amount_cents) { covered -= m.amount_cents; continue; }
      amount = m.amount_cents - covered;
      break;
    }
  }
  return { project_id: project.id, transfer_group: `escrow_project_${project.id}`, amount_cents: amount, max_cents: totals.funding_needed_cents };
}

/**
 * Records funds received outside Stripe (wire or check into the escrow partner's trust account). Demo and
 * live-without-Stripe use this; Stripe-funded money is posted by the webhook instead.
 */
export async function recordManualFunding(projectId, values) {
  const quote = await fundingQuote(projectId);
  const amount = values.amount === undefined || values.amount === '' ? quote.amount_cents : cents(values.amount, 'Amount');
  if (amount <= 0) throw new Error('This project is fully funded');
  if (amount > quote.max_cents) throw new Error(`At most $${(quote.max_cents / 100).toLocaleString()} is still needed`);
  const user = await caller();
  const memo = optionalText(values.reference) ?? 'Manual deposit';
  await transaction(async ({ run }) => {
    await run(
      `INSERT INTO escrow_ledger (project_id, entry_type, debit_account, credit_account, amount_cents, memo, method, created_by)
       VALUES (?, 'funded', 'escrow_clearing', 'owner_funding', ?, ?, 'manual', ?)`,
      [projectId, amount, memo, user.id]
    );
    await run(
      `INSERT INTO escrow_ledger (project_id, entry_type, debit_account, credit_account, amount_cents, memo, method, created_by)
       VALUES (?, 'held', 'escrow_held', 'escrow_clearing', ?, ?, 'manual', ?)`,
      [projectId, amount, memo, user.id]
    );
  });
  return { message: `$${(amount / 100).toLocaleString()} recorded as held for this project` };
}

/* ---------- Document library ---------- */

const DOCUMENT_CATEGORY = { photo: 'other', inspection: 'inspection', invoice: 'invoice', lien_waiver: 'lien_waiver', other: 'other' };
const EVIDENCE_KIND = { inspection: 'inspection', invoice: 'invoice', lien_waiver: 'lien_waiver', permit: 'inspection' };

/**
 * Files an escrow record in the document library (public.documents), linked to the project and milestone,
 * so evidence and lien waivers show up in everyone's library with the library's sharing and RLS rules.
 * The file itself can be uploaded as a version later; links stay on the escrow row.
 */
async function fileDocument(run, { user, project, milestoneId = null, category, title, tags = [] }) {
  const id = globalThis.crypto.randomUUID();
  const stamp = now();
  await run(
    `INSERT INTO documents (id, owner_user_id, category, title, tags, property_id, project_id, milestone_id, current_version, is_sample, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, FALSE, ?, ?)`,
    [id, user.id, category, title.slice(0, 200), JSON.stringify(['escrow', ...tags]), project.property_id ?? null, project.id, milestoneId, stamp, stamp]
  );
  return id;
}

/** Library documents the caller attached by id; each must be on this project (or unfiled) and not deleted. */
async function attachedDocuments(value, projectId) {
  const ids = [...new Set(String(value ?? '').split(/[\s,]+/).filter(Boolean))].slice(0, 20);
  const docs = [];
  for (const id of ids) {
    if (!/^[0-9a-z-]{8,64}$/i.test(id)) throw new Error('Unknown document');
    const doc = await queryOne('SELECT id, title, category, project_id, mime_type FROM documents WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!doc || (doc.project_id !== null && doc.project_id !== undefined && String(doc.project_id) !== String(projectId))) {
      throw new Error('That document is not part of this project');
    }
    docs.push(doc);
  }
  return docs;
}

/* ---------- Submissions, approvals, disputes ---------- */

export async function submitMilestone(milestoneId, values) {
  const milestone = await queryOne('SELECT * FROM milestones WHERE id = ?', [milestoneId]);
  if (!milestone) throw new Error('Milestone not found');
  const access = await projectAccess(milestone.project_id);
  if (access.role === 'manager' || access.role === 'inspector') throw new Error('Only the contractor submits milestones');
  const splits = await query('SELECT milestone_id, contractor_id FROM milestone_splits WHERE milestone_id = ?', [milestoneId]);
  if (!inScope(access, milestone, splits)) throw new Error('Milestone not found');
  if (access.project.status !== 'active') throw new Error('The project is not active');
  if (!['pending', 'submitted'].includes(milestone.status)) throw new Error('This milestone is not open for submission');

  const evidence = [
    ...String(values.photoLinks ?? '').split(/\s+/).filter(Boolean).map((url, i) => ({ kind: 'photo', label: `Photo ${i + 1}`, url })),
    ...(optionalText(values.inspectionLink) || optionalText(values.inspectionLabel)
      ? [{ kind: 'inspection', label: optionalText(values.inspectionLabel) ?? 'Inspection report', url: optionalText(values.inspectionLink) }]
      : []),
    ...(optionalText(values.invoiceLink) ? [{ kind: 'invoice', label: 'Invoice', url: optionalText(values.invoiceLink) }] : []),
  ].map((e) => ({ ...e, url: httpsUrl(e.url) }));
  for (const doc of await attachedDocuments(values.documentIds, milestone.project_id)) {
    const kind = EVIDENCE_KIND[doc.category] ?? (String(doc.mime_type ?? '').startsWith('image/') ? 'photo' : 'other');
    evidence.push({ kind, label: doc.title, url: null, documentId: doc.id });
  }
  if (bool(milestone.requires_photos) && !evidence.some((e) => e.kind === 'photo')) throw new Error('Add at least one photo link');
  if (bool(milestone.requires_inspection) && !evidence.some((e) => e.kind === 'inspection')) throw new Error('Attach the inspection report');

  const contractorId = access.contractorIds.includes(milestone.assignee_contractor_id)
    ? milestone.assignee_contractor_id
    : access.memberships.find((m) => m.role === 'gc')?.contractor_id ?? access.contractorIds[0];
  await transaction(async ({ run, get }) => {
    await run("UPDATE milestone_submissions SET status = 'superseded' WHERE milestone_id = ? AND status = 'pending'", [milestoneId]);
    const submission = await get(
      `INSERT INTO milestone_submissions (milestone_id, contractor_id, submitted_by, notes, status) VALUES (?, ?, ?, ?, 'pending') RETURNING id`,
      [milestoneId, contractorId, access.user.id, optionalText(values.notes)]
    );
    for (const e of evidence) {
      // Every piece of evidence is a library document; uploaded files are linked, links get a record.
      const documentId = e.documentId ?? (await fileDocument(run, {
        user: access.user,
        project: access.project,
        milestoneId,
        category: DOCUMENT_CATEGORY[e.kind] ?? 'other',
        title: `${milestone.title}: ${e.label}`,
        tags: ['evidence', e.kind],
      }));
      if (e.documentId) await run('UPDATE documents SET project_id = ?, milestone_id = ? WHERE id = ? AND project_id IS NULL', [milestone.project_id, milestoneId, e.documentId]);
      await run('INSERT INTO milestone_evidence (submission_id, kind, label, url, document_id, uploaded_by) VALUES (?, ?, ?, ?, ?, ?)', [
        submission.id,
        e.kind,
        e.label.slice(0, 200),
        e.url,
        documentId,
        access.user.id,
      ]);
    }
    await run("UPDATE milestones SET status = 'submitted' WHERE id = ? AND status IN ('pending', 'submitted')", [milestoneId]);
  });
  return { message: 'Submitted for review. The landlord has been notified.' };
}

export async function decideMilestone(milestoneId, { decision, note }) {
  const milestone = await queryOne('SELECT * FROM milestones WHERE id = ?', [milestoneId]);
  if (!milestone) throw new Error('Milestone not found');
  const access = await projectAccess(milestone.project_id);
  oneOf(decision, ['approve', 'reject', 'inspector_approve'], 'decision');
  if (decision === 'inspector_approve') {
    if (access.role !== 'inspector' && access.role !== 'manager') throw new Error('Only the inspector signs off');
    if (!['submitted', 'approved'].includes(milestone.status)) throw new Error('Nothing to sign off yet');
    await transaction(async ({ run }) =>
      run('UPDATE milestones SET inspector_approved_at = ?, inspector_approved_by = ? WHERE id = ?', [now(), access.user.id, milestoneId])
    );
    return { message: 'Inspection sign-off recorded' };
  }
  if (access.role !== 'manager') throw new Error('Only the landlord approves milestones');
  if (milestone.status !== 'submitted') throw new Error('Only submitted milestones can be decided');
  const pending = await queryOne("SELECT id FROM milestone_submissions WHERE milestone_id = ? AND status = 'pending' ORDER BY id DESC", [milestoneId]);
  await transaction(async ({ run }) => {
    if (pending) {
      await run('UPDATE milestone_submissions SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?', [
        decision === 'approve' ? 'approved' : 'rejected',
        access.user.id,
        now(),
        optionalText(note),
        pending.id,
      ]);
    }
    await run('UPDATE milestones SET status = ?, approved_at = ?, approved_by = ? WHERE id = ?', [
      decision === 'approve' ? 'approved' : 'pending',
      decision === 'approve' ? now() : null,
      decision === 'approve' ? access.user.id : null,
      milestoneId,
    ]);
  });
  return { message: decision === 'approve' ? 'Approved. Release the funds once the lien waiver is in.' : 'Sent back to the contractor' };
}

export async function openDispute(milestoneId, { reason }) {
  const milestone = await queryOne('SELECT * FROM milestones WHERE id = ?', [milestoneId]);
  if (!milestone) throw new Error('Milestone not found');
  const access = await projectAccess(milestone.project_id);
  const splits = await query('SELECT milestone_id, contractor_id FROM milestone_splits WHERE milestone_id = ?', [milestoneId]);
  if (!inScope(access, milestone, splits)) throw new Error('Milestone not found');
  if (['released', 'cancelled'].includes(milestone.status)) throw new Error('This milestone is closed');
  const open = await queryOne("SELECT id FROM disputes WHERE milestone_id = ? AND status = 'open'", [milestoneId]);
  if (open) throw new Error('There is already an open dispute on this milestone');
  const role = access.role === 'manager' ? 'landlord' : access.role === 'inspector' ? 'inspector' : 'contractor';
  const text = requireText(reason, 'Reason').slice(0, 4000);
  await transaction(async ({ run, get }) => {
    const dispute = await get(
      `INSERT INTO disputes (project_id, milestone_id, opened_by, opened_by_role, reason, status) VALUES (?, ?, ?, ?, ?, 'open') RETURNING id`,
      [milestone.project_id, milestoneId, access.user.id, role, text]
    );
    await run("INSERT INTO dispute_messages (dispute_id, author, author_role, body) VALUES (?, ?, ?, ?)", [dispute.id, access.user.id, role, text]);
    await run("UPDATE milestones SET status = 'disputed' WHERE id = ? AND status NOT IN ('released', 'cancelled')", [milestoneId]);
  });
  return { message: 'Dispute opened. Releases on this milestone are paused.' };
}

export async function postDisputeMessage(disputeId, { body }) {
  const dispute = await queryOne('SELECT * FROM disputes WHERE id = ?', [disputeId]);
  if (!dispute) throw new Error('Dispute not found');
  const access = await projectAccess(dispute.project_id);
  if (dispute.status !== 'open') throw new Error('This dispute is closed');
  const role = access.role === 'manager' ? 'landlord' : access.role === 'inspector' ? 'inspector' : 'contractor';
  await transaction(async ({ run }) =>
    run('INSERT INTO dispute_messages (dispute_id, author, author_role, body) VALUES (?, ?, ?, ?)', [
      disputeId,
      access.user.id,
      role,
      requireText(body, 'Message').slice(0, 4000),
    ])
  );
  return { message: 'Message posted' };
}

export async function resolveDispute(disputeId, { resolution, outcome }) {
  const dispute = await queryOne('SELECT * FROM disputes WHERE id = ?', [disputeId]);
  if (!dispute) throw new Error('Dispute not found');
  const access = await projectAccess(dispute.project_id);
  if (access.role !== 'manager') throw new Error('Only the landlord resolves disputes');
  if (dispute.status !== 'open') throw new Error('This dispute is closed');
  oneOf(outcome, ['approve', 'resubmit'], 'outcome');
  const text = requireText(resolution, 'Resolution').slice(0, 4000);
  await transaction(async ({ run }) => {
    await run("UPDATE disputes SET status = 'resolved', resolution = ?, resolved_by = ?, resolved_at = ? WHERE id = ?", [text, access.user.id, now(), disputeId]);
    await run("INSERT INTO dispute_messages (dispute_id, author, author_role, body) VALUES (?, ?, 'landlord', ?)", [disputeId, access.user.id, `Resolved: ${text}`]);
    if (dispute.milestone_id) {
      await run(
        "UPDATE milestones SET status = ?, approved_at = ?, approved_by = ? WHERE id = ? AND status = 'disputed'",
        [outcome === 'approve' ? 'approved' : 'pending', outcome === 'approve' ? now() : null, outcome === 'approve' ? access.user.id : null, dispute.milestone_id]
      );
    }
  });
  return { message: outcome === 'approve' ? 'Resolved and approved' : 'Resolved; the contractor will resubmit' };
}

/* ---------- Lien waivers ---------- */

export async function recordLienWaiver(values) {
  const projectId = Number(values.projectId);
  const access = await projectAccess(projectId);
  const milestoneId = values.milestoneId ? Number(values.milestoneId) : null;
  const kind = oneOf(values.kind, ['conditional', 'unconditional'], 'waiver type');
  let contractorId = Number(values.contractorId);
  if (access.role !== 'manager') {
    if (!contractorId || !access.contractorIds.includes(contractorId)) contractorId = access.contractorIds[0];
  }
  if (!contractorId) throw new Error('Choose the contractor signing the waiver');
  let through;
  if (milestoneId) {
    const milestone = await queryOne('SELECT * FROM milestones WHERE id = ? AND project_id = ?', [milestoneId, projectId]);
    if (!milestone) throw new Error('Milestone not found');
    const splits = await query('SELECT milestone_id, contractor_id, amount_cents FROM milestone_splits WHERE milestone_id = ?', [milestoneId]);
    if (access.role !== 'manager' && !inScope(access, milestone, splits)) throw new Error('Milestone not found');
    const plan = releasePlan(milestone, access.project, splits);
    // The waiver covers exactly what this contractor is paid for the milestone (computed, not typed in).
    through = plan.payees.find((p) => p.contractor_id === contractorId)?.amount_cents;
    if (through === undefined) throw new Error('That contractor is not paid on this milestone');
  } else {
    const retained = balances(await query('SELECT * FROM escrow_ledger WHERE project_id = ?', [projectId])).retained_cents;
    through = retained;
  }
  const [attached] = await attachedDocuments(values.documentId, projectId);
  const company = (await queryOne('SELECT company_name FROM contractors WHERE id = ?', [contractorId]))?.company_name ?? 'Contractor';
  const signedOn = optionalDate(values.signedOn, 'Signed on') ?? todayIso();
  await transaction(async ({ run }) => {
    // The waiver is a library document (TCP-LW-01..04 templates); upload the signed copy to it any time.
    const documentId = attached?.id ?? (await fileDocument(run, {
      user: access.user,
      project: access.project,
      milestoneId,
      category: 'lien_waiver',
      title: `${kind === 'conditional' ? 'Conditional' : 'Unconditional'} lien waiver (${milestoneId ? 'progress' : 'final'}): ${company}, $${(through / 100).toLocaleString()}`,
      tags: ['lien-waiver', kind],
    }));
    if (attached) await run('UPDATE documents SET project_id = ?, milestone_id = ? WHERE id = ? AND project_id IS NULL', [projectId, milestoneId, attached.id]);
    await run(
      `INSERT INTO lien_waivers (project_id, milestone_id, contractor_id, kind, scope, through_amount_cents, signed_on, document_id, recorded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [projectId, milestoneId, contractorId, kind, milestoneId ? 'progress' : 'final', through, signedOn, documentId, access.user.id]
    );
  });
  return { message: `${kind === 'conditional' ? 'Conditional' : 'Unconditional'} lien waiver recorded` };
}

/* ---------- Releases ---------- */

/** Everything needed to release a milestone, computed from the database. Throws with the first blocker. */
export async function planMilestoneRelease(milestoneId) {
  const milestone = await queryOne('SELECT * FROM milestones WHERE id = ?', [milestoneId]);
  if (!milestone) throw new Error('Milestone not found');
  const detail = await getEscrowProject(milestone.project_id);
  if (detail.role !== 'manager') throw new Error('Only the landlord releases funds');
  const m = detail.milestones.find((x) => x.id === milestoneId);
  if (m.status === 'released') throw new Error('Already released');
  const { plan, blockers } = blockersFor(m, detail.project, {
    waivers: detail.waivers,
    disputes: detail.disputes,
    held: detail.totals.held_cents,
    splits: m.splits,
  });
  if (blockers.length) throw new Error(`Cannot release yet: ${blockers.join('; ')}`);
  const payeeRows = await query(
    `SELECT id, company_name, stripe_account_id, payouts_enabled FROM contractors WHERE id IN (${plan.payees.map(() => '?').join(', ')})`,
    plan.payees.map((p) => p.contractor_id)
  );
  return {
    milestone: m,
    project: detail.project,
    transfer_group: `escrow_project_${detail.project.id}`,
    retained_cents: plan.retained_cents,
    payees: plan.payees.map((p) => ({ ...p, ...payeeRows.find((r) => r.id === p.contractor_id), payouts_enabled: bool(payeeRows.find((r) => r.id === p.contractor_id)?.payouts_enabled) })),
  };
}

/**
 * Posts a planned release to the ledger: retainage moves to retainage_held, each payee's share to
 * contractor_payout. `transfers` maps contractor_id -> Stripe transfer id when the money moved through Stripe.
 */
export async function postMilestoneRelease(plan, { transfers = {}, method = 'manual' } = {}) {
  const user = await caller();
  const { milestone, project } = plan;
  const post = async ({ run }) => {
    if (plan.retained_cents > 0) {
      await run(
        `INSERT INTO escrow_ledger (project_id, milestone_id, contractor_id, entry_type, debit_account, credit_account, amount_cents, memo, method, idempotency_key, created_by)
         VALUES (?, ?, ?, 'retained', 'retainage_held', 'escrow_held', ?, ?, ?, ?, ?)`,
        [project.id, milestone.id, project.gc_contractor_id, plan.retained_cents, `Retainage on ${milestone.title}`, method, `retain-${milestone.id}`, user.id]
      );
    }
    for (const payee of plan.payees) {
      await run(
        `INSERT INTO escrow_ledger (project_id, milestone_id, contractor_id, entry_type, debit_account, credit_account, amount_cents, memo, method, stripe_object_id, idempotency_key, created_by)
         VALUES (?, ?, ?, 'released', 'contractor_payout', 'escrow_held', ?, ?, ?, ?, ?, ?)`,
        [
          project.id,
          milestone.id,
          payee.contractor_id,
          payee.amount_cents,
          `${milestone.title}${payee.split ? ' (pass-through)' : ''}`,
          method,
          transfers[payee.contractor_id] ?? null,
          `release-${milestone.id}-${payee.contractor_id}`,
          user.id,
        ]
      );
    }
    await run("UPDATE milestones SET status = 'released', released_at = ? WHERE id = ?", [now(), milestone.id]);
  };
  // Stripe-confirmed rows are posted with server privileges (clients may only post manual entries).
  if (method === 'stripe') await elevated(() => transaction(post));
  else await transaction(post);
  const paid = plan.payees.reduce((s, p) => s + p.amount_cents, 0);
  return { message: `Released $${(paid / 100).toLocaleString()}${plan.retained_cents ? `, held $${(plan.retained_cents / 100).toLocaleString()} retainage` : ''}` };
}

export async function releaseMilestone(milestoneId) {
  return postMilestoneRelease(await planMilestoneRelease(milestoneId));
}

/** Final completion: every milestone released and a final conditional waiver from the GC on file. */
export async function planRetainageRelease(projectId) {
  const detail = await getEscrowProject(projectId);
  if (detail.role !== 'manager') throw new Error('Only the landlord releases retainage');
  const { project, totals } = detail;
  if (!totals.retained_cents) throw new Error('No retainage is held for this project');
  if (detail.milestones.some((m) => !['released', 'cancelled'].includes(m.status))) throw new Error('Release every milestone first');
  if (detail.disputes.some((d) => d.status === 'open')) throw new Error('Resolve open disputes first');
  const final = detail.waivers.some(
    (w) => w.milestone_id === null && w.contractor_id === project.gc_contractor_id && w.kind === 'conditional' && w.through_amount_cents >= totals.retained_cents
  );
  if (!final) throw new Error("Record the general contractor's final conditional lien waiver first");
  const gc = await queryOne('SELECT id, company_name, stripe_account_id, payouts_enabled FROM contractors WHERE id = ?', [project.gc_contractor_id]);
  return { project, transfer_group: `escrow_project_${project.id}`, amount_cents: totals.retained_cents, payee: { ...gc, contractor_id: gc.id, payouts_enabled: bool(gc.payouts_enabled) } };
}

export async function postRetainageRelease(plan, { transferId = null, method = 'manual' } = {}) {
  const user = await caller();
  const post = async ({ run }) => {
    await run(
      `INSERT INTO escrow_ledger (project_id, contractor_id, entry_type, debit_account, credit_account, amount_cents, memo, method, stripe_object_id, idempotency_key, created_by)
       VALUES (?, ?, 'retainage_released', 'contractor_payout', 'retainage_held', ?, 'Retainage released at final completion', ?, ?, ?, ?)`,
      [plan.project.id, plan.payee.contractor_id, plan.amount_cents, method, transferId, `retainage-${plan.project.id}`, user.id]
    );
    await run("UPDATE escrow_projects SET status = 'completed', substantial_completion_on = COALESCE(substantial_completion_on, ?) WHERE id = ?", [todayIso(), plan.project.id]);
  };
  if (method === 'stripe') await elevated(() => transaction(post));
  else await transaction(post);
  return { message: `Retainage of $${(plan.amount_cents / 100).toLocaleString()} released; project completed` };
}

export async function releaseRetainage(projectId) {
  return postRetainageRelease(await planRetainageRelease(projectId));
}

/* ---------- Change orders ---------- */

export async function proposeChangeOrder(projectId, values) {
  const access = await projectAccess(projectId);
  if (access.role === 'sub' || access.role === 'inspector') throw new Error('Change orders come from the general contractor or the landlord');
  if (['completed', 'cancelled'].includes(access.project.status)) throw new Error('This project is closed');
  const milestoneId = values.milestoneId ? Number(values.milestoneId) : null;
  if (milestoneId && !(await queryOne('SELECT id FROM milestones WHERE id = ? AND project_id = ?', [milestoneId, projectId]))) {
    throw new Error('Milestone not found');
  }
  const gcId = access.memberships?.find((m) => m.role === 'gc')?.contractor_id ?? null;
  await transaction(async ({ run }) =>
    run(
      `INSERT INTO change_orders (project_id, milestone_id, title, reason, amount_delta_cents, days_delta, status, requested_by_contractor_id, requested_by)
       VALUES (?, ?, ?, ?, ?, ?, 'proposed', ?, ?)`,
      [
        projectId,
        milestoneId,
        requireText(values.title, 'Title').slice(0, 140),
        optionalText(values.reason),
        cents(values.amountDelta, 'Amount change', { allowNegative: true, allowZero: true }),
        Math.max(-365, Math.min(365, Math.round(Number(values.daysDelta) || 0))),
        gcId,
        access.user.id,
      ]
    )
  );
  return { message: access.role === 'manager' ? 'Change order drafted' : 'Change order sent to the landlord for approval' };
}

export async function decideChangeOrder(changeOrderId, approve) {
  const order = await queryOne('SELECT * FROM change_orders WHERE id = ?', [changeOrderId]);
  if (!order) throw new Error('Change order not found');
  const access = await projectAccess(order.project_id);
  if (access.role !== 'manager') throw new Error('Only the landlord approves change orders');
  if (order.status !== 'proposed') throw new Error('Already decided');
  await transaction(async ({ run, get }) => {
    await run('UPDATE change_orders SET status = ?, decided_by = ?, decided_at = ? WHERE id = ?', [approve ? 'approved' : 'rejected', access.user.id, now(), changeOrderId]);
    if (!approve) return;
    const project = await get('SELECT contract_cents, target_completion_on FROM escrow_projects WHERE id = ?', [order.project_id]);
    const contract = project.contract_cents + order.amount_delta_cents;
    if (contract <= 0) throw new Error('The contract cannot drop to zero');
    let target = project.target_completion_on;
    if (target && order.days_delta) {
      const d = new Date(`${target}T12:00:00Z`);
      d.setUTCDate(d.getUTCDate() + order.days_delta);
      target = d.toISOString().slice(0, 10);
    }
    await run('UPDATE escrow_projects SET contract_cents = ?, target_completion_on = ? WHERE id = ?', [contract, target, order.project_id]);
    if (!order.amount_delta_cents) return;
    if (order.milestone_id) {
      const m = await get('SELECT amount_cents, status FROM milestones WHERE id = ?', [order.milestone_id]);
      if (['released', 'cancelled'].includes(m.status)) throw new Error('That milestone is closed; leave the milestone empty to add a new one');
      if (m.amount_cents + order.amount_delta_cents < 0) throw new Error('The milestone amount cannot go below zero');
      await run('UPDATE milestones SET amount_cents = ? WHERE id = ?', [m.amount_cents + order.amount_delta_cents, order.milestone_id]);
    } else {
      if (order.amount_delta_cents < 0) throw new Error('Pick the milestone a reduction applies to');
      const next = await get('SELECT COALESCE(MAX(position), 0) + 1 AS n FROM milestones WHERE project_id = ?', [order.project_id]);
      await run(
        `INSERT INTO milestones (project_id, position, title, description, amount_cents, requires_photos, requires_inspection, requires_lien_waiver, requires_inspector_approval, status)
         VALUES (?, ?, ?, ?, ?, TRUE, FALSE, TRUE, FALSE, 'pending')`,
        [order.project_id, Math.min(next.n, 100), `Change order: ${order.title}`.slice(0, 140), order.reason, order.amount_delta_cents]
      );
    }
  });
  return { message: approve ? 'Change order approved; contract and milestones updated' : 'Change order rejected' };
}

/* ---------- Ledger corrections ---------- */

/** Returns held funds to the landlord (e.g. a cancelled scope). Posted as a refund entry, never an edit. */
export async function refundHeldFunds(projectId, values) {
  const detail = await getEscrowProject(projectId);
  if (detail.role !== 'manager') throw new Error('Only the landlord can refund');
  const open = detail.milestones.filter((m) => !['released', 'cancelled'].includes(m.status)).reduce((s, m) => s + m.amount_cents, 0);
  const spare = detail.totals.held_cents - (detail.project.status === 'cancelled' ? 0 : open);
  const amount = cents(values.amount, 'Refund amount');
  if (amount > Math.max(0, spare)) throw new Error(`Only $${(Math.max(0, spare) / 100).toLocaleString()} is not committed to open milestones`);
  const user = await caller();
  await transaction(async ({ run }) =>
    run(
      `INSERT INTO escrow_ledger (project_id, entry_type, debit_account, credit_account, amount_cents, memo, method, created_by)
       VALUES (?, 'refunded', 'owner_funding', 'escrow_held', ?, ?, 'manual', ?)`,
      [projectId, amount, optionalText(values.reference) ?? 'Refund to owner', user.id]
    )
  );
  return { message: 'Refund recorded' };
}
