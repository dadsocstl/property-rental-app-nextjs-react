'use server';

import * as core from '@/lib/core/offmarket';
import { runAction } from '@/lib/server/action';
import { ensureManagedOrganization } from '@/lib/server/org-bootstrap';
import { fetchRentEstimate, isRentCastConfigured } from '@/lib/offmarket/rentcast';

async function withOrg(work) {
  return runAction(async (claims) => {
    const user = await import('@/lib/core/data').then((mod) => mod.getSessionUser());
    await ensureManagedOrganization(claims, user?.username ?? user?.name);
    return work(claims);
  });
}

export async function listPublicListings(...args) {
  return runAction(() => core.listPublicListings(...args), { access: 'public' });
}
export async function getListing(...args) {
  return runAction(() => core.getListing(...args), { access: 'public' });
}
export async function listMyListings() {
  return runAction(() => core.listMyListings());
}
export async function createListing(...args) {
  return withOrg(() => core.createListing(...args));
}
export async function updateListing(...args) {
  return runAction(() => core.updateListing(...args));
}
export async function setListingStatus(...args) {
  return runAction(() => core.setListingStatus(...args));
}

export async function deleteListing(...args) {
  return runAction(() => core.deleteListing(...args));
}
export async function listMyCriteria() {
  return runAction(() => core.listMyCriteria());
}
export async function saveCriteria(...args) {
  return withOrg(() => core.saveCriteria(...args));
}
export async function deleteCriteria(...args) {
  return runAction(() => core.deleteCriteria(...args));
}
export async function listMyMatches() {
  return runAction(() => core.listMyMatches());
}
export async function getMatch(...args) {
  return runAction(() => core.getMatch(...args));
}
export async function consentToMatch(...args) {
  return runAction(() => core.consentToMatch(...args));
}
export async function declineMatch(...args) {
  return runAction(() => core.declineMatch(...args));
}
export async function listMessages(...args) {
  return runAction(() => core.listMessages(...args));
}
export async function sendMessage(...args) {
  return runAction(() => core.sendMessage(...args));
}
export async function blockUser(...args) {
  return runAction(() => core.blockUser(...args));
}
export async function unblockUser(...args) {
  return runAction(() => core.unblockUser(...args));
}
export async function listBlocks() {
  return runAction(() => core.listBlocks());
}
export async function reportAbuse(...args) {
  return runAction(() => core.reportAbuse(...args));
}
export async function submitVerification(...args) {
  return runAction(() => core.submitVerification(...args));
}
export async function listMyVerifications(...args) {
  return runAction(() => core.listMyVerifications(...args));
}
export async function isPlatformAdmin() {
  return runAction(() => core.isPlatformAdmin());
}
export async function listPendingVerifications() {
  return runAction(() => core.listPendingVerifications());
}
export async function reviewVerification(...args) {
  return runAction(() => core.reviewVerification(...args));
}
export async function listOpenReports() {
  return runAction(() => core.listOpenReports());
}
export async function reviewReport(...args) {
  return runAction(() => core.reviewReport(...args));
}
export async function listFairHousingFlags() {
  return runAction(() => core.listFairHousingFlags());
}
export async function listScenarios() {
  return runAction(() => core.listScenarios());
}
export async function getScenario(...args) {
  return runAction(() => core.getScenario(...args));
}
export async function saveScenario(...args) {
  return withOrg(() => core.saveScenario(...args));
}
export async function deleteScenario(...args) {
  return runAction(() => core.deleteScenario(...args));
}
export async function estimateNetProceeds(...args) {
  return runAction(() => core.estimateNetProceeds(...args));
}
export async function estimateRentVsSell(...args) {
  return runAction(() => core.estimateRentVsSell(...args));
}
export async function lookupRentEstimate(address, options) {
  return runAction(() => fetchRentEstimate(address, options));
}
export async function rentCastStatus() {
  return runAction(async () => ({ configured: isRentCastConfigured() }), { access: 'public' });
}
