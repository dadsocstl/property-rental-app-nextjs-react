'use server';

import { createHash } from 'node:crypto';
import { headers } from 'next/headers';
import * as core from '@/lib/core/applications';
import { runAction } from '@/lib/server/action';

/** Hash of the signer's IP (salted), kept as e-signature evidence without storing the address itself. */
async function signerIpHash() {
  const h = await headers();
  const ip = (h.get('x-forwarded-for') ?? '').split(',')[0].trim() || h.get('x-real-ip') || 'unknown';
  return createHash('sha256').update(`${process.env.ESIGN_IP_HASH_SALT ?? 'timeless-carat-esign'}:${ip}`).digest('hex');
}

/** Consent + e-signature. The IP hash comes from this server, never from the browser. */
export async function signApplication(applicationId, values) {
  return runAction(async () => core.signApplication(applicationId, values, { ipHash: await signerIpHash() }), { name: 'applications.sign' });
}
