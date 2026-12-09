import { describe, it, expect, vi } from 'vitest';

/**
 * Doctor latency contract — provider-facing half.
 *
 * The complaint was "the maintenance engineer takes way too long to answer". The
 * fix is not one knob but a budget: the answer is streamed, the output is capped,
 * a silent free model is abandoned instead of waited for, and the rule engine
 * answers rather than the user staring at a spinner. These tests pin what the
 * provider actually receives and what the client actually sees.
 */
const VEHICLE = { make: 'Toyota', model: 'Corolla', year: 2021, engineCc: '1600', currentOdometer: 120000 };

// resolveAiConfig() reads the server tiers from the environment, and the
// streaming budget tests only exercise the AI path when a key exists. Set here
// rather than inherited so the file passes with or without a real .env.
process.env.SERVER_OPENROUTER_API_KEY = 'sk-or-stream-test';
delete process.env.SERVER_GEMINI_API_KEY;
delete process.env.GEMINI_API_KEY;
delete process.env.OPENROUTER_API_KEY;

/** Byte-level SSE feed, split wherever a real socket would split it. */
function sseBody(frames: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const frame of frames) controller.enqueue(encoder.encode(frame));
      controller.close();
    },
  });
}

async function drain<T>(gen: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const item of gen) out.push(item);
  return out;
}

import {
  DOCTOR_MODELS,
  DOCTOR_MAX_TOKENS,
  DOCTOR_ATTEMPTS,
  VISION_MODELS,
  NonRetryableAiError,
  askAiCarDoctor,
  extractReceiptFromImage,
  extractStreamDelta,
  openAiCarDoctorStream,
  parseSseStream,
} from '@/services/ai';
import { consultAiDoctorStream } from '@/services/aiOrchestrator';

/**
 * The doctor's attempts are spread across credentials, not down one credential's model
 * list, so a test that pins `DOCTOR_ATTEMPTS` dials needs that many credentials to
 * exist. This file's module-level env carries OpenRouter alone: one credential with two
 * models, which the spread can only ever dial twice.
 */
async function withCredentialPool<T>(run: () => Promise<T>): Promise<T> {
  const names = ['SERVER_GEMINI_API_KEY', 'GEMINI_API_KEY', 'SERVER_NVIDIA_API_KEY', 'NVIDIA_API_KEY'];
  const saved: Record<string, string | undefined> = {};
  for (const n of names) saved[n] = process.env[n];
  process.env.SERVER_GEMINI_API_KEY = 'AIzaStreamTestKeyNotReal000000000000000';
  process.env.SERVER_NVIDIA_API_KEY = 'nvapiStreamTestKeyNotReal0000000000000000';
  try {
    return await run();
  } finally {
    for (const n of names) {
      if (saved[n] === undefined) delete process.env[n];
      else process.env[n] = saved[n];
    }
  }
}

describe('SSE parser', () => {
  it('reassembles a frame that a TCP chunk cut in half', async () => {
    const stream = sseBody([
      'data: {"choices":[{"delta":{"content":"فحص"}}]}\n\n',
      'data: {"choices":[{"del',
      'ta":{"content":" الوفر"}}]}\n\n',
      'data: [DONE]\n\n',
    ]);
    expect(await drain(parseSseStream(stream, 'openrouter'))).toEqual(['فحص', ' الوفر']);
  });

  it('ignores keep-alive comments and role-only frames', async () => {
    const stream = sseBody([
      ': OPENROUTER PROCESSING\n\n',
      'data: {"choices":[{"delta":{"role":"assistant"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"A"}}]}\r\n\r\n',
    ]);
    expect(await drain(parseSseStream(stream, 'openrouter'))).toEqual(['A']);
  });

  it('joins every Gemini part of one candidate frame', async () => {
    const stream = sseBody([
      'data: {"candidates":[{"content":{"parts":[{"text":"1. "},{"text":"Brake pads"}]}}]}\n\n',
    ]);
    expect(await drain(parseSseStream(stream, 'gemini'))).toEqual(['1. Brake pads']);
  });

  it('releases the provider connection when the consumer stops early', async () => {
    let cancelled = false;
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"first"}}]}\n\n'));
      },
      cancel() {
        cancelled = true;
      },
    });
    const gen = parseSseStream(stream, 'openrouter');
    expect(await gen.next()).toMatchObject({ value: 'first', done: false });
    await gen.return(undefined);
    expect(cancelled).toBe(true);
  });

  it('surfaces a provider error frame instead of silently truncating', async () => {
    const stream = sseBody(['data: {"error":{"message":"Rate limit exceeded"}}\n\n']);
    await expect(drain(parseSseStream(stream, 'openrouter'))).rejects.toThrow(/Rate limit exceeded/);
  });

  it.each([
    ['openrouter', '{"choices":[{"delta":{"content":"hi"}}]}', 'hi'],
    ['openrouter', '{"choices":[{"message":{"content":"final"}}]}', 'final'],
    ['openrouter', 'not json at all', ''],
    ['gemini', '{"candidates":[]}', ''],
  ])('extractStreamDelta(%s, %j) yields %j', (provider, payload, expected) => {
    expect(extractStreamDelta(provider as any, payload)).toBe(expected);
  });
});

