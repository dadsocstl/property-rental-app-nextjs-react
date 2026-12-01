// Webhook signature checks (pure; unit-tested). Re-exported by lib/workflows/http.js.
import { createHmac, timingSafeEqual } from 'node:crypto';

/** Constant-time check of a hex HMAC-SHA256 signature over `raw`. */
export function verifyHexHmac(secret, raw, signature) {
  if (!secret || secret.length < 32 || !signature || !/^[0-9a-f]+$/i.test(signature)) return false;
  const expected = createHmac('sha256', secret).update(raw).digest();
  const given = Buffer.from(signature, 'hex');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * ElevenLabs webhook signature: header "ElevenLabs-Signature: t=<unix>,v0=<hex HMAC-SHA256 of `${t}.${raw}`>".
 * Rejects timestamps older than `toleranceSeconds` (replay protection).
 */
export function verifyElevenLabsSignature(secret, raw, header, { toleranceSeconds = 30 * 60, now = Date.now() } = {}) {
  if (!secret || !header) return false;
  const parts = Object.fromEntries(String(header).split(',').map((p) => p.trim().split('=')));
  const t = Number(parts.t);
  if (!Number.isFinite(t) || Math.abs(now / 1000 - t) > toleranceSeconds || !parts.v0) return false;
  const expected = createHmac('sha256', secret).update(`${parts.t}.${raw}`).digest();
  const given = Buffer.from(parts.v0, 'hex');
  return given.length === expected.length && timingSafeEqual(given, expected);
}
