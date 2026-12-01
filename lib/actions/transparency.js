'use server';

import * as core from '@/lib/core/transparency';
import { runAction } from '@/lib/server/action';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export async function listDataSources(...args) {
  return runAction(() => core.listDataSources(...args), { access: 'public', name: 'listDataSources' });
}
export async function listManagementEntities(...args) {
  return runAction(() => core.listManagementEntities(...args), { access: 'public', name: 'listManagementEntities' });
}
export async function getManagementEntity(...args) {
  return runAction(() => core.getManagementEntity(...args), { access: 'public', name: 'getManagementEntity' });
}
export async function getScorecardForProperty(...args) {
  return runAction(() => core.getScorecardForProperty(...args), { access: 'public', name: 'getScorecardForProperty' });
}
export async function listListingFees(...args) {
  return runAction(() => core.listListingFees(...args), { access: 'public', name: 'listListingFees' });
}
export async function getFeeBreakdown(...args) {
  return runAction(() => core.getFeeBreakdown(...args), { access: 'public', name: 'getFeeBreakdown' });
}
export async function compareSavedListingFees(...args) {
  return runAction(() => core.compareSavedListingFees(...args), { access: 'public', name: 'compareSavedListingFees' });
}
export async function listPendingMatches(...args) {
  return runAction(() => core.listPendingMatches(...args));
}
export async function upsertManagementEntity(...args) {
  return runAction(() => core.upsertManagementEntity(...args));
}
export async function reviewEntityLink(...args) {
  return runAction(() => core.reviewEntityLink(...args));
}
export async function linkEntityToProperty(...args) {
  return runAction(() => core.linkEntityToProperty(...args));
}
export async function refreshEntityMetrics(...args) {
  return runAction(() => core.refreshEntityMetrics(...args));
}
export async function fileScorecardDispute(...args) {
  return runAction(() => core.fileScorecardDispute(...args));
}
export async function respondToScorecardDispute(...args) {
  return runAction(() => core.respondToScorecardDispute(...args));
}
export async function listManagedListingFees(...args) {
  return runAction(() => core.listManagedListingFees(...args));
}
export async function upsertListingFee(...args) {
  return runAction(() => core.upsertListingFee(...args));
}
export async function deleteListingFee(...args) {
  return runAction(() => core.deleteListingFee(...args));
}
export async function listDepositLedger(...args) {
  return runAction(() => core.listDepositLedger(...args));
}
export async function addDepositEvent(...args) {
  return runAction(() => core.addDepositEvent(...args));
}
export async function listLeaseScans(...args) {
  return runAction(() => core.listLeaseScans(...args));
}
export async function getLeaseScan(...args) {
  return runAction(() => core.getLeaseScan(...args));
}
export async function deleteLeaseScan(...args) {
  return runAction(async () => {
    const scan = await core.getLeaseScan(...args);
    if (!scan) throw new Error('Scan not found.');
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.storage.from('lease-scans').remove([scan.storage_path]);
    if (error) throw new Error('Could not remove the stored lease. Please try again.');
    const deleted = await core.deleteLeaseScan(...args);
    return { message: deleted.message };
  });
}
export async function listEntitiesAndPropertiesForMatching(...args) {
  return runAction(() => core.listEntitiesAndPropertiesForMatching(...args));
}
