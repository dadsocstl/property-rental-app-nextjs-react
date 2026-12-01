import 'server-only';
// Registers every workflow with the engine (import for side effects) and re-exports the entry points.
import '@/lib/workflows/maintenance-triage';
import '@/lib/workflows/rent-collection';
import '@/lib/workflows/applicant-prescreen';
import '@/lib/workflows/lease-qa';
import '@/lib/workflows/conversations';

export { drain, enqueue, runNow, start, workflowNames } from '@/lib/workflows/engine';
export { scheduleDailyRent } from '@/lib/workflows/rent-collection';
export { releaseHeldMessages, channelsConfigured } from '@/lib/workflows/notify';
