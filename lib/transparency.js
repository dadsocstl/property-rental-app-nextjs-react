// Data access for renter transparency. Demo mode runs lib/core against in-browser SQLite;
// live mode calls the same functions as Server Actions against Supabase Postgres with RLS.
import * as remote from '@/lib/actions/transparency';
import * as core from '@/lib/core/transparency';
import { DEMO_DATA } from '@/lib/dev';
import { unwrap } from '@/lib/remote';

export { FEE_CATEGORIES, SUGGESTED_FEE_NAMES, summarizeFees, compareListings, baseRentCents } from '@/lib/transparency/fees';
export { RULES_VERSION, scanLeaseText, LEASE_SCAN_DISCLAIMER } from '@/lib/transparency/lease-rules';

const live = (name) => (...args) => unwrap(remote[name](...args));
const pick = (name) => (DEMO_DATA ? core[name] : live(name));

export const listDataSources = pick('listDataSources');
export const listManagementEntities = pick('listManagementEntities');
export const getManagementEntity = pick('getManagementEntity');
export const getScorecardForProperty = pick('getScorecardForProperty');
export const listListingFees = pick('listListingFees');
export const getFeeBreakdown = pick('getFeeBreakdown');
export const compareSavedListingFees = pick('compareSavedListingFees');
export const listPendingMatches = pick('listPendingMatches');
export const upsertManagementEntity = pick('upsertManagementEntity');
export const reviewEntityLink = pick('reviewEntityLink');
export const linkEntityToProperty = pick('linkEntityToProperty');
export const refreshEntityMetrics = pick('refreshEntityMetrics');
export const fileScorecardDispute = pick('fileScorecardDispute');
export const respondToScorecardDispute = pick('respondToScorecardDispute');
export const listManagedListingFees = pick('listManagedListingFees');
export const upsertListingFee = pick('upsertListingFee');
export const deleteListingFee = pick('deleteListingFee');
export const listDepositLedger = pick('listDepositLedger');
export const addDepositEvent = pick('addDepositEvent');
export const listLeaseScans = pick('listLeaseScans');
export const getLeaseScan = pick('getLeaseScan');
export const deleteLeaseScan = pick('deleteLeaseScan');
export const listEntitiesAndPropertiesForMatching = pick('listEntitiesAndPropertiesForMatching');

export const LEASE_SCAN_ACCEPT = 'application/pdf,.pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.docx';
export const LEASE_SCANS_BUCKET = 'lease-scans';
export const MAX_LEASE_SCAN_BYTES = 25 * 1024 * 1024;
