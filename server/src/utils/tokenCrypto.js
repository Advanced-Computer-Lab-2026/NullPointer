import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { env } from '../config/env.js';

// REQ-116: OAuth tokens are stored encrypted (AES-256-GCM), never in plain text.
// The key is derived from JWT_SECRET, so no extra setting is needed. Changing JWT_SECRET makes old tokens unreadable;
// the student then connects the calendar again.
const VERSION = 'v1';

const key = () => createHash('sha256').update(`uss-calendar-tokens:${env.jwtSecret}`).digest();

/** Encrypts a string. Returns null for an empty value. */
export function encryptToken(plain) {
  if (plain === undefined || plain === null || plain === '') return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString('base64url'), tag.toString('base64url'), data.toString('base64url')].join(':');
}

/** Decrypts a value made by encryptToken. Returns null when it is empty or cannot be read (wrong key, tampered). */
export function decryptToken(stored) {
  if (!stored) return null;
  const [version, iv, tag, data] = String(stored).split(':');
  if (version !== VERSION || !iv || !tag || !data) return null;
  try {
    const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}
