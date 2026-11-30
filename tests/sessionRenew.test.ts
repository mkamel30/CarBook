import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { NextRequest } from 'next/server';

// Durable login (task #52): a live web session can be ROTATED into a fresh 7-day
// one instead of dying on an absolute exp, and the spent credential is scheduled
// dead after a short in-flight grace. DB in the OS temp dir; env must be set
// before the first getDatabase() call, not merely before the imports.
const dbPath = path.join(os.tmpdir(), `carbook_renew_${Date.now()}_${Math.random().toString(36).slice(2)}.db`);
process.env.CARBOOK_DB_PATH = dbPath;
process.env.JWT_SECRET = 'session_renew_test_secret_key';
process.env.APP_ORIGIN = 'https://carbook.example.test';
process.env.GOOGLE_CLIENT_ID = 'test-client-id';
process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret';

import { getDatabase } from '@/persistence/db';
import {
  RENEW_GRACE_SECONDS,
  WEB_SESSION_TTL_DAYS,
  clearRevocationCache,
  isSecureChannel,
  loadRevocations,
  readBearerToken,
  renewSessionToken,
  revokeSessionByToken,
  signSessionToken,
  verifySessionToken,
} from '@/services/auth';
import { sessionRenewLimiter } from '@/services/rateLimit';
import { OPTIONS as renewOptions, POST as renewPost } from '@/app/api/auth/renew/route';

const USER = { id: 'renew_user_1', email: 'r@example.com', name: 'Renew User', picture: 'avatar.png' };
const DAY_SECONDS = 86_400;
const FIXED_NOW = Date.parse('2026-11-30T12:00:00.000Z');

function makeReq(urlPath: string, init: any = {}, base = 'http://localhost:3070'): NextRequest {
  return new NextRequest(`${base}${urlPath}`, init);
}

function bearerReq(token: string, extraHeaders: Record<string, string> = {}): NextRequest {
  return makeReq('/api/auth/renew', { method: 'POST', headers: { Authorization: `Bearer ${token}`, ...extraHeaders } });
}

function cookieReq(token: string, extraHeaders: Record<string, string> = {}): NextRequest {
  return makeReq('/api/auth/renew', { method: 'POST', headers: { Cookie: `carbook_session=${token}`, ...extraHeaders } });
}

function decodePayload(token: string): any {
  const b64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
  return JSON.parse(Buffer.from(b64, 'base64').toString());
}

/** Move the wall clock (Date only) so the grace window can be crossed without waiting. */
function advanceSeconds(seconds: number): void {
  vi.setSystemTime(new Date(Date.now() + seconds * 1000));
}

async function revocationRow(jti: string): Promise<{ jti: string; exp: number; deny_from: number } | undefined> {
  const { client } = await getDatabase();
  const res = await client.execute({
    sql: 'SELECT jti, exp, COALESCE(deny_from, 0) AS deny_from FROM revocations WHERE jti = ?',
    args: [jti],
  });
  const row = (res.rows as any[])[0];
  return row ? { jti: String(row.jti), exp: Number(row.exp), deny_from: Number(row.deny_from) } : undefined;
}

async function revocationCount(): Promise<number> {
  const { client } = await getDatabase();
  const res = await client.execute({ sql: 'SELECT COUNT(*) AS c FROM revocations', args: [] });
  return Number((res.rows as any[])[0].c);
}

beforeAll(async () => {
  await getDatabase(); // force table creation (incl. revocations.deny_from)
});

