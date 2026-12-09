/**
 * At-rest encryption for the one setting that is a credential: `ai_api_key`.
 *
 * `app_settings` is a plain key/value table shared by fuel types, theme and language,
 * so it cannot be encrypted wholesale. This seals exactly one kind of value — a
 * provider key the member pasted into Settings — with AES-256-GCM, which also
 * authenticates it: a tampered row decrypts to "no key" instead of to garbage.
 *
 * The column `is_encrypted` is only ever set to 1 for a value that actually carries
 * the `enc:v1:` prefix. A row written before this existed stays readable (plaintext
 * passes through untouched) and is re-sealed the next time it is read with a working
 * master secret, so a live database converges without a destructive migration.
 *
 * Rotating the master secret makes sealed rows unreadable — `openSecret` answers `''`,
 * which callers treat as "no key configured", exactly like `JWT_SECRET` rotation
 * invalidating sessions. Nothing here may log a plaintext value, a sealed value, or
 * the master secret (Core Rule #5).
 */

import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const PREFIX = 'enc:v1:';
const IV_BYTES = 12;
const TAG_BYTES = 16;
/** Domain separation, so the box key is never the same bytes as the signing key. */
const KDF_INFO = 'carbook-app-settings-v1';

function masterSecret(): string | null {
  const explicit = (process.env.CARBOOK_SETTINGS_SECRET || '').trim();
  if (explicit.length >= 16) return explicit;
  const jwt = (process.env.JWT_SECRET || '').trim();
  if (jwt.length >= 16) return jwt;
  return process.env.NODE_ENV === 'production' ? null : 'carbook_settings_dev_only_secret';
}

let cachedKey: Buffer | null = null;
let cachedFrom = '';

function boxKey(): Buffer | null {
  const secret = masterSecret();
  if (!secret) return null;
  if (!cachedKey || cachedFrom !== secret) {
    cachedKey = scryptSync(secret, KDF_INFO, 32);
    cachedFrom = secret;
  }
  return cachedKey;
}

export function isSealed(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.startsWith(PREFIX);
}

/** True when a stored row holds a usable key that is not encrypted at rest. */
export function needsReseal(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.trim().length > 0 && !isSealed(value);
}

/**
 * Seal for storage. Returns the input unchanged when no master secret is available —
 * storing an unreadable blob would lose the member's key, and a deployment with no
 * secret is already told not to rely on `is_encrypted`.
 */
export function sealSecret(plain: string): string {
  const value = (plain || '').trim();
  if (!value || isSealed(value)) return value;
  const key = boxKey();
  if (!key) return value;
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const body = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}

/** Recover a stored value: sealed rows decrypt, legacy plaintext passes through. */
export function openSecret(stored: string | null | undefined): string {
  const value = (stored || '').trim();
  if (!value) return '';
  if (!isSealed(value)) return value;
  const key = boxKey();
  if (!key) return '';
  try {
    const raw = Buffer.from(value.slice(PREFIX.length), 'base64');
    if (raw.length <= IV_BYTES + TAG_BYTES) return '';
    const decipher = createDecipheriv(ALGORITHM, key, raw.subarray(0, IV_BYTES));
    decipher.setAuthTag(raw.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
    return Buffer.concat([decipher.update(raw.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]).toString('utf8');
  } catch {
    // Auth-tag mismatch or a rotated master: an absent key, never a crash and never a
    // partial decode that could be sent to a provider as if it were valid.
    return '';
  }
}

/** Masked, display-safe form for the settings API: never more than the ends. */
export function maskSecret(plain: string): string | null {
  const value = (plain || '').trim();
  if (!value) return null;
  if (value.length <= 8) return `${value.slice(0, 2)}…`;
  return `${value.slice(0, 4)}...${value.slice(-4)}`;
}
