'use server';

// Generated wrappers: each Server Action verifies the Supabase session and runs the lib/core function as
// that user (Row Level Security applies). Hand-written ones live in lib/actions/custom-*.js.
import * as core from '@/lib/core/reviews';
import { runAction } from '@/lib/server/action';

export async function getReviewableLeases(...args) {
  return runAction(() => core.getReviewableLeases(...args), { name: 'reviews.getReviewableLeases' });
}

export async function isModerator(...args) {
  return runAction(() => core.isModerator(...args), { name: 'reviews.isModerator' });
}

export async function getMyWrittenReviews(...args) {
  return runAction(() => core.getMyWrittenReviews(...args), { name: 'reviews.getMyWrittenReviews' });
}

export async function getReviewsAboutMe(...args) {
  return runAction(() => core.getReviewsAboutMe(...args), { name: 'reviews.getReviewsAboutMe' });
}

export async function getTenantReviews(...args) {
  return runAction(() => core.getTenantReviews(...args), { name: 'reviews.getTenantReviews' });
}

export async function getLandlordReviewsForProperty(...args) {
  return runAction(() => core.getLandlordReviewsForProperty(...args), { name: 'reviews.getLandlordReviewsForProperty' });
}

export async function writeReview(...args) {
  return runAction(() => core.writeReview(...args), { name: 'reviews.writeReview' });
}

export async function updateReview(...args) {
  return runAction(() => core.updateReview(...args), { name: 'reviews.updateReview' });
}

export async function deleteReview(...args) {
  return runAction(() => core.deleteReview(...args), { name: 'reviews.deleteReview' });
}

export async function respondToReview(...args) {
  return runAction(() => core.respondToReview(...args), { name: 'reviews.respondToReview' });
}

export async function disputeReview(...args) {
  return runAction(() => core.disputeReview(...args), { name: 'reviews.disputeReview' });
}

export async function getModerationQueue(...args) {
  return runAction(() => core.getModerationQueue(...args), { name: 'reviews.getModerationQueue' });
}

export async function moderateReview(...args) {
  return runAction(() => core.moderateReview(...args), { name: 'reviews.moderateReview' });
}

export async function moderateResponse(...args) {
  return runAction(() => core.moderateResponse(...args), { name: 'reviews.moderateResponse' });
}

export async function resolveDispute(...args) {
  return runAction(() => core.resolveDispute(...args), { name: 'reviews.resolveDispute' });
}
