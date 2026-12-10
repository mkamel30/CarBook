/**
 * Keeps the home-screen widget fed with the app's own data (native hand-off).
 *
 * The widget cannot read the database: the rows live in a LokiJS snapshot inside
 * this WebView's localStorage, which no Java code can open. So the shell pushes
 * a rendered JSON document to a tiny Capacitor plugin whenever its inputs
 * change, and the provider repaints from the last snapshot it was given — which
 * also means a reboot or a "widget added" event repaints instantly from stored
 * data instead of showing a placeholder until the app next opens.
 *
 * Every trigger is a *read* through the existing fetch bridge (the same handlers
 * the UI uses), so the widget can never disagree with the app about status,
 * rounding or which vehicle is shown. On web there is no widget, so nothing is
 * scheduled at all.
 */

import { Capacitor, registerPlugin } from '@capacitor/core';
import { onDeviceWrite } from '@device/writeEvents';
import { DICTIONARIES } from '@app/i18n/config';
import { translate } from '@app/i18n/resolve';
import { getCurrentLang } from '@app/i18n/util';
import {
  buildWidgetSnapshot,
  emptyWidgetSnapshot,
  type WidgetSnapshot,
} from './widgetModel';
import type { FetchHandler } from '../offline/fetchBridge';

const PLUGIN_NAME = 'CarBookWidget';
const DEFAULT_DEBOUNCE_MS = 800;
const DEFAULT_PERIOD_MS = 15 * 60_000;
/** Backoff ceiling for a device that cannot publish (e.g. plugin missing mid-update). */
const MAX_PERIOD_MS = 2 * 60 * 60_000;

export interface WidgetPublisher {
  /** False on web / when the native plugin is absent — the sync then stays off. */
  available(): boolean;
  publish(snapshot: WidgetSnapshot): Promise<void>;
}

export interface WidgetSyncDeps {
  bridge: FetchHandler;
  publisher: WidgetPublisher;
  /** Injected so tests and non-WebView hosts control language without localStorage. */
  lang?: () => string;
  now?: () => number;
  debounceMs?: number;
  periodMs?: number;
  setTimer?: (cb: () => void, ms: number) => () => void;
  onError?: (message: string) => void;
  /** Test seam: DOM hooks are unavailable under node. */
  addWriteListener?: (cb: () => void) => () => void;
  observeLanguage?: (cb: () => void) => () => void;
}

async function readEnvelope(bridge: FetchHandler, url: string): Promise<any | null> {
  try {
    const res = await bridge(url);
    if (!res.ok) return null;
    const body = await res.json();
    return body && body.success ? body.data : null;
  } catch {
    return null;
  }
}

/** MutationObserver on the <html lang> the i18n provider writes on every switch. */
function defaultObserveLanguage(cb: () => void): () => void {
  if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return () => {};
  const target = document.documentElement;
  const observer = new MutationObserver(cb);
  observer.observe(target, { attributes: true, attributeFilter: ['lang'] });
  return () => observer.disconnect();
}

function defaultSetTimer(cb: () => void, ms: number): () => void {
  const id = setTimeout(cb, ms);
  return () => clearTimeout(id);
}

export interface WidgetSync {
  /** Rebuild and publish; resolves false when skipped (no publisher) or failed. */
  refresh(): Promise<boolean>;
  start(): () => void;
}

