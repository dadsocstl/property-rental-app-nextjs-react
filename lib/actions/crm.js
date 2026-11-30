'use server';

// Generated wrappers: each Server Action verifies the Supabase session and runs the lib/core function as
// that user (Row Level Security applies). Hand-written ones live in lib/actions/custom-*.js.
import * as core from '@/lib/core/crm';
import { runAction } from '@/lib/server/action';

export async function getLeads(...args) {
  return runAction(() => core.getLeads(...args));
}

export async function getLeadActivities(...args) {
  return runAction(() => core.getLeadActivities(...args));
}

export async function addLead(...args) {
  return runAction(() => core.addLead(...args));
}

export async function setLeadStage(...args) {
  return runAction(() => core.setLeadStage(...args));
}

export async function setFollowUp(...args) {
  return runAction(() => core.setFollowUp(...args));
}

export async function logActivity(...args) {
  return runAction(() => core.logActivity(...args));
}

export async function recordVerification(...args) {
  return runAction(() => core.recordVerification(...args));
}

export async function promoteLead(...args) {
  return runAction(() => core.promoteLead(...args));
}

export async function deleteLead(...args) {
  return runAction(() => core.deleteLead(...args));
}
