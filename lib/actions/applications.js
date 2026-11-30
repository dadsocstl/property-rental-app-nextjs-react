'use server';

// Generated wrappers: each Server Action verifies the Supabase session and runs the lib/core function as
// that user (Row Level Security applies). Hand-written ones live in lib/actions/custom-*.js.
import * as core from '@/lib/core/applications';
import { runAction } from '@/lib/server/action';

export async function getMyApplicationsAll(...args) {
  return runAction(() => core.getMyApplicationsAll(...args), { name: 'applications.getMyApplicationsAll' });
}

export async function getMyApplication(...args) {
  return runAction(() => core.getMyApplication(...args), { name: 'applications.getMyApplication' });
}

export async function startApplication(...args) {
  return runAction(() => core.startApplication(...args), { name: 'applications.startApplication' });
}

export async function saveApplicationStep(...args) {
  return runAction(() => core.saveApplicationStep(...args), { name: 'applications.saveApplicationStep' });
}

export async function submitApplicationDraft(...args) {
  return runAction(() => core.submitApplicationDraft(...args), { name: 'applications.submitApplicationDraft' });
}

export async function discardDraft(...args) {
  return runAction(() => core.discardDraft(...args), { name: 'applications.discardDraft' });
}

export async function setProfileSharing(...args) {
  return runAction(() => core.setProfileSharing(...args), { name: 'applications.setProfileSharing' });
}

export async function addApplicationDocument(...args) {
  return runAction(() => core.addApplicationDocument(...args), { name: 'applications.addApplicationDocument' });
}

export async function removeApplicationDocument(...args) {
  return runAction(() => core.removeApplicationDocument(...args), { name: 'applications.removeApplicationDocument' });
}

export async function getMyBankAccounts(...args) {
  return runAction(() => core.getMyBankAccounts(...args), { name: 'applications.getMyBankAccounts' });
}

export async function getApplicantDetail(...args) {
  return runAction(() => core.getApplicantDetail(...args), { name: 'applications.getApplicantDetail' });
}

export async function decideApplicationWithReason(...args) {
  return runAction(() => core.decideApplicationWithReason(...args), { name: 'applications.decideApplicationWithReason' });
}

export async function markAdverseActionSent(...args) {
  return runAction(() => core.markAdverseActionSent(...args), { name: 'applications.markAdverseActionSent' });
}
