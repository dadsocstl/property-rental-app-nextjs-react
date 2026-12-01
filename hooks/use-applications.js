'use client';

import * as apps from '@/lib/applications';
import * as profiles from '@/lib/renter-profile';
import * as reviews from '@/lib/reviews';
import useSWR from 'swr';

const options = { revalidateOnFocus: false };
// Keys start with 'db' so refreshDb() revalidates them after any write.
const useDb = (key, fetcher) => useSWR(key ? ['db', ...key] : null, () => fetcher(), options);

export const useMyApplicationsAll = (userId) => useDb(userId && ['applications', 'mine', userId], apps.getMyApplicationsAll);
export const useMyApplication = (id) => useDb(id && ['applications', 'one', String(id)], () => apps.getMyApplication(Number(id)));
export const useMyBankAccounts = (userId) => useDb(userId && ['applications', 'bank', userId], apps.getMyBankAccounts);
export const useApplicantDetail = (id) => useDb(id && ['applications', 'detail', id], () => apps.getApplicantDetail(id));
export const useApplicantProfile = (id) => useDb(id && ['profiles', 'applicant', id], () => profiles.getApplicantProfile(id));

export const useMyProfileSettings = (userId) => useDb(userId && ['profiles', 'settings', userId], profiles.getMyProfileSettings);
export const useMyLandlordView = (userId) => useDb(userId && ['profiles', 'preview', userId], profiles.getMyLandlordView);
export const useTenantProfile = (renterId) => useDb(renterId && ['profiles', 'tenant', renterId], () => profiles.getTenantProfile(renterId));

export const useReviewableLeases = (userId) => useDb(userId && ['reviews', 'reviewable', userId], reviews.getReviewableLeases);
export const useReviewsAboutMe = (userId) => useDb(userId && ['reviews', 'about', userId], reviews.getReviewsAboutMe);
export const useMyWrittenReviews = (userId) => useDb(userId && ['reviews', 'written', userId], reviews.getMyWrittenReviews);
export const useTenantReviews = (renterId) => useDb(renterId && ['reviews', 'tenant', renterId], () => reviews.getTenantReviews(renterId));
export const useLandlordReviews = (propertyId) =>
  useDb(propertyId && ['reviews', 'property', propertyId], () => reviews.getLandlordReviewsForProperty(propertyId));
export const useIsModerator = (userId) => useDb(userId && ['reviews', 'moderator', userId], reviews.ensureModerator);
export const useModerationQueue = (enabled) => useDb(enabled && ['reviews', 'queue'], reviews.getModerationQueue);
