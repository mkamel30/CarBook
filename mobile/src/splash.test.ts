import { describe, it, expect, vi, afterEach } from 'vitest';
import { hideSplash, hideSplashOnFirstData } from './splash';
import type { FetchHandler } from './offline/fetchBridge';

/**
 * The splash must disappear exactly when the app behind it has data — not
 * earlier (the user would see a half-initialised shell) and never never (a
 * boot failure would strand them; index.html's own timer covers that case).
 */

type Globals = { window?: unknown; document?: unknown };
const saved: Globals = {
  window: (globalThis as Globals).window,
  document: (globalThis as Globals).document,
};

function restoreGlobals(): void {
  const g = globalThis as Globals;
  if (saved.window === undefined) delete g.window;
  else g.window = saved.window;
  if (saved.document === undefined) delete g.document;
  else g.document = saved.document;
}

afterEach(restoreGlobals);

describe('hideSplash', () => {
  it('prefers the inline handler that owns the fade', () => {
    const inline = vi.fn();
    (globalThis as Globals).window = { carbookHideSplash: inline };
    (globalThis as Globals).document = { getElementById: vi.fn() };

    hideSplash();
    expect(inline).toHaveBeenCalledTimes(1);
    expect((globalThis as Globals).document as any).toMatchObject({});
    expect(((globalThis as Globals).document as any).getElementById).not.toHaveBeenCalled();
  });

  it('removes the element directly when the inline handler is absent', () => {
    const remove = vi.fn();
    (globalThis as Globals).window = {};
    (globalThis as Globals).document = { getElementById: vi.fn(() => ({ remove })) };

    hideSplash();
    expect((globalThis as Globals).document as any).toBeTruthy();
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('is a no-op on a host with neither window nor document', () => {
    expect(() => hideSplash()).not.toThrow();
  });
});

describe('hideSplashOnFirstData', () => {
  function bridgeReturning(status: number): FetchHandler {
    return (async () => new Response('{}', { status })) as FetchHandler;
  }

  it('dismisses the splash on the first successful vehicle read, and only once', async () => {
    const inline = vi.fn();
    (globalThis as Globals).window = { carbookHideSplash: inline };

    const wrapped = hideSplashOnFirstData(bridgeReturning(200));
    await wrapped('/api/vehicles');
    await wrapped('/api/vehicles?vehicleId=1');
    await wrapped('/api/fuel?vehicleId=1');
    await wrapped('/api/settings');

    expect(inline).toHaveBeenCalledTimes(1);
  });

  it('keeps the splash while the read is still failing', async () => {
    const inline = vi.fn();
    (globalThis as Globals).window = { carbookHideSplash: inline };

    const wrapped = hideSplashOnFirstData(bridgeReturning(500));
    await wrapped('/api/vehicles');
    expect(inline).not.toHaveBeenCalled();

    // A later success still dismisses it.
    const ok = hideSplashOnFirstData(bridgeReturning(200));
    await ok('/api/vehicles');
    expect(inline).toHaveBeenCalledTimes(1);
  });

  it('passes the response through untouched', async () => {
    (globalThis as Globals).window = {};
    const wrapped = hideSplashOnFirstData((async () => new Response('{"ok":true}', { status: 200 })) as FetchHandler);
    const res = await wrapped('/api/vehicles');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it('recognises an absolute URL and a Request object', async () => {
    const inline = vi.fn();
    (globalThis as Globals).window = { carbookHideSplash: inline };

    const wrapped = hideSplashOnFirstData(bridgeReturning(200));
    await wrapped(new URL('https://srv.test/api/vehicles'));
    expect(inline).toHaveBeenCalledTimes(1);

    const inline2 = vi.fn();
    (globalThis as Globals).window = { carbookHideSplash: inline2 };
    const wrapped2 = hideSplashOnFirstData(bridgeReturning(200));
    await wrapped2(new Request('https://srv.test/api/vehicles?x=1'));
    expect(inline2).toHaveBeenCalledTimes(1);
  });
});
