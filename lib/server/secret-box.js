import 'server-only';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

// AES-256-GCM for secrets the server must keep (Plaid access tokens). PLAID_TOKEN_ENCRYPTION_KEY is 32 random
// bytes, base64 encoded:  openssl rand -base64 32

function key() {
  const raw = process.env.PLAID_TOKEN_ENCRYPTION_KEY;
  if (!raw) return null;
  const bytes = Buffer.from(raw, 'base64');
  if (bytes.length !== 32) throw new Error('PLAID_TOKEN_ENCRYPTION_KEY must be 32 bytes, base64 encoded');
  return bytes;
}

export const canEncrypt = () => Boolean(process.env.PLAID_TOKEN_ENCRYPTION_KEY);

export function seal(plaintext) {
  const k = key();
  if (!k) throw new Error('PLAID_TOKEN_ENCRYPTION_KEY is not set');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', k, iv);
  const body = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), body.toString('base64')].join('.');
}

export function open(sealed) {
  const [version, iv, tag, body] = String(sealed).split('.');
  if (version !== 'v1') throw new Error('Unknown sealed value');
  const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(body, 'base64')), decipher.final()]).toString('utf8');
}
