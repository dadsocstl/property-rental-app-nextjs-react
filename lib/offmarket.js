// Off-market marketplace and net-sheet calculators.
// Demo mode runs lib/core against the in-browser SQLite database; live mode calls the same
// functions as Server Actions against Supabase Postgres with RLS.
import * as remote from '@/lib/actions/offmarket';
import * as core from '@/lib/core/offmarket';
import { DEMO_DATA } from '@/lib/dev';
import { unwrap } from '@/lib/remote';
import { computeNetSheet } from '@/lib/offmarket/net-sheet';
import { computeRentVsSell } from '@/lib/offmarket/rent-vs-sell';
import { SOURCES, DISCLAIMER, sourceList } from '@/lib/offmarket/sources';
import { fairHousingCheck } from '@/lib/offmarket/fair-housing';

export { computeNetSheet, computeRentVsSell, SOURCES, DISCLAIMER, sourceList, fairHousingCheck };

const live = (name) => (...args) => unwrap(remote[name](...args));
const pick = (name) => (DEMO_DATA ? core[name] : live(name));

export const listPublicListings = pick('listPublicListings');
export const getListing = pick('getListing');
export const listMyListings = pick('listMyListings');
export const createListing = pick('createListing');
export const updateListing = pick('updateListing');
export const setListingStatus = pick('setListingStatus');
export const deleteListing = pick('deleteListing');
export const listMyCriteria = pick('listMyCriteria');
export const saveCriteria = pick('saveCriteria');
export const deleteCriteria = pick('deleteCriteria');
export const listMyMatches = pick('listMyMatches');
export const getMatch = pick('getMatch');
export const consentToMatch = pick('consentToMatch');
export const declineMatch = pick('declineMatch');
export const listMessages = pick('listMessages');
export const sendMessage = pick('sendMessage');
export const blockUser = pick('blockUser');
export const unblockUser = pick('unblockUser');
export const listBlocks = pick('listBlocks');
export const reportAbuse = pick('reportAbuse');
export const submitVerification = pick('submitVerification');
export const listMyVerifications = pick('listMyVerifications');
export const isPlatformAdmin = pick('isPlatformAdmin');
export const listPendingVerifications = pick('listPendingVerifications');
export const reviewVerification = pick('reviewVerification');
export const listOpenReports = pick('listOpenReports');
export const reviewReport = pick('reviewReport');
export const listFairHousingFlags = pick('listFairHousingFlags');
export const listScenarios = pick('listScenarios');
export const getScenario = pick('getScenario');
export const saveScenario = pick('saveScenario');
export const deleteScenario = pick('deleteScenario');
export const estimateNetProceeds = pick('estimateNetProceeds');
export const estimateRentVsSell = pick('estimateRentVsSell');

export function lookupRentEstimate(...args) {
  if (DEMO_DATA) {
    return Promise.resolve({
      status: 'not_configured',
      provider: 'rentcast',
      message: 'RentCast is not called in demo mode. Enter a monthly rent yourself.',
      estimate: null,
    });
  }
  return unwrap(remote.lookupRentEstimate(...args));
}

export function rentCastStatus() {
  if (DEMO_DATA) return Promise.resolve({ configured: false });
  return unwrap(remote.rentCastStatus());
}