beforeEach(() => {
  clearRevocationCache();
  sessionRenewLimiter.reset();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(() => {
  clearRevocationCache();
  sessionRenewLimiter.reset();
  vi.useRealTimers();
  for (const ext of ['', '-wal', '-shm']) {
    try { fs.rmSync(dbPath + ext, { force: true }); } catch { /* ignore */ }
  }
});

describe('renewSessionToken rotates a live credential', () => {
  it('mints a fresh 7-day jti token and reports its expiry in epoch ms', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: FIXED_NOW });
    const before = (await revocationCount());
    const token = signSessionToken(USER);
    const renewed = await renewSessionToken(token);
    expect(renewed).not.toBeNull();

    const payload = decodePayload(renewed!.token);
    expect(payload.jti).toMatch(/^[0-9a-f]{16,}$/);
    expect(payload.jti).not.toBe(decodePayload(token).jti);
    expect(payload.exp).toBe(FIXED_NOW / 1000 + WEB_SESSION_TTL_DAYS * DAY_SECONDS);
    expect(renewed!.expiresAt).toBe(payload.exp * 1000);
    expect(renewed!.user).toEqual({ id: USER.id, email: USER.email, name: USER.name, picture: USER.picture });
    expect(renewed!.user.guest).toBeUndefined();
    expect(verifySessionToken(renewed!.token)?.id).toBe(USER.id);
    // One spent credential = exactly one new deny-list row.
    expect(await revocationCount()).toBe(before + 1);
  });

  it('keeps the old credential usable inside the grace window, then refuses it', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: FIXED_NOW });
    const token = signSessionToken(USER);
    const oldJti = decodePayload(token).jti;
    const oldExp = decodePayload(token).exp;
    const renewed = await renewSessionToken(token);
    expect(renewed).not.toBeNull();

    // In-flight requests still carry the replaced token: it must not 401 them,
    // because one late 401 is what used to wipe the stored bearer on the phone.
    expect(verifySessionToken(token)?.id).toBe(USER.id);

    const row = await revocationRow(oldJti);
    expect(row).toBeTruthy();
    expect(row!.deny_from).toBe(FIXED_NOW / 1000 + RENEW_GRACE_SECONDS);
    expect(row!.exp).toBe(oldExp);

    advanceSeconds(RENEW_GRACE_SECONDS + 1);
    expect(verifySessionToken(token)).toBeNull();
    expect(verifySessionToken(renewed!.token)?.id).toBe(USER.id);
  });

  it('the grace schedule survives a restart: rehydrated from the DB, not re-zeroed', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: FIXED_NOW });
    const token = signSessionToken(USER);
    const renewed = await renewSessionToken(token);
    expect(renewed).not.toBeNull();

    // Simulate a process restart: cache gone, then instrument-time hydration.
    clearRevocationCache();
    expect(verifySessionToken(token)?.id).toBe(USER.id);
    expect(await loadRevocations()).toBeGreaterThan(0);

    expect(verifySessionToken(token)?.id).toBe(USER.id); // still inside the grace
    advanceSeconds(RENEW_GRACE_SECONDS + 1);
    expect(verifySessionToken(token)).toBeNull();        // and the schedule held
    expect(verifySessionToken(renewed!.token)).not.toBeNull();
  });

  it('refuses anything that is not a live, non-guest, revocable session', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: FIXED_NOW });
    const before = await revocationCount();

    // Expired: signing in again is the fix, not renewal.
    expect(await renewSessionToken(signSessionToken(USER, -1))).toBeNull();
    // Guest/device identity: never entitled to a durable web session.
    expect(await renewSessionToken(signSessionToken({ ...USER, guest: true }))).toBeNull();
    // Legacy pre-T6 mint with no jti: rotation could not revoke it afterwards.
    const b64u = (o: any) => Buffer.from(JSON.stringify(o)).toString('base64')
      .replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
    const header = b64u({ alg: 'HS256', typ: 'JWT' });
    const payload = b64u({ ...USER, exp: FIXED_NOW / 1000 + 30 * DAY_SECONDS });
    const cryptoMod = await import('crypto');
    const sig = cryptoMod.createHmac('sha256', process.env.JWT_SECRET!)
      .update(`${header}.${payload}`).digest('base64')
      .replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
    const legacy = `${header}.${payload}.${sig}`;
    expect(verifySessionToken(legacy)?.id).toBe(USER.id); // still usable, just not rotatable
    expect(await renewSessionToken(legacy)).toBeNull();
    // Garbage and forged signatures.
    expect(await renewSessionToken('not.a.jwt')).toBeNull();
    expect(await renewSessionToken(signSessionToken(USER).slice(0, -5) + 'XXXXX')).toBeNull();

    // A refusal never writes a deny-list row.
    expect(await revocationCount()).toBe(before);
  });

  it('a logged-out session cannot be renewed back to life', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: FIXED_NOW });
    const token = signSessionToken(USER);
    expect(await revokeSessionByToken(token)).toBe(true);
    expect(verifySessionToken(token)).toBeNull();
    expect(await renewSessionToken(token)).toBeNull();
  });
});

