// Property-data access for components. Demo mode uses labeled sample payloads in the
// in-browser database; live mode calls Server Actions that talk to USPS / RentCast / HUD / Walk Score
// only from the server.
import * as remote from '@/lib/actions/property-data';
import * as core from '@/lib/core/property-data';
import { DEMO_DATA } from '@/lib/dev';
import { unwrap } from '@/lib/remote';

const live = (name) => (...args) => unwrap(remote[name](...args));

export const lookupPropertyData = DEMO_DATA ? core.lookupPropertyData : live('lookupPropertyDataAction');
export const getNeighborhood = DEMO_DATA ? core.getNeighborhood : live('getNeighborhoodAction');
export const enrichSavedProperty = DEMO_DATA ? core.enrichSavedProperty : live('enrichSavedPropertyAction');
export const listRenewalAlerts = DEMO_DATA ? core.listRenewalAlerts : live('listRenewalAlertsAction');
export const decideRenewal = DEMO_DATA ? core.decideRenewal : live('decideRenewalAction');
export const runLeaseRenewalScan = DEMO_DATA ? core.runLeaseRenewalScan : live('runLeaseRenewalScanAction');
