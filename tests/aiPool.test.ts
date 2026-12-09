import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { NextRequest } from 'next/server';

/**
 * Provider-pool contract.
 *
 * Measured on the production server on 2026-12-09: the doctor had one credential and
 * one dead model list, so a free-tier 429 meant ~60 s of waiting and then a rule-engine
 * answer. These tests pin the replacement — an ordered pool of (credential, model)
 * pairs that the doctor dials through, with the boundaries that keep it honest:
 * a member's own key is never mixed with server credentials, labels never contain a
 * key, and the attempt count stays bounded.
 */
const AI_ENV = [
  'SERVER_GEMINI_API_KEY', 'GEMINI_API_KEY', 'CARBOOK_GEMINI_API_KEY', 'SERVER_GEMINI_MODELS',
  'SERVER_NVIDIA_API_KEY', 'NVIDIA_API_KEY', 'CARBOOK_NVIDIA_API_KEY', 'SERVER_NVIDIA_MODELS',
  'SERVER_ZAI_API_KEY', 'ZAI_API_KEY', 'CARBOOK_ZAI_API_KEY', 'SERVER_ZAI_MODELS',
  'SERVER_OPENROUTER_API_KEY', 'OPENROUTER_API_KEY', 'CARBOOK_OPENROUTER_POOL_KEY', 'SERVER_OPENROUTER_MODELS',
  'AI_POOL_MAX_TARGETS',
];

const dbPath = path.join(os.tmpdir(), `carbook_aipool_${Date.now()}_${Math.random().toString(36).slice(2)}.db`);
process.env.CARBOOK_DB_PATH = dbPath;
process.env.JWT_SECRET = 'ai_pool_test_secret_pad';

import { buildServerPool, AI_PROVIDER_SPECS, OPENAI_COMPATIBLE_ENDPOINTS } from '@/services/aiPool';
import { resolveAiTargets, configForTarget, askAiCarDoctor, DOCTOR_MODELS, DOCTOR_ATTEMPTS, modelsForProvider, OPENROUTER_MODELS, VISION_MODELS, GEMINI_FALLBACK_MODELS, GEMINI_VISION_MODELS, extractReceiptFromImage, NonRetryableAiError } from '@/services/ai';
import { resolveAiConfig, consultAiDoctor, consultAiDoctorStream } from '@/services/aiOrchestrator';
import { isSealed, needsReseal, openSecret, sealSecret } from '@/services/secretBox';
import { signAccessToken } from '@/services/auth';
import { GET as getSettings } from '@/app/api/settings/route';
import { StorageRepository } from '@/persistence/repository';

const VEHICLE = { make: 'Toyota', model: 'Corolla', year: 2021, engineCc: '1600', currentOdometer: 120000 };
const GEMINI_KEY = 'AIzaPoolTestKeyNotReal0000000000000000';
const NVIDIA_KEY = 'nvapiPoolTestKeyNotReal00000000000000000000';
const OR_KEY = 'sk-or-v1-pooltestnotreal000000000000000000000000';

async function drain<T>(gen: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const item of gen) out.push(item);
  return out;
}

