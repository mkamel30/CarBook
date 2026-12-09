import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { NextRequest } from 'next/server';

/**
 * Route-level content negotiation for the doctor.
 *
 * `/api/ai/doctor` has shipped to phones that parse a JSON envelope, so the
 * streaming form may only appear when the client asks for it. These cases pin
 * both halves of that promise: a stream for a client that sends
 * `Accept: text/event-stream`, and a byte-identical envelope for every other
 * client — including the failure paths, which must never hand an APK an SSE body
 * its envelope reader cannot parse.
 */
const dbPath = path.join(os.tmpdir(), `carbook_doctorroute_${Date.now()}_${Math.random().toString(36).slice(2)}.db`);
process.env.CARBOOK_DB_PATH = dbPath;
process.env.JWT_SECRET = 'doctor_route_stream_secret_pad';
process.env.APP_ORIGIN = 'http://localhost:3070';

vi.mock('@/services/aiOrchestrator', () => ({
  consultAiDoctor: vi.fn(async () => ({ advice: 'one-shot advice', source: 'server_ai' })),
  consultAiDoctorStream: vi.fn(async function* () {
    yield { type: 'delta', text: 'streamed ' };
    yield { type: 'delta', text: 'answer' };
    yield { type: 'done', source: 'server_ai', truncated: false };
  }),
}));

import { consultAiDoctor, consultAiDoctorStream } from '@/services/aiOrchestrator';
import { signAccessToken } from '@/services/auth';
import { StorageRepository } from '@/persistence/repository';
import { POST as doctorPost } from '@/app/api/ai/doctor/route';

const USER = { id: 'dr_user', email: 'dr@example.com', name: 'DR User', picture: null };

describe('POST /api/ai/doctor negotiates its response type', () => {
  let repo: StorageRepository;
  let counter = 0;

  beforeEach(async () => {
    vi.mocked(consultAiDoctor).mockClear();
    vi.mocked(consultAiDoctorStream).mockClear();
    repo = new StorageRepository(dbPath);
    await repo.findOrCreateUser({ id: USER.id, email: USER.email, name: USER.name });
  });

  afterEach(async () => {
    try {
      await repo.close();
    } catch { /* ignore */ }
  });

  // The route builds a default StorageRepository, which caches its connection
  // process-globally against the first path it resolves, so the temp file is
  // removed once at the end rather than between cases.
  afterAll(() => {
    for (const ext of ['', '-wal', '-shm']) {
      try {
        fs.rmSync(dbPath + ext, { force: true });
      } catch { /* ignore */ }
    }
  });

  // /api/ai/doctor throttles 10 requests per minute per identity, so each request
  // signs in as its own user with its own vehicle.
  const ask = async (headers: Record<string, string>, body: Record<string, unknown> = {}) => {
    counter += 1;
    const user = { ...USER, id: `${USER.id}_${counter}`, email: `dr_${counter}@example.com` };
    await repo.findOrCreateUser({ id: user.id, email: user.email, name: user.name });
    const vehicle = await repo.createVehicle(
      { name: 'Corolla', make: 'Toyota', model: 'Corolla', year: 2021, initialOdometer: 1, currentOdometer: 2 },
      user.id
    );
    return doctorPost(
      new NextRequest('http://localhost:3070/api/ai/doctor', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${signAccessToken(user as any)}`,
          ...headers,
        },
        body: JSON.stringify({ vehicleId: vehicle.id, query: 'brakes squealing', lang: 'en', ...body }),
      })
    );
  };

  it('streams SSE frames when the client asks for them', async () => {
    const res = await ask({ Accept: 'text/event-stream' });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    // nginx buffers a proxied response unless told otherwise; without this header
    // the deployed VPS delivers the whole answer at once and streaming buys nothing.
    expect(res.headers.get('x-accel-buffering')).toBe('no');
    expect(res.headers.get('cache-control')).toContain('no-transform');

    const frames = (await res.text())
      .split('\n\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => JSON.parse(line.slice(5)));
    expect(frames.map((f) => f.type)).toEqual(['delta', 'delta', 'done']);
    expect(frames.map((f) => f.text).join('')).toBe('streamed answer');
    expect(frames[frames.length - 1]).toMatchObject({ source: 'server_ai', truncated: false });
    expect(vi.mocked(consultAiDoctor)).not.toHaveBeenCalled();
  });

  it('forwards the normalised language into the streaming path', async () => {
    await ask({ Accept: 'text/event-stream' }, { lang: 'fr' });
    // consultAiDoctorStream(vehicle, query, logs, repo, engineCc, lang, deps)
    expect(vi.mocked(consultAiDoctorStream).mock.calls[0][5]).toBe('ar');
  });

  it('keeps the JSON envelope for a client that does not ask for a stream', async () => {
    const res = await ask({ Accept: 'application/json' });
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(await res.json()).toEqual({
      success: true,
      data: { advice: 'one-shot advice' },
      meta: { source: 'server_ai' },
    });
    expect(vi.mocked(consultAiDoctorStream)).not.toHaveBeenCalled();
  });

  it('answers with JSON for a client that sends no Accept header at all', async () => {
    const res = await ask({});
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect((await res.json()).data.advice).toBe('one-shot advice');
  });

  it('never answers an unauthenticated stream request with SSE', async () => {
    const res = await doctorPost(
      new NextRequest('http://localhost:3070/api/ai/doctor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: JSON.stringify({ vehicleId: 'whatever', query: 'x' }),
      })
    );
    expect(res.status).toBe(401);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect((await res.json()).success).toBe(false);
  });
});