describe('POST /api/auth/renew', () => {
  it('answers 401 when the request carries no credential at all', async () => {
    const res = await renewPost(makeReq('/api/auth/renew', { method: 'POST' }));
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe('no_credential');
  });

  it('rotates an app bearer without touching any cookie', async () => {
    const spent = signSessionToken(USER);
    const res = await renewPost(bearerReq(spent));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('no-store');
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(typeof body.token).toBe('string');
    expect(body.expiresAt).toBeGreaterThan(Date.now());
    expect(body.user).toEqual({ id: USER.id, email: USER.email, name: USER.name, picture: USER.picture });
    expect(verifySessionToken(body.token)?.id).toBe(USER.id);
    // The response never echoes the credential it was handed (jti included), so a
    // logged proxy body cannot replay the spent session.
    expect(JSON.stringify(body)).not.toContain(decodePayload(spent).jti);
    // No cookie for a bearer caller (the WebView jar belongs to another origin).
    expect(res.headers.get('set-cookie')).toBeNull();
  });

  it('re-issues the browser cookie for a cookie caller, with the new session inside it', async () => {
    const res = await renewPost(cookieReq(signSessionToken(USER)));
    expect(res.status).toBe(200);
    const body = await res.json();
    const raw = res.headers.get('set-cookie')!;
    expect(raw).toContain(`carbook_session=${body.token}`);
    expect(/HttpOnly/i.test(raw)).toBe(true);
    expect(/SameSite=Lax/i.test(raw)).toBe(true);
    expect(/Max-Age=604800/i.test(raw)).toBe(true); // 7 days
  });

  it('prefers the bearer over a cookie and refuses to repoint the browser session', async () => {
    const cookieToken = signSessionToken({ ...USER, id: 'cookie_user', email: 'c@example.com' });
    const bearerToken = signSessionToken({ ...USER, id: 'bearer_user', email: 'b@example.com' });
    const res = await renewPost(makeReq('/api/auth/renew', {
      method: 'POST',
      headers: { Authorization: `Bearer ${bearerToken}`, Cookie: `carbook_session=${cookieToken}` },
    }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.user.id).toBe('bearer_user');
    // The renewed credential belongs to the bearer identity only, so no cookie is
    // rewritten — otherwise one request would switch the browser's signed-in user.
    expect(res.headers.get('set-cookie')).toBeNull();
  });

  it('refuses to hand out a durable token over cleartext on a real host', async () => {
    const publicCleartext = makeReq('/api/auth/renew', {
      method: 'POST',
      headers: { Authorization: `Bearer ${signSessionToken(USER)}`, 'x-forwarded-for': '203.0.113.9' },
    }, 'http://carbook.example.test');
    const denied = await renewPost(publicCleartext);
    expect(denied.status).toBe(403);
    expect((await denied.json()).error).toBe('insecure_transport');

    // Same host behind a TLS terminator: the forwarded scheme is what counts.
    const proxied = makeReq('/api/auth/renew', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${signSessionToken(USER)}`,
        'x-forwarded-proto': 'https',
        'x-forwarded-for': '203.0.113.9',
      },
    }, 'http://carbook.example.test');
    const ok = await renewPost(proxied);
    expect(ok.status).toBe(200);
  });

  it('answers one opaque 401 shape for expired, guest, legacy and forged credentials', async () => {
    const cases = [
      signSessionToken(USER, -1),
      signSessionToken({ ...USER, guest: true }),
      'a.b.c',
      signSessionToken(USER).slice(0, -6) + 'ZZZZZ',
    ];
    for (const token of cases) {
      const res = await renewPost(bearerReq(token));
      expect(res.status).toBe(401);
      const body = await res.json();
      expect(body.error).toBe('not_renewable');
      expect(body.success).toBe(false);
      expect(JSON.stringify(body)).not.toContain('token');
    }
  });

  it('throttles renewal spam per IP and leaves other clients alone', async () => {
    const headers = { 'x-forwarded-for': '203.0.113.77' };
    for (let i = 0; i < 6; i++) {
      const res = await renewPost(bearerReq(signSessionToken(USER), headers));
      expect(res.status).toBe(200);
    }
    const blocked = await renewPost(bearerReq(signSessionToken(USER), headers));
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('Retry-After'))).toBeGreaterThanOrEqual(1);
    expect((await blocked.json()).error).toBe('rate_limited');

    const other = await renewPost(bearerReq(signSessionToken(USER), { 'x-forwarded-for': '198.51.100.8' }));
    expect(other.status).toBe(200);
  });

  it('is a POST-only endpoint with the mobile CORS preflight wired', async () => {
    const routeModule = await import('@/app/api/auth/renew/route');
    expect(Object.keys(routeModule).sort()).toEqual(['OPTIONS', 'POST']);
    const preflight = makeReq('/api/auth/renew', {
      method: 'OPTIONS',
      headers: { Origin: 'https://localhost', 'Access-Control-Request-Method': 'POST' },
    });
    const res = await renewOptions(preflight);
    expect([200, 204]).toContain(res.status);
  });
});

describe('shared auth transport helpers', () => {
  it('reads a bearer header case-insensitively and rejects an empty one', () => {
    expect(readBearerToken(makeReq('/x', { headers: { Authorization: 'Bearer abc.def.ghi' } }))).toBe('abc.def.ghi');
    expect(readBearerToken(makeReq('/x', { headers: { authorization: 'bearer ABC' } }))).toBe('ABC');
    expect(readBearerToken(makeReq('/x', { headers: { Authorization: 'Bearer   ' } }))).toBeNull();
    expect(readBearerToken(makeReq('/x', { headers: { Authorization: 'Basic abc' } }))).toBeNull();
    expect(readBearerToken(makeReq('/x'))).toBeNull();
  });

  it('isSecureChannel accepts https, the forwarded https scheme and loopback only', () => {
    expect(isSecureChannel(makeReq('/x', {}, 'https://carbook.example.test'))).toBe(true);
    expect(isSecureChannel(makeReq('/x', { headers: { 'x-forwarded-proto': 'https' } }, 'http://carbook.example.test'))).toBe(true);
    expect(isSecureChannel(makeReq('/x', {}, 'http://carbook.example.test'))).toBe(false);
    expect(isSecureChannel(makeReq('/x', {}, 'http://localhost:3070'))).toBe(true);
    expect(isSecureChannel(makeReq('/x', {}, 'http://127.0.0.1:3070'))).toBe(true);
    // A forwarded list takes its first hop, and a proxy that reports cleartext wins:
    // the client-visible scheme is the only one that matters.
    expect(isSecureChannel(makeReq('/x', { headers: { 'x-forwarded-proto': 'https, http' } }, 'http://carbook.example.test'))).toBe(true);
    expect(isSecureChannel(makeReq('/x', { headers: { 'x-forwarded-proto': 'http' } }, 'https://carbook.example.test'))).toBe(false);
  });
});
