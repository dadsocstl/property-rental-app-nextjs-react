// Data access for components. Demo mode runs lib/core against the in-browser SQLite database; live mode
// calls the same lib/core functions as Server Actions (lib/actions) against Supabase Postgres with RLS.
// A new lib/core function needs a wrapper in lib/actions and an entry here.
import * as remote from '@/lib/actions/renter';
import * as core from '@/lib/core/renter';
import { DEMO_DATA } from '@/lib/dev';
import { unwrap } from '@/lib/remote';

export { TICKET_PRIORITIES } from '@/lib/core/renter';

const live = (name) => (...args) => unwrap(remote[name](...args));
const pick = (name) => (DEMO_DATA ? core[name] : live(name));

export const getRenterAccount = pick('getRenterAccount');
export const submitRenterWorkOrder = pick('submitRenterWorkOrder');
export const addRenterTicketComment = pick('addRenterTicketComment');
export const cancelRenterWorkOrder = pick('cancelRenterWorkOrder');
/** Demo mode only: live accounts sign in with Supabase Auth and pay through Stripe (see app/api/stripe). */
export const prepareRenterPayment = (...args) => {
  if (!DEMO_DATA) throw new Error('prepareRenterPayment is only available in demo mode');
  return core.prepareRenterPayment(...args);
};
/** Demo mode only: live accounts sign in with Supabase Auth and pay through Stripe (see app/api/stripe). */
export const recordRenterPayment = (...args) => {
  if (!DEMO_DATA) throw new Error('recordRenterPayment is only available in demo mode');
  return core.recordRenterPayment(...args);
};