describe('openAiCarDoctorStream request shape', () => {
  const config = { apiKey: 'sk-or-stream-test', provider: 'openrouter' as const };

  it('sends stream:true, the rotated model, and the output cap', async () => {
    let seen: any = null;
    let seenSignal: AbortSignal | undefined;
    const fakeFetch = vi.fn(async (_url: any, init: any) => {
      seen = JSON.parse(init.body);
      seenSignal = init.signal;
      return new Response(sseBody(['data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n']), {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      });
    });

    const controller = new AbortController();
    const gen = await openAiCarDoctorStream(VEHICLE, 'rattle on bumps', [], config, fakeFetch as any, null, 'en', {
      model: DOCTOR_MODELS[1],
      totalMs: 5_000,
      signal: controller.signal,
    });

    expect(await drain(gen)).toEqual(['ok']);
    expect(seen.model).toBe(DOCTOR_MODELS[1]);
    expect(seen.stream).toBe(true);
    expect(seen.max_tokens).toBe(DOCTOR_MAX_TOKENS);
    expect(seenSignal).toBeInstanceOf(AbortSignal);
    expect(seen.messages[0].content).toContain('200 words');
    expect(seen.messages[0].content).toContain('rattle on bumps');
  });

  it('uses the Gemini SSE endpoint form for the gemini provider', async () => {
    let url = '';
    let body: any = null;
    const fakeFetch = vi.fn(async (u: any, init: any) => {
      url = String(u);
      body = JSON.parse(init.body);
      return new Response(sseBody(['data: {"candidates":[{"content":{"parts":[{"text":"ok"}]}}]}\n\n']), {
        status: 200,
      });
    });

    await drain(
      await openAiCarDoctorStream(VEHICLE, 'query', [], { apiKey: 'gk', provider: 'gemini' }, fakeFetch as any)
    );
    expect(url).toContain('generativelanguage.googleapis.com');
    expect(url).toContain(':streamGenerateContent?alt=sse');
    expect(body.generationConfig.maxOutputTokens).toBe(DOCTOR_MAX_TOKENS);
  });

  it('refuses a non-HTTPS or internal endpoint before dialling', async () => {
    const fakeFetch = vi.fn();
    await expect(
      openAiCarDoctorStream(
        VEHICLE,
        'query',
        [],
        { apiKey: 'k', provider: 'openrouter', customEndpoint: 'http://127.0.0.1:8787/chat' },
        fakeFetch as any
      )
    ).rejects.toBeInstanceOf(NonRetryableAiError);
    expect(fakeFetch).not.toHaveBeenCalled();
  });

  it('treats a provider 503 as retryable so the orchestrator rotates', async () => {
    const fakeFetch = vi.fn(async () => new Response('busy', { status: 503 }));
    await expect(openAiCarDoctorStream(VEHICLE, 'query', [], config, fakeFetch as any)).rejects.toThrow(/HTTP 503/);
  });
});

