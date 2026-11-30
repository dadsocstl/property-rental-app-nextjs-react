// Data access for the escrow screens. Demo mode runs lib/core/escrow against the in-browser SQLite database
// (no money moves; funding and releases are bookkeeping only); live mode calls the Server Actions in
// lib/actions/escrow.js (Supabase with RLS, Stripe Connect when ESCROW_STRIPE_ENABLED=true).
import * as remote from '@/lib/actions/escrow';
import * as core from '@/lib/core/escrow';
import { DEMO_DATA } from '@/lib/dev';
import { unwrap } from '@/lib/remote';

export { PROJECT_KINDS, FUNDING_MODES, CONTRACTOR_TRADES, W9_STATUSES, EVIDENCE_KINDS, STANDARD_SCHEDULE, releasePlan, retainageFor } from '@/lib/core/escrow';

const live = (name) => (...args) => unwrap(remote[name](...args));
const pick = (name, demo = core[name]) => (DEMO_DATA ? demo : live(name));

export const getEscrowConfig = pick('getEscrowConfig', async () => ({ demo: true, stripe: false }));
export const getEscrowOverview = pick('getEscrowOverview');
export const getEscrowProject = pick('getEscrowProject');
export const getContractors = pick('getContractors');
export const getContractorPortal = pick('getContractorPortal');
export const inviteContractor = pick('inviteContractor');
export const updateContractorCompliance = pick('updateContractorCompliance');
export const addSubcontractor = pick('addSubcontractor');
export const addProjectMember = pick('addProjectMember');
export const createEscrowProject = pick('createEscrowProject');
export const addMilestone = pick('addMilestone');
export const setMilestoneSplit = pick('setMilestoneSplit');
export const setProjectStatus = pick('setProjectStatus');
export const submitMilestone = pick('submitMilestone');
export const decideMilestone = pick('decideMilestone');
export const openDispute = pick('openDispute');
export const postDisputeMessage = pick('postDisputeMessage');
export const resolveDispute = pick('resolveDispute');
export const recordLienWaiver = pick('recordLienWaiver');
export const proposeChangeOrder = pick('proposeChangeOrder');
export const decideChangeOrder = pick('decideChangeOrder');
export const refundHeldFunds = pick('refundHeldFunds');
export const fundProject = pick('fundProject', core.recordManualFunding);
export const releaseMilestone = pick('releaseMilestone');
export const releaseRetainage = pick('releaseRetainage');
export const payoutOnboarding = pick('payoutOnboarding', async () => {
  throw new Error('Payout onboarding is not available in demo mode');
});