export function createWidgetSync(deps: WidgetSyncDeps): WidgetSync {
  const langOf = deps.lang ?? getCurrentLang;
  const now = deps.now ?? (() => Date.now());
  const debounceMs = deps.debounceMs ?? DEFAULT_DEBOUNCE_MS;
  const setTimer = deps.setTimer ?? defaultSetTimer;
  const observeLanguage = deps.observeLanguage ?? defaultObserveLanguage;
  const addWriteListener = deps.addWriteListener ?? onDeviceWrite;
  const report = deps.onError ?? ((m: string) => console.warn('[carbook] widget update failed:', m));

  let debounced: (() => void) | null = null;
  let periodOff: (() => void) | null = null;
  let periodMs = deps.periodMs ?? DEFAULT_PERIOD_MS;
  let inFlight: Promise<boolean> | null = null;
  let running = false;

  async function publish(snapshot: WidgetSnapshot): Promise<void> {
    await deps.publisher.publish(snapshot);
  }

  async function refresh(): Promise<boolean> {
    if (!deps.publisher.available()) return false;
    const lang = langOf();
    // One language source: every string is resolved against the same `lang` that
    // decides `rtl`, rather than whatever tStatic happens to read from storage.
    const t = (key: string, vars?: Record<string, string | number>, count?: number) =>
      translate(DICTIONARIES, lang, key, vars, count);
    const vehicles = await readEnvelope(deps.bridge, '/api/vehicles');
    // A failed read is not an empty garage. Returning here keeps the card the user
    // can already see instead of overwriting correct data because one round-trip
    // went wrong; refreshOnce() backs off and tries again.
    if (!Array.isArray(vehicles)) return false;
    const first = vehicles.find((v: any) => v && v.id) ?? null;
    const stamp = now();
    if (!first) {
      await publish(emptyWidgetSnapshot({ lang, t, now: stamp }));
      return true;
    }
    const reports = await readEnvelope(deps.bridge, `/api/reports?vehicleId=${encodeURIComponent(first.id)}`);
    if (!reports?.vehicle) return false;
    await publish(buildWidgetSnapshot(reports, { lang, t, now: stamp }));
    return true;
  }

  /** One rebuild at a time; a write landing mid-flight re-triggers after it settles. */
  function refreshOnce(): Promise<boolean> {
    if (inFlight) return inFlight;
    const run = refresh()
      .then((done) => {
        periodMs = done ? deps.periodMs ?? DEFAULT_PERIOD_MS : Math.min(periodMs * 2, MAX_PERIOD_MS);
        return done;
      })
      .catch((err) => {
        periodMs = Math.min(periodMs * 2, MAX_PERIOD_MS);
        report(err instanceof Error ? err.message : String(err));
        return false;
      })
      .finally(() => {
        inFlight = null;
        if (running) schedulePeriod();
      });
    inFlight = run;
    return run;
  }

  function schedulePeriod(): void {
    periodOff?.();
    periodOff = setTimer(() => { void refreshOnce(); }, periodMs);
  }

  function scheduleSoon(): void {
    if (!debounced) {
      debounced = setTimer(() => {
        debounced = null;
        void refreshOnce();
      }, debounceMs);
    }
  }

  function start(): () => void {
    if (running || !deps.publisher.available()) return () => {};
    running = true;
    const offWrite = addWriteListener(scheduleSoon);
    const offLang = observeLanguage(scheduleSoon);
    void refreshOnce();
    return () => {
      running = false;
      offWrite();
      offLang();
      periodOff?.();
      periodOff = null;
      if (debounced) {
        debounced();
        debounced = null;
      }
    };
  }

  return { refresh: refreshOnce, start };
}

/** The real publisher: the Java plugin added with the widget (absent on web). */
interface CarBookWidgetNative {
  update(snapshot: WidgetSnapshot): Promise<{ published: boolean; bytes: number }>;
  clear(): Promise<void>;
}

let nativePlugin: CarBookWidgetNative | null = null;

function native(): CarBookWidgetNative {
  if (!nativePlugin) nativePlugin = registerPlugin<CarBookWidgetNative>(PLUGIN_NAME);
  return nativePlugin;
}

export function createNativePublisher(): WidgetPublisher {
  return {
    available() {
      try {
        return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable(PLUGIN_NAME);
      } catch {
        return false;
      }
    },
    async publish(snapshot) {
      await native().update(snapshot);
    },
  };
}
