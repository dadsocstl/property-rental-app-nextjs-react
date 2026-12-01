// Data access for renter-profile: demo mode runs lib/core in the browser; live mode calls the Server Actions.
import * as generated from '@/lib/actions/renter-profile';
import * as core from '@/lib/core/renter-profile';
import { DEMO_DATA } from '@/lib/dev';
import { unwrap } from '@/lib/remote';

const remote = { ...generated };
const live = (name) => (...args) => unwrap(remote[name](...args));
const pick = (name) => (DEMO_DATA ? core[name] : live(name));

export const getMyProfileSettings = pick('getMyProfileSettings');
export const saveMyProfileSettings = pick('saveMyProfileSettings');
export const getMyLandlordView = pick('getMyLandlordView');
export const getApplicantProfile = pick('getApplicantProfile');
export const getTenantProfile = pick('getTenantProfile');

export { PROFILE_VISIBILITY } from '@/lib/core/renter-profile';
