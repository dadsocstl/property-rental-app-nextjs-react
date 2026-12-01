'use server';

import { runAction } from '@/lib/server/action';
import { enrichSavedProperty, getNeighborhood, lookupPropertyData } from '@/lib/property-data/enrich.js';
import { decideRenewal, listRenewalAlerts, runLeaseRenewalScan } from '@/lib/property-data/renewals.js';

export async function lookupPropertyDataAction(input) {
  return runAction(() => lookupPropertyData(input ?? {}), { access: 'user', name: 'lookupPropertyData' });
}

export async function getNeighborhoodAction(propertyId, location) {
  return runAction(() => getNeighborhood(propertyId, location ?? {}), { access: 'public', name: 'getNeighborhood' });
}

export async function enrichSavedPropertyAction(propertyId, input) {
  return runAction(() => enrichSavedProperty(propertyId, input ?? {}), { access: 'user', name: 'enrichSavedProperty' });
}

export async function listRenewalAlertsAction() {
  return runAction(() => listRenewalAlerts(), { access: 'user', name: 'listRenewalAlerts' });
}

export async function decideRenewalAction(alertId, values) {
  return runAction(() => decideRenewal(alertId, values ?? {}), { access: 'user', name: 'decideRenewal' });
}

export async function runLeaseRenewalScanAction() {
  return runAction(() => runLeaseRenewalScan(), { access: 'user', name: 'runLeaseRenewalScan' });
}
