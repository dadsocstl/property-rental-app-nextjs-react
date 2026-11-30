import 'server-only';

import { runLeaseRenewalScan } from '@/lib/property-data/renewals.js';

/**
 * In-app lease-renewal job. The Vercel cron route calls this directly.
 * If the ai-workflows branch later adds a lib/workflows runner (workflow_runs / steps),
 * register this module under the same name — do not introduce n8n or a second scheduler.
 */
export const name = 'lease-renewal-alerts';
export const schedule = '0 15 * * *'; // 15:00 UTC = 9:00 AM America/Chicago (standard time)

export async function run(context = {}) {
  return runLeaseRenewalScan(context);
}
