// Data access for components. Demo mode runs lib/core against the in-browser SQLite database; live mode
// calls the same lib/core functions as Server Actions (lib/actions) against Supabase Postgres with RLS.
// A new lib/core function needs a wrapper in lib/actions and an entry here.
import * as remote from '@/lib/actions/admin';
import * as core from '@/lib/core/admin';
import { DEMO_DATA } from '@/lib/dev';
import { unwrap } from '@/lib/remote';

export { todayIso, currentPeriod, toCents, requireText, optionalText, optionalCents, oneOf, UNIT_STATUSES, PAYMENT_METHODS, WORK_ORDER_PRIORITIES, WORK_ORDER_STATUSES, VENDOR_CATEGORIES, APPLICATION_STATUSES, CHARGE_SELECT, withChargeStatus, LISTING_STATUSES } from '@/lib/core/admin';

const live = (name) => (...args) => unwrap(remote[name](...args));
const pick = (name) => (DEMO_DATA ? core[name] : live(name));

export const getOverview = pick('getOverview');
export const getLandlords = pick('getLandlords');
export const getUsers = pick('getUsers');
export const setUserRole = pick('setUserRole');
export const addMember = pick('addMember');
export const getUnits = pick('getUnits');
export const getListingsForUnits = pick('getListingsForUnits');
export const addUnit = pick('addUnit');
export const setUnitStatus = pick('setUnitStatus');
export const updateUnit = pick('updateUnit');
export const deleteUnit = pick('deleteUnit');
export const getPortfolio = pick('getPortfolio');
export const getPropertyDetail = pick('getPropertyDetail');
export const getVacancies = pick('getVacancies');
export const setListingStatus = pick('setListingStatus');
export const setListingFeatured = pick('setListingFeatured');
export const removeProperty = pick('removeProperty');
export const getTenants = pick('getTenants');
export const addTenant = pick('addTenant');
export const updateTenant = pick('updateTenant');
export const deleteTenant = pick('deleteTenant');
export const getLeases = pick('getLeases');
export const createLease = pick('createLease');
export const endLease = pick('endLease');
export const updateLease = pick('updateLease');
export const deleteLease = pick('deleteLease');
export const getCharges = pick('getCharges');
export const getChargePayments = pick('getChargePayments');
export const generateCharges = pick('generateCharges');
export const recordPayment = pick('recordPayment');
export const deletePayment = pick('deletePayment');
export const setChargeWaived = pick('setChargeWaived');
export const getVendors = pick('getVendors');
export const addVendor = pick('addVendor');
export const updateVendor = pick('updateVendor');
export const deleteVendor = pick('deleteVendor');
export const getWorkOrders = pick('getWorkOrders');
export const addWorkOrder = pick('addWorkOrder');
export const updateWorkOrder = pick('updateWorkOrder');
export const deleteWorkOrder = pick('deleteWorkOrder');
export const getWorkOrderEvents = pick('getWorkOrderEvents');
export const addWorkOrderComment = pick('addWorkOrderComment');
export const getApplications = pick('getApplications');
export const addApplication = pick('addApplication');
export const setApplicationStatus = pick('setApplicationStatus');
export const decideApplication = pick('decideApplication');
export const convertApplication = pick('convertApplication');
