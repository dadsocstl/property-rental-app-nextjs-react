'use server';

// Generated wrappers: each Server Action verifies the Supabase session and runs the lib/core function as
// that user (Row Level Security applies). Hand-written ones live in lib/actions/custom-*.js.
import * as core from '@/lib/core/apply';
import { runAction } from '@/lib/server/action';

export async function getApplyableUnits(...args) {
  return runAction(() => core.getApplyableUnits(...args), { access: 'public' });
}

export async function getMyApplications(...args) {
  return runAction(() => core.getMyApplications(...args));
}

export async function withdrawApplication(...args) {
  return runAction(() => core.withdrawApplication(...args));
}
