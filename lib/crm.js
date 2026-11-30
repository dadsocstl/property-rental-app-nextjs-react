// Data access for components. Demo mode runs lib/core against the in-browser SQLite database; live mode
// calls the same lib/core functions as Server Actions (lib/actions) against Supabase Postgres with RLS.
// A new lib/core function needs a wrapper in lib/actions and an entry here.
import * as remote from '@/lib/actions/crm';
import * as core from '@/lib/core/crm';
import { DEMO_DATA } from '@/lib/dev';
import { unwrap } from '@/lib/remote';

export { LEAD_STAGES, LEAD_SOURCES, ACTIVITY_KINDS } from '@/lib/core/crm';

const live = (name) => (...args) => unwrap(remote[name](...args));
const pick = (name) => (DEMO_DATA ? core[name] : live(name));

export const getLeads = pick('getLeads');
export const getLeadActivities = pick('getLeadActivities');
export const addLead = pick('addLead');
export const setLeadStage = pick('setLeadStage');
export const setFollowUp = pick('setFollowUp');
export const logActivity = pick('logActivity');
export const recordVerification = pick('recordVerification');
export const promoteLead = pick('promoteLead');
export const deleteLead = pick('deleteLead');
