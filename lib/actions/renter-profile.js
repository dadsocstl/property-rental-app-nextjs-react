'use server';

// Generated wrappers: each Server Action verifies the Supabase session and runs the lib/core function as
// that user (Row Level Security applies). Hand-written ones live in lib/actions/custom-*.js.
import * as core from '@/lib/core/renter-profile';
import { runAction } from '@/lib/server/action';

export async function getMyProfileSettings(...args) {
  return runAction(() => core.getMyProfileSettings(...args), { name: 'renter-profile.getMyProfileSettings' });
}

export async function saveMyProfileSettings(...args) {
  return runAction(() => core.saveMyProfileSettings(...args), { name: 'renter-profile.saveMyProfileSettings' });
}

export async function getMyLandlordView(...args) {
  return runAction(() => core.getMyLandlordView(...args), { name: 'renter-profile.getMyLandlordView' });
}

export async function getApplicantProfile(...args) {
  return runAction(() => core.getApplicantProfile(...args), { name: 'renter-profile.getApplicantProfile' });
}

export async function getTenantProfile(...args) {
  return runAction(() => core.getTenantProfile(...args), { name: 'renter-profile.getTenantProfile' });
}
