// Data access for components. Demo mode runs lib/core against the in-browser SQLite database; live mode
// calls the same lib/core functions as Server Actions (lib/actions) against Supabase Postgres with RLS.
// A new lib/core function needs a wrapper in lib/actions and an entry here.
import * as generated from '@/lib/actions/apply';
import * as custom from '@/lib/actions/custom-apply';
import * as core from '@/lib/core/apply';
import { DEMO_DATA } from '@/lib/dev';
import { unwrap } from '@/lib/remote';

const remote = { ...generated, ...custom };
const live = (name) => (...args) => unwrap(remote[name](...args));
const pick = (name) => (DEMO_DATA ? core[name] : live(name));

export const getApplyableUnits = pick('getApplyableUnits');
export const getMyApplications = pick('getMyApplications');
export const submitApplication = pick('submitApplication');
export const withdrawApplication = pick('withdrawApplication');
