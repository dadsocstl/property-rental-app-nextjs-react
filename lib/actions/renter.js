'use server';

// Generated wrappers: each Server Action verifies the Supabase session and runs the lib/core function as
// that user (Row Level Security applies). Hand-written ones live in lib/actions/custom-*.js.
import * as core from '@/lib/core/renter';
import { runAction } from '@/lib/server/action';

export async function getRenterAccount(...args) {
  return runAction(() => core.getRenterAccount(...args));
}

export async function submitRenterWorkOrder(...args) {
  return runAction(() => core.submitRenterWorkOrder(...args));
}

export async function addRenterTicketComment(...args) {
  return runAction(() => core.addRenterTicketComment(...args));
}

export async function cancelRenterWorkOrder(...args) {
  return runAction(() => core.cancelRenterWorkOrder(...args));
}
