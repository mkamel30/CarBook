import { describe, it, expect, afterEach } from 'vitest';
import { isSealed, maskSecret, needsReseal, openSecret, sealSecret } from '@/services/secretBox';

/**
 * At-rest sealing for the one setting that is a credential.
 *
 * `app_settings` used to store a member's provider key in plaintext while the row
 * claimed `is_encrypted = 1`. These tests pin the two properties that make the flag
 * honest: a sealed row never contains the key, and a sealed row that cannot be
 * authenticated reads back as "no key" rather than as garbage or an exception.
 */
const KEY = 'test-or-key-never-real-0123456789abcdef';

const SAVED = { settings: process.env.CARBOOK_SETTINGS_SECRET, jwt: process.env.JWT_SECRET, env: process.env.NODE_ENV };

afterEach(() => {
  for (const [name, value] of Object.entries({ CARBOOK_SETTINGS_SECRET: SAVED.settings, JWT_SECRET: SAVED.jwt, NODE_ENV: SAVED.env })) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

describe('sealSecret / openSecret', () => {
  it('round-trips a key and never stores the bytes of the key', () => {
    const sealed = sealSecret(KEY);
    expect(isSealed(sealed)).toBe(true);
    expect(sealed).not.toContain(KEY);
    expect(sealed).not.toContain('never-real');
    expect(openSecret(sealed)).toBe(KEY);
  });

  it('sealing twice does not double-wrap a value', () => {
    const once = sealSecret(KEY);
    expect(sealSecret(once)).toBe(once);
  });

  it('reads a legacy plaintext row unchanged, and says it needs resealing', () => {
    expect(openSecret(KEY)).toBe(KEY);
    expect(needsReseal(KEY)).toBe(true);
    expect(needsReseal(sealSecret(KEY))).toBe(false);
    expect(needsReseal('')).toBe(false);
    expect(needsReseal(null)).toBe(false);
    expect(needsReseal(undefined)).toBe(false);
    expect(openSecret(null)).toBe('');
  });

  it('trims the value so a trailing newline cannot break the Authorization header', () => {
    expect(openSecret(sealSecret(`  ${KEY}\n`))).toBe(KEY);
  });

  it('a tampered sealed row is an absent key, never a partially decoded one', () => {
    const sealed = sealSecret(KEY);
    const marker = 'enc:v1:';
    expect(sealed.startsWith(marker)).toBe(true);
    const raw = Buffer.from(sealed.slice(marker.length), 'base64');
    raw[raw.length - 1] ^= 0xff;
    expect(openSecret(marker + raw.toString('base64'))).toBe('');
    // Truncated to nothing but an IV and a tag: still no key, still no throw.
    expect(openSecret(marker + Buffer.alloc(4).toString('base64'))).toBe('');
  });

  it('a rotated master secret reads as no key instead of throwing', () => {
    process.env.CARBOOK_SETTINGS_SECRET = 'first-master-secret-value';
    const sealed = sealSecret(KEY);
    process.env.CARBOOK_SETTINGS_SECRET = 'second-master-secret-value';
    expect(openSecret(sealed)).toBe('');
    // …and the new secret can seal and read its own rows.
    expect(openSecret(sealSecret(KEY))).toBe(KEY);
  });

  it('derives from JWT_SECRET when no dedicated secret is set', () => {
    delete process.env.CARBOOK_SETTINGS_SECRET;
    process.env.JWT_SECRET = 'jwt-secret-used-as-the-fallback-master';
    const sealed = sealSecret(KEY);
    expect(openSecret(sealed)).toBe(KEY);
    process.env.JWT_SECRET = 'a-different-jwt-secret-entirely';
    expect(openSecret(sealed)).toBe('');
  });
});

describe('maskSecret', () => {
  it('shows only the ends, and null for nothing configured', () => {
    expect(maskSecret(KEY)).toBe('test...cdef');
    expect(maskSecret('')).toBeNull();
    expect(maskSecret(null as any)).toBeNull();
    // A short key must not be reconstructable from the mask.
    expect(maskSecret('abc123')).toBe('ab…');
  });
});