describe('consultAiDoctorStream budget', () => {
  const repo = { getSetting: async () => undefined } as any;

  const okStream = (...texts: string[]) => ({
    [Symbol.asyncIterator]: () => {
      let i = 0;
      return {
        next: async () =>
          i < texts.length ? { value: texts[i++], done: false } : { value: undefined as any, done: true },
        return: async () => ({ value: undefined as any, done: true }),
      };
    },
  });

  it('rotates to the next free model while nothing has reached the client', async () => {
    const calls: any[] = [];
    const openStream = vi.fn(async (_v: any, _q: any, _m: any, _c: any, _f: any, _e: any, _l: any, opts: any) => {
      calls.push(opts);
      if (calls.length === 1) throw new Error('AI Provider HTTP 503');
      return okStream('Diagnosis: ', 'wheel bearing');
    });

    const events = await drain(
      consultAiDoctorStream(VEHICLE, 'noise', [], repo, null, 'en', {
        openStream: openStream as any,
        firstTextMs: 50,
        totalMs: 200,
      })
    );

    expect(calls.map((c) => c.model)).toEqual([DOCTOR_MODELS[0], DOCTOR_MODELS[1]]);
    expect(events.map((e) => e.type)).toEqual(['status', 'delta', 'delta', 'done']);
    expect(events.filter((e) => e.type === 'delta').map((e: any) => e.text).join('')).toBe(
      'Diagnosis: wheel bearing'
    );
    expect(events[events.length - 1]).toEqual({ type: 'done', source: 'server_ai', truncated: false });
  });

  it('announces the retry so the UI can explain the wait', async () => {
    let attempts = 0;
    const openStream = vi.fn(async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('boom');
      return okStream('x');
    });
    const events = await drain(
      consultAiDoctorStream(VEHICLE, 'q', [], repo, null, 'en', {
        openStream: openStream as any,
        firstTextMs: 50,
        totalMs: 200,
      })
    );
    expect(events).toContainEqual({ type: 'status', state: 'retrying' });
    expect(events.findIndex((e) => e.type === 'status')).toBeLessThan(events.findIndex((e) => e.type === 'delta'));
  });

  it('abandons a model that never produces a first fragment', async () => {
    const aborts: string[] = [];
    const silent = (signal?: AbortSignal) => ({
      [Symbol.asyncIterator]: () => ({
        next: () =>
          new Promise((_resolve, reject) => {
            signal?.addEventListener(
              'abort',
              () => {
                aborts.push(String(signal.reason));
                reject(Object.assign(new Error('The operation was aborted'), { name: 'AbortError' }));
              },
              { once: true }
            );
          }),
        return: async () => ({ value: undefined as any, done: true }),
      }),
    });
    const openStream = vi.fn(async (_v: any, _q: any, _m: any, _c: any, _f: any, _e: any, _l: any, opts: any) =>
      silent(opts.signal)
    );

    await withCredentialPool(async () => {
      const started = Date.now();
      const events = await drain(
        consultAiDoctorStream(VEHICLE, 'q', [], repo, null, 'en', {
          openStream: openStream as any,
          firstTextMs: 25,
          totalMs: 5_000,
        })
      );
      const waited = Date.now() - started;

      // Every credential must be cut off by the silence deadline, and the whole request
      // must fall back well inside the old 91.5 s worst case.
      expect(aborts).toHaveLength(DOCTOR_ATTEMPTS);
      expect(aborts.every((r) => r === 'no first fragment')).toBe(true);
      expect(waited).toBeLessThan(1_000);
      expect(events[events.length - 1]).toMatchObject({ type: 'done', source: 'expert_rule_engine' });
      expect(events.filter((e) => e.type === 'delta').map((e: any) => e.text).join('')).toContain('Toyota');
    });
  });

  it('keeps a partial answer instead of splicing a second model into it', async () => {
    const open = vi.fn(async () => ({
      [Symbol.asyncIterator]: () => {
        let yielded = false;
        return {
          next: async () => {
            if (yielded) throw new Error('socket closed');
            yielded = true;
            return { value: 'Check the ', done: false };
          },
          return: async () => ({ value: undefined as any, done: true }),
        };
      },
    }));

    const events = await drain(
      consultAiDoctorStream(VEHICLE, 'q', [], repo, null, 'en', {
        openStream: open as any,
        firstTextMs: 50,
        totalMs: 200,
      })
    );

    expect(events.map((e) => e.type)).toEqual(['delta', 'done']);
    expect(events[0]).toEqual({ type: 'delta', text: 'Check the ' });
    expect(events[1]).toMatchObject({ truncated: true, source: 'server_ai' });
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('a rejected request rotates to the next credential and stays bounded', async () => {
    const openStream = vi.fn(async () => {
      throw new NonRetryableAiError('API key is not configured');
    });
    await withCredentialPool(async () => {
      const events = await drain(
        consultAiDoctorStream(VEHICLE, 'q', [], repo, null, 'en', {
          openStream: openStream as any,
          firstTextMs: 50,
          totalMs: 200,
        })
      );
      // One rejection must not forfeit the doctor: another credential is dialled, and the
      // three credentials in the pool are three *different* vendors, so one vendor being
      // revoked cannot exhaust the attempts. But the rotation is capped, so a dead pool
      // cannot hold the user waiting indefinitely.
      expect(openStream).toHaveBeenCalledTimes(DOCTOR_ATTEMPTS);
      const dialed = openStream.mock.calls.map((c: any[]) => `${c[3].provider}:${c[3].customEndpoint || ''}`);
      expect(new Set(dialed).size).toBe(DOCTOR_ATTEMPTS);
      expect(events[events.length - 1]).toMatchObject({ type: 'done', source: 'expert_rule_engine' });
    });
  });

  it('answers from the rule engine when no provider key exists', async () => {
    const saved = process.env.SERVER_OPENROUTER_API_KEY;
    const savedAlias = process.env.OPENROUTER_API_KEY;
    delete process.env.SERVER_OPENROUTER_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
    try {
      const openStream = vi.fn();
      const events = await drain(
        consultAiDoctorStream(VEHICLE, 'overheating', [], repo, null, 'en', { openStream: openStream as any })
      );
      expect(openStream).not.toHaveBeenCalled();
      expect(events).toHaveLength(2);
      expect(events[1]).toMatchObject({ type: 'done', source: 'expert_rule_engine', truncated: false });
    } finally {
      if (saved !== undefined) process.env.SERVER_OPENROUTER_API_KEY = saved;
      if (savedAlias !== undefined) process.env.OPENROUTER_API_KEY = savedAlias;
    }
  });

  it('aborts the provider call when the consumer walks away', async () => {
    // This mirrors the route: cancelling a generator cannot interrupt a read that
    // is already in flight, so cancellation travels as a signal and the pending
    // read rejects. If the signal were not wired, the provider would keep
    // streaming to a client that is gone.
    let seenSignal: AbortSignal | undefined;
    const openStream = vi.fn(async (_v: any, _q: any, _m: any, _c: any, _f: any, _e: any, _l: any, opts: any) => {
      seenSignal = opts.signal;
      return {
        [Symbol.asyncIterator]: () => ({
          next: () =>
            new Promise((_resolve, reject) => {
              opts.signal.addEventListener(
                'abort',
                () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })),
                { once: true }
              );
            }),
          return: async () => ({ value: undefined as any, done: true }),
        }),
      };
    });

    const downstream = new AbortController();
    const gen = consultAiDoctorStream(VEHICLE, 'q', [], repo, null, 'en', {
      openStream: openStream as any,
      firstTextMs: 5_000,
      totalMs: 5_000,
      signal: downstream.signal,
    });
    const pending = gen.next();
    await new Promise((r) => setTimeout(r, 20));
    downstream.abort();

    await expect(pending).resolves.toMatchObject({ done: true });
    expect(seenSignal?.aborted).toBe(true);
    expect(openStream).toHaveBeenCalledTimes(1);
  });
});