/** Minimal SSE body for an OpenAI-compatible or Gemini stream. */
function sse(frames: string[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream({ start(c) { for (const f of frames) c.enqueue(enc.encode(f)); c.close(); } });
}

/** The settings rows persist in one file, so every case starts from no key at all. */
async function freshRepo() {
  const r = new StorageRepository(dbPath);
  await r.setSetting('ai_api_key', '');
  await r.setSetting('ai_provider', '');
  return r;
}

describe('buildServerPool', () => {
  let saved: Record<string, string | undefined>;

  beforeEach(() => {
    saved = {};
    for (const name of AI_ENV) {
      saved[name] = process.env[name];
      delete process.env[name];
    }
  });

  afterEach(() => {
    for (const name of AI_ENV) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
  });

  it('is empty when no credential is configured', () => {
    expect(buildServerPool()).toEqual([]);
  });

  it('orders providers by measured latency, gemini first', () => {
    expect(AI_PROVIDER_SPECS.map((s) => s.id)).toEqual(['gemini', 'nvidia', 'openrouter', 'zai']);
  });

  it('expands a credential across its models and keeps the configured order', () => {
    process.env.SERVER_GEMINI_API_KEY = GEMINI_KEY;
    process.env.SERVER_NVIDIA_API_KEY = NVIDIA_KEY;
    const labels = buildServerPool().map((t) => t.label);
    expect(labels).toEqual([
      'gemini:gemini-flash-lite-latest',
      'gemini:gemini-2.5-flash',
      'nvidia:nvidia/nemotron-3.5-bolt-e4b',
    ]);
  });

  it('never puts a key in a label or in the target list shape it exposes', () => {
    process.env.SERVER_GEMINI_API_KEY = GEMINI_KEY;
    process.env.SERVER_NVIDIA_API_KEY = NVIDIA_KEY;
    const pool = buildServerPool();
    for (const target of pool) {
      expect(target.label).not.toContain(GEMINI_KEY);
      expect(target.label).not.toContain(NVIDIA_KEY);
      expect(target.label.split(':').length).toBeGreaterThan(1);
    }
  });

  it('only non-default hosts carry a customEndpoint, and it is https', () => {
    process.env.SERVER_OPENROUTER_API_KEY = OR_KEY;
    process.env.SERVER_NVIDIA_API_KEY = NVIDIA_KEY;
    const pool = buildServerPool();
    const or = pool.find((t) => t.label.startsWith('openrouter:'))!;
    const nv = pool.find((t) => t.label.startsWith('nvidia:'))!;
    expect(or.customEndpoint).toBe(OPENAI_COMPATIBLE_ENDPOINTS.openrouter);
    expect(nv.customEndpoint).toBe(OPENAI_COMPATIBLE_ENDPOINTS.nvidia);
    for (const t of [or, nv]) expect(new URL(t.customEndpoint!).protocol).toBe('https:');
  });

  it('honours SERVER_*_MODELS and drops blank entries', () => {
    process.env.SERVER_GEMINI_API_KEY = GEMINI_KEY;
    process.env.SERVER_GEMINI_MODELS = 'gemini-2.5-flash, ,custom/thing';
    expect(buildServerPool().map((t) => t.model)).toEqual(['gemini-2.5-flash', 'custom/thing']);
  });

  it('caps the pool so the worst-case wait stays bounded', () => {
    process.env.SERVER_GEMINI_API_KEY = GEMINI_KEY;
    process.env.SERVER_NVIDIA_API_KEY = NVIDIA_KEY;
    process.env.SERVER_OPENROUTER_API_KEY = OR_KEY;
    process.env.AI_POOL_MAX_TARGETS = '2';
    expect(buildServerPool()).toHaveLength(2);
  });

  it('reads the CARBOOK_* aliases too, so the deployed env file needs no renaming', () => {
    process.env.CARBOOK_GEMINI_API_KEY = GEMINI_KEY;
    process.env.CARBOOK_NVIDIA_API_KEY = NVIDIA_KEY;
    expect(buildServerPool().map((t) => t.label.split(':')[0])).toEqual(['gemini', 'gemini', 'nvidia']);
  });
});

describe('resolveAiTargets / configForTarget', () => {
  let saved: Record<string, string | undefined>;
  beforeEach(() => {
    saved = {};
    for (const name of AI_ENV) { saved[name] = process.env[name]; delete process.env[name]; }
  });
  afterEach(() => {
    for (const name of AI_ENV) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
  });

  it('a member-owned key gets no server fallback at all', () => {
    process.env.SERVER_GEMINI_API_KEY = GEMINI_KEY;
    const targets = resolveAiTargets({ apiKey: 'user-own-key', provider: 'openrouter' });
    expect(targets.every((t) => t.apiKey === 'user-own-key')).toBe(true);
    expect(targets.map((t) => t.model)).toEqual(DOCTOR_MODELS);
  });

  it('server config leads with the pool and keeps its own models behind it', () => {
    process.env.SERVER_GEMINI_API_KEY = GEMINI_KEY;
    const targets = resolveAiTargets({
      apiKey: OR_KEY, provider: 'openrouter', allowPoolFallback: true, pool: buildServerPool(),
    });
    expect(targets[0]).toMatchObject({ provider: 'gemini', apiKey: GEMINI_KEY, model: 'gemini-flash-lite-latest' });
    expect(targets.some((t) => t.apiKey === OR_KEY)).toBe(true);
  });

  it('collapses the explicit and implicit OpenRouter URL for one model into one attempt', () => {
    process.env.SERVER_OPENROUTER_API_KEY = OR_KEY;
    const targets = resolveAiTargets({
      apiKey: OR_KEY, provider: 'openrouter', allowPoolFallback: true, pool: buildServerPool(),
    });
    const lightning = targets.filter((t) => t.model === 'nvidia/nemotron-3.5-lightning:free');
    expect(lightning).toHaveLength(1);
  });

  it('no key at all still yields the pool, because that is the only thing left', () => {
    process.env.SERVER_GEMINI_API_KEY = GEMINI_KEY;
    const targets = resolveAiTargets({ provider: 'gemini', allowPoolFallback: true, pool: buildServerPool() });
    expect(targets.length).toBeGreaterThan(0);
    expect(targets.every((t) => t.apiKey === GEMINI_KEY)).toBe(true);
  });

  it('configForTarget pins the pair and drops the pool so nesting cannot re-expand', () => {
    const target = { label: 'gemini:x', provider: 'gemini' as const, apiKey: GEMINI_KEY, model: 'x' };
    const cfg = configForTarget({ apiKey: OR_KEY, provider: 'openrouter', pool: [target] }, target);
    expect(cfg).toMatchObject({ provider: 'gemini', apiKey: GEMINI_KEY, model: 'x' });
    expect(cfg.pool).toBeUndefined();
    expect(resolveAiTargets(cfg).map((t) => t.model)).toEqual(['x']);
  });
});

describe('resolveAiConfig with a repository', () => {
  let repo: StorageRepository;

  beforeEach(async () => {
    for (const name of AI_ENV) delete process.env[name];
    repo = await freshRepo();
  });

  afterEach(async () => {
    try { await repo.close(); } catch { /* ignore */ }
  });

  afterAll(() => {
    for (const ext of ['', '-wal', '-shm']) {
      try { fs.rmSync(dbPath + ext, { force: true }); } catch { /* ignore */ }
    }
  });

  it('a global row alone with an env pool present: the pool leads', async () => {
    process.env.SERVER_GEMINI_API_KEY = GEMINI_KEY;
    await repo.setSetting('ai_api_key', OR_KEY);
    await repo.setSetting('ai_provider', 'openrouter');

    const config = await resolveAiConfig(repo);
    expect(config.hasKey).toBe(true);
    expect(config.allowPoolFallback).toBe(true);
    expect(resolveAiTargets(config)[0].apiKey).toBe(GEMINI_KEY);
  });

  it('a per-user row is spent on its own user only', async () => {
    process.env.SERVER_GEMINI_API_KEY = GEMINI_KEY;
    await repo.findOrCreateUser({ id: 'pool_u1', email: 'pool1@example.com', name: 'Pool U1' });
    await repo.findOrCreateUser({ id: 'pool_u2', email: 'pool2@example.com', name: 'Pool U2' });
    await repo.setSetting('ai_api_key', 'user1-own-key', false, 'pool_u1');

    const config = await resolveAiConfig(repo, 'pool_u1');
    expect(config.allowPoolFallback).toBeFalsy();
    expect(resolveAiTargets(config).every((t) => t.apiKey === 'user1-own-key')).toBe(true);

    // pool_u2 has no own row, so it is served by the server tier instead — and never by
    // the key pool_u1 supplied.
    const other = await resolveAiConfig(repo, 'pool_u2');
    expect(other.apiKey).toBe(GEMINI_KEY);
    expect(other.isServerManaged).toBe(true);
    expect(other.allowPoolFallback).toBe(true);
    expect(resolveAiTargets(other).every((t) => t.apiKey !== 'user1-own-key')).toBe(true);
  });
});

describe('doctor failover across providers', () => {
  let repo: StorageRepository;
  let saved: Record<string, string | undefined>;

  beforeEach(async () => {
    saved = {};
    for (const name of AI_ENV) { saved[name] = process.env[name]; delete process.env[name]; }
    repo = await freshRepo();
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    for (const name of AI_ENV) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
    try { await repo.close(); } catch { /* ignore */ }
  });

  it('streams from gemini first, and only OpenRouter asks for no reasoning', async () => {
    process.env.SERVER_GEMINI_API_KEY = GEMINI_KEY;
    process.env.SERVER_NVIDIA_API_KEY = NVIDIA_KEY;
    const bodies: any[] = [];
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: any, init: any) => {
      urls.push(String(url));
      bodies.push(JSON.parse(init.body));
      return {
        ok: true, status: 200, body: sse([
          'data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: 'التشخيص:' }] } }] }) + '\n\n',
          'data: [DONE]\n\n',
        ]),
      };
    }) as any);

    const events = await drain(consultAiDoctorStream(VEHICLE, 'friction noise', [], repo, '1600', 'ar'));
    expect(urls[0]).toContain('generativelanguage.googleapis.com');
    expect(urls[0]).toContain('gemini-flash-lite-latest:streamGenerateContent?alt=sse');
    expect(bodies[0].generationConfig.maxOutputTokens).toBeGreaterThan(0);
    expect(events.map((e) => e.type)).toEqual(['delta', 'done']);
    expect((events[0] as any).text).toBe('التشخيص:');
    expect((events[1] as any).source).toBe('server_ai');
  });

  it('a rejected provider does not forfeit the next one', async () => {
    process.env.SERVER_GEMINI_API_KEY = GEMINI_KEY;
    process.env.SERVER_GEMINI_MODELS = 'gemini-flash-lite-latest';
    process.env.SERVER_OPENROUTER_API_KEY = OR_KEY;
    const dialed: string[] = [];
    const openStream = vi.fn(async (vehicle: any, q: any, m: any, config: any, f: any, cc: any, lang: any, opts: any) => {
      dialed.push(`${config.provider}:${config.model}`);
      if (dialed.length === 1) throw new NonRetryableAiError('AI Provider HTTP 404');
      return (async function* () { yield 'second provider answer'; })();
    });

    const events = await drain(
      consultAiDoctorStream(VEHICLE, 'noise', [], repo, '1600', 'ar', { openStream: openStream as any })
    );

    expect(dialed).toEqual(['gemini:gemini-flash-lite-latest', expect.stringContaining('openrouter:')]);
    expect(openStream).toHaveBeenCalledTimes(2);
    expect(events.map((e) => e.type)).toEqual(['status', 'delta', 'done']);
    expect((events[2] as any).source).toBe('server_ai');
  });

  it('a provider that returns no readable text is abandoned, not shown as an empty answer', async () => {
    process.env.SERVER_GEMINI_API_KEY = GEMINI_KEY;
    process.env.SERVER_NVIDIA_API_KEY = NVIDIA_KEY;
    let calls = 0;
    const openStream = vi.fn(async () => {
      calls += 1;
      // Reasoning-token starvation: frames arrive, but none carry answer text.
      if (calls === 1) return (async function* () { yield* []; })();
      return (async function* () { yield 'usable answer'; })();
    });

    const events = await drain(
      consultAiDoctorStream(VEHICLE, 'noise', [], repo, '1600', 'ar', { openStream: openStream as any })
    );
    expect(calls).toBe(2);
    expect(events.filter((e) => e.type === 'delta').map((e: any) => e.text)).toEqual(['usable answer']);
    expect(events[events.length - 1]).toMatchObject({ type: 'done', truncated: false });
  });

  it('exhausting the pool still answers from the rule engine', async () => {
    process.env.SERVER_GEMINI_API_KEY = GEMINI_KEY;
    process.env.SERVER_GEMINI_MODELS = 'gemini-flash-lite-latest';
    const openStream = vi.fn(async (_v: any, _q: string, _m: any, config: any) => {
      throw new Error(`AI Provider HTTP 503 (${config.model})`);
    });
    const events = await drain(
      consultAiDoctorStream(VEHICLE, 'squealing brakes', [], repo, '1600', 'ar', { openStream: openStream as any })
    );
    expect(openStream).toHaveBeenCalledTimes(DOCTOR_ATTEMPTS);
    // A Gemini credential carries Gemini ids only; the OpenRouter slugs are 404 there.
    const dialed = openStream.mock.calls.map((c: any[]) => c[3].model);
    expect(dialed.every((m: string) => m.startsWith('gemini-'))).toBe(true);
    const last = events[events.length - 1] as any;
    expect(last).toMatchObject({ type: 'done', source: 'expert_rule_engine', truncated: false });
    expect((events.find((e) => e.type === 'delta') as any).text.length).toBeGreaterThan(20);
  });

  it('one-shot consultAiDoctor moves to the next credential when the first fails', async () => {
    process.env.SERVER_GEMINI_API_KEY = GEMINI_KEY;
    process.env.SERVER_NVIDIA_API_KEY = NVIDIA_KEY;
    const urls: string[] = [];
    // Both reply shapes are returned so the stub answers whichever provider is dialed;
    // the assertion is about switching credential, not about parsing.
    const reply = (text: string) => ({
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [{ content: { parts: text ? [{ text }] : [] } }],
        choices: [{ message: { content: text } }],
      }),
    });
    vi.stubGlobal('fetch', vi.fn(async (url: any) => {
      urls.push(String(url));
      return reply(urls.length === 1 ? '' : 'answer two') as any;
    }) as any);

    const result = await consultAiDoctor(VEHICLE, 'noise', [], repo, '1600');
    expect(result.advice).toBe('answer two');
    expect(result.source).toBe('server_ai');
    expect(urls.length).toBe(2);
    expect(urls[0]).toContain('generativelanguage.googleapis.com');
  });

  it('an empty one-shot body is a failure, not a polite no-reply string', async () => {
    const fetchFn = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '' } }] }) }));
    await expect(
      askAiCarDoctor(VEHICLE, 'noise', [], { apiKey: OR_KEY, provider: 'openrouter', model: 'x' }, fetchFn as any, '1600', 'ar')
    ).rejects.toThrow(/empty answer/);
  });

  it('asks OpenRouter to stop reasoning but never sends that key to NVIDIA', async () => {
    process.env.SERVER_OPENROUTER_API_KEY = OR_KEY;
    process.env.SERVER_NVIDIA_API_KEY = NVIDIA_KEY;
    const bodies: any[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: any, init: any) => {
      bodies.push({ host: new URL(String(url)).host, body: JSON.parse(init.body) });
      return { ok: true, status: 200, body: sse(['data: [DONE]\n\n']) };
    }) as any);

    await drain(consultAiDoctorStream(VEHICLE, 'noise', [], repo, '1600', 'ar'));

    const nvidia = bodies.find((b) => b.host === 'integrate.api.nvidia.com');
    const openrouter = bodies.find((b) => b.host === 'openrouter.ai');
    expect(nvidia).toBeDefined();
    expect(nvidia.body.reasoning).toBeUndefined();
    expect(openrouter).toBeDefined();
    expect(openrouter.body.reasoning).toEqual({ effort: 'none' });
    expect(openrouter.body.max_tokens).toBeGreaterThan(0);
  });

  it('with no credential configured the doctor costs zero network calls', async () => {
    const spy = vi.fn();
    vi.stubGlobal('fetch', spy);
    const result = await consultAiDoctor(VEHICLE, 'noise', [], repo, '1600', false, 'ar');
    expect(spy).not.toHaveBeenCalled();
    expect(result.source).toBe('expert_rule_engine');
    expect(result.advice).toContain('Toyota Corolla');
  });
});

