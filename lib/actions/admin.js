'use server';

// Generated wrappers: each Server Action verifies the Supabase session and runs the lib/core function as
// that user (Row Level Security applies). Hand-written ones live in lib/actions/custom-*.js.
import * as core from '@/lib/core/admin';
import { runAction } from '@/lib/server/action';

export async function getOverview(...args) {
  return runAction(() => core.getOverview(...args));
}

export async function getLandlords(...args) {
  return runAction(() => core.getLandlords(...args));
}

export async function getUsers(...args) {
  return runAction(() => core.getUsers(...args));
}

export async function setUserRole(...args) {
  return runAction(() => core.setUserRole(...args));
}

export async function getUnits(...args) {
  return runAction(() => core.getUnits(...args));
}

export async function getListingsForUnits(...args) {
  return runAction(() => core.getListingsForUnits(...args));
}

export async function addUnit(...args) {
  return runAction(() => core.addUnit(...args));
}

export async function setUnitStatus(...args) {
  return runAction(() => core.setUnitStatus(...args));
}

export async function updateUnit(...args) {
  return runAction(() => core.updateUnit(...args));
}

export async function getPortfolio(...args) {
  return runAction(() => core.getPortfolio(...args));
}

export async function getPropertyDetail(...args) {
  return runAction(() => core.getPropertyDetail(...args));
}

export async function getVacancies(...args) {
  return runAction(() => core.getVacancies(...args));
}

export async function setListingStatus(...args) {
  return runAction(() => core.setListingStatus(...args));
}

export async function setListingFeatured(...args) {
  return runAction(() => core.setListingFeatured(...args));
}

export async function removeProperty(...args) {
  return runAction(() => core.removeProperty(...args));
}

export async function getTenants(...args) {
  return runAction(() => core.getTenants(...args));
}

export async function addTenant(...args) {
  return runAction(() => core.addTenant(...args));
}

export async function updateTenant(...args) {
  return runAction(() => core.updateTenant(...args));
}

export async function getLeases(...args) {
  return runAction(() => core.getLeases(...args));
}

export async function createLease(...args) {
  return runAction(() => core.createLease(...args));
}

export async function endLease(...args) {
  return runAction(() => core.endLease(...args));
}

export async function getCharges(...args) {
  return runAction(() => core.getCharges(...args));
}

export async function getChargePayments(...args) {
  return runAction(() => core.getChargePayments(...args));
}

export async function generateCharges(...args) {
  return runAction(() => core.generateCharges(...args));
}

export async function recordPayment(...args) {
  return runAction(() => core.recordPayment(...args));
}

export async function deletePayment(...args) {
  return runAction(() => core.deletePayment(...args));
}

export async function setChargeWaived(...args) {
  return runAction(() => core.setChargeWaived(...args));
}

export async function getVendors(...args) {
  return runAction(() => core.getVendors(...args));
}

export async function addVendor(...args) {
  return runAction(() => core.addVendor(...args));
}

export async function getWorkOrders(...args) {
  return runAction(() => core.getWorkOrders(...args));
}

export async function addWorkOrder(...args) {
  return runAction(() => core.addWorkOrder(...args));
}

export async function updateWorkOrder(...args) {
  return runAction(() => core.updateWorkOrder(...args));
}

export async function getWorkOrderEvents(...args) {
  return runAction(() => core.getWorkOrderEvents(...args));
}

export async function addWorkOrderComment(...args) {
  return runAction(() => core.addWorkOrderComment(...args));
}

export async function getApplications(...args) {
  return runAction(() => core.getApplications(...args));
}

export async function addApplication(...args) {
  return runAction(() => core.addApplication(...args));
}

export async function setApplicationStatus(...args) {
  return runAction(() => core.setApplicationStatus(...args));
}

export async function decideApplication(...args) {
  return runAction(() => core.decideApplication(...args));
}

export async function convertApplication(...args) {
  return runAction(() => core.convertApplication(...args));
}
