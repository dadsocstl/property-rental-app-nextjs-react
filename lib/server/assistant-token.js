import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';

// Short-lived, HMAC-signed "tool tokens" that bind an ElevenLabs conversation to the signed-in user.
// /api/elevenlabs/session mints one after verifying the Supabase session and passes it to the agent as the
// dynamic variable {{tool_token}}; the agent's server tools send it back as `Authorization: Bearer ...`
// (configured as a header, so the language model never reads or writes it). The tool routes verify it and
// run their queries as that user, so Row Level Security and the ABAC rules decide what the assistant sees.

const VERSION = 'tct1';
export const TOOL_TOKEN_TTL_SECONDS = 60 * 60;

const b64url = (buffer) => Buffer.from(buffer).toString('base64url');

function key() {
  const secret = process.env.ASSISTANT_TOOL_SECRET;
  if (!secret || secret.length < 32) return null;
  return Buffer.from(secret);
}

export const canMintToolTokens = () => Boolean(key());

export function mintToolToken({ sub, email, org }) {
  const k = key();
  if (!k) throw new Error('ASSISTANT_TOOL_SECRET is not configured');
  const payload = b64url(JSON.stringify({ sub, email: email ?? null, org: org ?? null, exp: Math.floor(Date.now() / 1000) + TOOL_TOKEN_TTL_SECONDS }));
  const signature = b64url(createHmac('sha256', k).update(`${VERSION}.${payload}`).digest());
  return `${VERSION}.${payload}.${signature}`;
}

/**
 * Returns { sub, email, org } for a valid, unexpired token, else null. `graceSeconds` lets the post-call webhook
 * (which arrives after the conversation) identify the user from an recently expired token; never use it for tools.
 */
export function verifyToolToken(token, { graceSeconds = 0 } = {}) {
  const k = key();
  if (!k || typeof token !== 'string') return null;
  const [version, payload, signature] = token.split('.');
  if (version !== VERSION || !payload || !signature) return null;
  const expected = createHmac('sha256', k).update(`${VERSION}.${payload}`).digest();
  const given = Buffer.from(signature, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!claims?.sub || typeof claims.exp !== 'number' || claims.exp + graceSeconds < Date.now() / 1000) return null;
    return claims;
  } catch {
    return null;
  }
}