describe('GET /api/settings reports the pool without leaking it', () => {
  let settingsRepo: StorageRepository;
  let token: string;
  let saved: Record<string, string | undefined>;

  beforeAll(async () => {
    settingsRepo = await freshRepo();
    await settingsRepo.findOrCreateUser({ id: 'pool_owner', email: 'owner@example.com', name: 'Owner' });
    token = signAccessToken({ id: 'pool_owner', email: 'owner@example.com', name: 'Owner', picture: null });
  });

  beforeEach(() => {
    saved = {};
    for (const name of AI_ENV) { saved[name] = process.env[name]; delete process.env[name]; }
  });

  afterEach(() => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  afterAll(async () => {
    try { await settingsRepo.close(); } catch { /* ignore */ }
  });

  const request = () => new NextRequest('http://localhost:3070/api/settings', {
    headers: { Authorization: `Bearer ${token}` },
  });

  it('a deployment configured only by environment keys still reads as ready', async () => {
    process.env.SERVER_NVIDIA_API_KEY = NVIDIA_KEY;
    const body: any = await (await getSettings(request())).json();

    expect(body.data.hasServerKey).toBe(true);
    expect(body.data.isAiReady).toBe(true);
    // No settings row exists, so the member-facing fields stay empty — and nothing in
    // the response carries a key (Core Rule #5).
    expect(body.data.hasApiKey).toBe(false);
    expect(body.data.maskedApiKey).toBeNull();
    expect(JSON.stringify(body)).not.toContain(NVIDIA_KEY);
  });

  it('with nothing configured the app reports itself as not ready', async () => {
    const body: any = await (await getSettings(request())).json();
    expect(body.data.hasServerKey).toBe(false);
    expect(body.data.isAiReady).toBe(false);
  });
});

describe('model lists follow the provider being dialled', () => {
  it('a Gemini credential never dials an OpenRouter slug', () => {
    const gemini = { apiKey: GEMINI_KEY, provider: 'gemini' as const };
    expect(modelsForProvider(gemini, OPENROUTER_MODELS)).toEqual(GEMINI_FALLBACK_MODELS);
    expect(modelsForProvider(gemini, DOCTOR_MODELS)).toEqual(GEMINI_FALLBACK_MODELS);
    expect(modelsForProvider(gemini, GEMINI_FALLBACK_MODELS)).toEqual(GEMINI_FALLBACK_MODELS);
  });

  it('an OpenRouter credential keeps its own list, and a pinned model stays pinned', () => {
    const or = { apiKey: OR_KEY, provider: 'openrouter' as const };
    expect(modelsForProvider(or, OPENROUTER_MODELS)).toBe(OPENROUTER_MODELS);
    expect(modelsForProvider({ apiKey: GEMINI_KEY, provider: 'gemini', model: 'gemini-2.5-flash' }, OPENROUTER_MODELS))
      .toEqual(['gemini-2.5-flash']);
  });

  it('the receipt path dials an image-capable id for the provider it has', async () => {
    // OpenRouter keeps the gemma pair; a Gemini credential must use Gemini's own vision
    // id, because a text-only model drops the image part and invents a number.
    const urls: string[] = [];
    const receipt = { date: null, liters: null, pricePerLiter: null, total: null, odometer: null, confidence: 0.1 };
    const fetchFn = vi.fn(async (url: any) => {
      urls.push(String(url));
      return {
        ok: true, status: 200,
        json: async () => ({ choices: [{ message: { content: JSON.stringify(receipt) } }], candidates: [{ content: { parts: [{ text: JSON.stringify(receipt) }] } }] }),
      };
    }) as any;
    const out = await extractReceiptFromImage('aW1n', 'image/jpeg', { apiKey: GEMINI_KEY, provider: 'gemini' }, fetchFn);
    expect(out.confidence).toBe(0.1);
    expect(urls.length).toBeGreaterThan(0);
    expect(urls[0]).toContain('generativelanguage.googleapis.com');
    expect(urls.some((u) => /\/gemini-[a-z0-9.-]+:generateContent/.test(u))).toBe(true);
    expect(urls.some((u) => u.includes('gemma'))).toBe(false);
  });
});

describe('resolveAiConfig tier order and at-rest sealing', () => {
  let repo2: StorageRepository;

  beforeAll(async () => {
    repo2 = await freshRepo();
    await repo2.findOrCreateUser({ id: 'tier_u1', email: 'tier1@example.com', name: 'T1' });
    await repo2.findOrCreateUser({ id: 'tier_owner', email: 'owner@example.com', name: 'Owner' });
    await repo2.findOrCreateUser({ id: 'tier_plain', email: 'plain@example.com', name: 'Plain' });
  });

  beforeEach(async () => {
    for (const name of AI_ENV) delete process.env[name];
    await repo2.setSetting('ai_api_key', '');
    await repo2.setSetting('ai_provider', '');
  });

  afterAll(async () => {
    try { await repo2.close(); } catch { /* ignore */ }
  });

  it('an environment pool outranks the legacy global row', async () => {
    process.env.SERVER_GEMINI_API_KEY = GEMINI_KEY;
    process.env.SERVER_GEMINI_MODELS = 'gemini-flash-lite-latest';
    await repo2.setSetting('ai_api_key', OR_KEY);
    await repo2.setSetting('ai_provider', 'openrouter');

    const config = await resolveAiConfig(repo2);
    expect(config.apiKey).toBe(GEMINI_KEY);
    expect(config.provider).toBe('gemini');
    expect(config.isServerManaged).toBe(true);
    expect(config.allowPoolFallback).toBe(true);
    // The batch paths (manual/specs/extraction) get a Gemini-shaped list from the lead.
    expect(modelsForProvider(config, OPENROUTER_MODELS)).toEqual(GEMINI_FALLBACK_MODELS);
  });

  it("an owner's row that repeats a pool key is served by the pool", async () => {
    process.env.SERVER_OPENROUTER_API_KEY = OR_KEY;
    await repo2.setSetting('ai_api_key', OR_KEY, false, 'tier_owner');

    const config = await resolveAiConfig(repo2, 'tier_owner');
    expect(config.isServerManaged).toBe(true);
    expect(config.allowPoolFallback).toBe(true);
    expect(resolveAiTargets(config).length).toBeGreaterThan(0);
  });

  it('a plaintext key row is re-sealed where it is read, and stays usable', async () => {
    await repo2.setSetting('ai_api_key', OR_KEY, false, 'tier_plain');

    const config = await resolveAiConfig(repo2, 'tier_plain');
    expect(config.apiKey).toBe(OR_KEY);

    const raw = await repo2.getSetting('ai_api_key', 'tier_plain', { ownRowOnly: true });
    expect(isSealed(raw)).toBe(true);
    expect(needsReseal(raw)).toBe(false);
    expect(raw).not.toContain(OR_KEY);
    expect(openSecret(raw)).toBe(OR_KEY);

    // A second resolve must not re-wrap what is already sealed.
    await resolveAiConfig(repo2, 'tier_plain');
    expect(await repo2.getSetting('ai_api_key', 'tier_plain', { ownRowOnly: true })).toBe(raw);
    expect(sealSecret(OR_KEY)).not.toBe(OR_KEY);
  });

  it('a member key is dialled against the provider its prefix names, not the global hint', async () => {
    // `ai_provider` is a single global row, so a member pasting a Google key into an
    // OpenRouter-labelled deployment would otherwise have that key sent to Google's
    // API — or, worse, an OpenRouter key sent somewhere else.
    await repo2.setSetting('ai_provider', 'openrouter');
    await repo2.setSetting('ai_api_key', GEMINI_KEY, false, 'tier_u1');
    const config = await resolveAiConfig(repo2, 'tier_u1');
    expect(config.provider).toBe('gemini');
    expect(resolveAiTargets(config).every((t) => t.provider === 'gemini')).toBe(true);
  });
});
