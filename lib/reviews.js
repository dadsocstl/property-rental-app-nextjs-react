// Data access for reviews: demo mode runs lib/core in the browser; live mode calls the Server Actions.
import * as generated from '@/lib/actions/reviews';
import * as custom from '@/lib/actions/custom-reviews';
import * as core from '@/lib/core/reviews';
import { DEMO_DATA } from '@/lib/dev';
import { unwrap } from '@/lib/remote';

const remote = { ...generated, ...custom };
const live = (name) => (...args) => unwrap(remote[name](...args));
const pick = (name) => (DEMO_DATA ? core[name] : live(name));

export const getReviewableLeases = pick('getReviewableLeases');
export const isModerator = pick('isModerator');
export const getMyWrittenReviews = pick('getMyWrittenReviews');
export const getReviewsAboutMe = pick('getReviewsAboutMe');
export const getTenantReviews = pick('getTenantReviews');
export const getLandlordReviewsForProperty = pick('getLandlordReviewsForProperty');
export const writeReview = pick('writeReview');
export const updateReview = pick('updateReview');
export const deleteReview = pick('deleteReview');
export const respondToReview = pick('respondToReview');
export const disputeReview = pick('disputeReview');
export const getModerationQueue = pick('getModerationQueue');
export const moderateReview = pick('moderateReview');
export const moderateResponse = pick('moderateResponse');
export const resolveDispute = pick('resolveDispute');

export { DISPUTE_REASONS, LANDLORD_RATINGS, MIN_LEASE_DAYS, REVIEW_STATUS_LABELS, TENANT_RATINGS } from '@/lib/core/reviews';

/** Live: adds ADMIN_EMAILS admins as moderators on first use. Demo: the seeded moderator list. */
export const ensureModerator = DEMO_DATA ? core.isModerator : live('ensureModerator');
