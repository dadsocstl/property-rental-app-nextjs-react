// Data access for applications: demo mode runs lib/core in the browser; live mode calls the Server Actions.
import * as generated from '@/lib/actions/applications';
import * as custom from '@/lib/actions/custom-applications';
import * as core from '@/lib/core/applications';
import { DEMO_DATA } from '@/lib/dev';
import { unwrap } from '@/lib/remote';

const remote = { ...generated, ...custom };
const live = (name) => (...args) => unwrap(remote[name](...args));
const pick = (name) => (DEMO_DATA ? core[name] : live(name));

export const getMyApplicationsAll = pick('getMyApplicationsAll');
export const getMyApplication = pick('getMyApplication');
export const startApplication = pick('startApplication');
export const saveApplicationStep = pick('saveApplicationStep');
export const submitApplicationDraft = pick('submitApplicationDraft');
export const discardDraft = pick('discardDraft');
export const setProfileSharing = pick('setProfileSharing');
export const addApplicationDocument = pick('addApplicationDocument');
export const removeApplicationDocument = pick('removeApplicationDocument');
export const getMyBankAccounts = pick('getMyBankAccounts');
export const getApplicantDetail = pick('getApplicantDetail');
export const decideApplicationWithReason = pick('decideApplicationWithReason');
export const markAdverseActionSent = pick('markAdverseActionSent');
export const signApplication = pick('signApplication');

export { APPLICATION_STEPS, DECISION_REASONS, DOCUMENT_KINDS, EMPLOYMENT_STATUSES, REFERENCE_RELATIONSHIPS, STATUS_LABELS } from '@/lib/core/applications';

/** Demo mode only: live, the server writes verification results itself. */
export const saveDemoVerification = DEMO_DATA
  ? core.saveDemoVerification
  : async () => {
      throw new Error('Verification results are recorded by the server');
    };