describe('one-shot doctor budget stays bounded for old APKs', () => {
  it('caps output tokens and stops after DOCTOR_ATTEMPTS models', async () => {
    const bodies: any[] = [];
    const fakeFetch = vi.fn(async (_u: any, init: any) => {
      bodies.push(JSON.parse(init.body));
      return new Response('busy', { status: 503 });
    });

    await expect(
      askAiCarDoctor(VEHICLE, 'q', [], { apiKey: 'k', provider: 'openrouter' }, fakeFetch as any, null, 'en')
    ).rejects.toThrow(new RegExp(`failed after ${DOCTOR_ATTEMPTS} attempts`));

    expect(bodies).toHaveLength(DOCTOR_ATTEMPTS);
    expect(bodies.every((b) => b.max_tokens === DOCTOR_MAX_TOKENS)).toBe(true);
    // An unpinned doctor config rotates its own model list and wraps: the orchestrator
    // pins one model per credential, so this path is the legacy single-credential caller.
    expect(bodies.map((b) => b.model)).toEqual(
      Array.from({ length: DOCTOR_ATTEMPTS }, (_, i) => DOCTOR_MODELS[i % DOCTOR_MODELS.length])
    );
  });

  it('never rotates the receipt reader onto a text-only model', async () => {
    const models: string[] = [];
    const fakeFetch = vi.fn(async (_u: any, init: any) => {
      const body = JSON.parse(init.body);
      models.push(body.model);
      if (models.length === 1) return new Response('busy', { status: 503 });
      return new Response(
        JSON.stringify({ choices: [{ message: { content: '{"liters":40.5,"confidence":0.9}' } }] }),
        { status: 200 }
      );
    });

    const receipt = await extractReceiptFromImage(
      'ZmFrZQ==',
      'image/jpeg',
      { apiKey: 'k', provider: 'openrouter' },
      fakeFetch as any
    );

    expect(receipt.liters).toBe(40.5);
    expect(models).toHaveLength(2);
    expect(models.every((m) => VISION_MODELS.includes(m))).toBe(true);
    // Negative confirmation: the fastest doctor model is text-only and must never
    // be asked to read a photo.
    const textOnly = DOCTOR_MODELS.filter((m) => !VISION_MODELS.includes(m));
    expect(textOnly.length).toBeGreaterThan(0);
    expect(models.some((m) => textOnly.includes(m))).toBe(false);
  });
});
