import { describe, expect, it } from 'vitest';
import { createWidgetSync, type WidgetPublisher } from './widgetSync';
import type { WidgetSnapshot } from './widgetModel';
import type { FetchHandler } from '../offline/fetchBridge';

const NOW = Date.parse('2026-12-10T09:00:00.000Z');

/**
 * The payload, not a Response: a Response body is a single-use stream, and every
 * read here has to look like a fresh fetch.
 */
function envelope(data: unknown): string {
  return JSON.stringify({ success: true, data });
}

interface Harness {
  calls: string[];
  published: WidgetSnapshot[];
  errors: string[];
  timers: Array<{ cb: () => void; ms: number }>;
  writes: Array<() => void>;
  langs: Array<() => void>;
  sync: ReturnType<typeof createWidgetSync>;
  fireTimers: () => Promise<void>;
  publisherAvailable: () => boolean;
}

function harness(options: {
  routes?: Record<string, string>;
  available?: boolean;
  publishFails?: boolean;
  lang?: string;
} = {}): Harness {
  const routes = options.routes ?? {
    '/api/vehicles': envelope([
      { id: 'v1', name: 'Tokad', make: 'Peugeot', model: '301', year: 2019, currentOdometer: 142300 },
    ]),
    '/api/reports?vehicleId=v1': envelope({
      vehicle: { id: 'v1', name: 'Tokad', currentOdometer: 142300 },
      summary: { averageLitersPer100Km: 7.4 },
      fuelLogs: [{ fillDate: '2026-11-12', liters: 45, odometer: 142300 }],
      maintenanceLogs: [],
      schedules: [
        {
          schedule: {
            id: 's1', itemCode: 'engine_oil', titleAr: 'زيت', titleEn: 'Engine oil',
            intervalKm: 5000, intervalMonths: null, lastDoneOdometer: 136100, lastDoneDate: null,
          },
          remainingKm: -1200,
          remainingDays: null,
          status: 'overdue',
        },
      ],
    }),
  };
  const calls: string[] = [];
  const published: WidgetSnapshot[] = [];
  const errors: string[] = [];
  const timers: Array<{ cb: () => void; ms: number }> = [];
  const writes: Array<() => void> = [];
  const langs: Array<() => void> = [];

  const bridge: FetchHandler = async (input) => {
    const url = String(input);
    calls.push(url);
    const canned = routes[url];
    if (canned === undefined) {
      return new Response(JSON.stringify({ success: false, error: 'nope' }), { status: 500 });
    }
    return new Response(canned, { headers: { 'Content-Type': 'application/json' } });
  };

  let available = options.available !== false;
  const publisher: WidgetPublisher = {
    available: () => available,
    publish: async (snapshot) => {
      if (options.publishFails) throw new Error('plugin gone');
      published.push(snapshot);
    },
  };

  const sync = createWidgetSync({
    bridge,
    publisher,
    lang: () => options.lang ?? 'en',
    now: () => NOW,
    debounceMs: 800,
    onError: (m) => errors.push(m),
    setTimer: (cb, ms) => {
      const timer = { cb, ms };
      timers.push(timer);
      return () => {
        const i = timers.indexOf(timer);
        if (i >= 0) timers.splice(i, 1);
      };
    },
    addWriteListener: (cb) => {
      writes.push(cb);
      return () => {
        const i = writes.indexOf(cb);
        if (i >= 0) writes.splice(i, 1);
      };
    },
    observeLanguage: (cb) => {
      langs.push(cb);
      return () => {
        const i = langs.indexOf(cb);
        if (i >= 0) langs.splice(i, 1);
      };
    },
  });

  return {
    calls,
    published,
    errors,
    timers,
    writes,
    langs,
    sync,
    publisherAvailable: () => available,
    fireTimers: async () => {
      const pending = [...timers];
      for (const t of pending) t.cb();
      await new Promise((r) => setTimeout(r, 0));
    },
  };
}

const flush = async () => {
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
};

describe('widget sync: reads through the app bridge', () => {
  it('publishes the rendered snapshot for the first vehicle', async () => {
    const h = harness();
    expect(await h.sync.refresh()).toBe(true);
    expect(h.calls).toEqual(['/api/vehicles', '/api/reports?vehicleId=v1']);
    expect(h.published).toHaveLength(1);
    const snap = h.published[0];
    expect(snap.empty).toBe(false);
    expect(snap.vehicle).toBe('Tokad');
    expect(snap.dueTitle).toBe('Engine oil');
    expect(snap.dueValue).toBe('Overdue by 1,200 km');
    expect(snap.dueTone).toBe('overdue');
    expect(snap.updatedAt).toBe(NOW);
    expect(snap.rtl).toBe(false);
  });

  it('publishes the empty state when the car list is empty', async () => {
    const h = harness({ routes: { '/api/vehicles': envelope([]) } });
    expect(await h.sync.refresh()).toBe(true);
    expect(h.calls).toEqual(['/api/vehicles']);
    expect(h.published[0].empty).toBe(true);
    expect(h.published[0].footer).toBe('No vehicles added yet');
  });

  it('leaves the card alone when the reports read fails', async () => {
    const h = harness({ routes: { '/api/vehicles': envelope([{ id: 'v9', name: 'Ghost' }]) } });
    expect(await h.sync.refresh()).toBe(false);
    expect(h.calls).toEqual(['/api/vehicles', '/api/reports?vehicleId=v9']);
    // Blanketing a correct card because one read went wrong would be worse than stale.
    expect(h.published).toEqual([]);
  });

  it('treats a failed vehicle read as unknown, not as an empty garage', async () => {
    const h = harness({ routes: {} });
    expect(await h.sync.refresh()).toBe(false);
    expect(h.calls).toEqual(['/api/vehicles']);
    expect(h.published).toEqual([]);
  });

  it('skips malformed list entries and url-encodes the id', async () => {
    const h = harness({
      routes: {
        '/api/vehicles': envelope([null, { name: 'no id' }, { id: 'a b/c', name: 'Odd' }]),
        '/api/reports?vehicleId=a%20b%2Fc': envelope({
          vehicle: { id: 'a b/c', name: 'Odd', currentOdometer: 10 },
          summary: {},
          fuelLogs: [],
          schedules: [],
        }),
      },
    });
    await h.sync.refresh();
    expect(h.calls[1]).toBe('/api/reports?vehicleId=a%20b%2Fc');
    expect(h.published[0].vehicle).toBe('Odd');
    expect(h.published[0].dueValue).toBe('No service scheduled');
  });

  it('localizes with the language the app is showing', async () => {
    const h = harness({ lang: 'ar' });
    await h.sync.refresh();
    expect(h.published[0].rtl).toBe(true);
    expect(h.published[0].dueLabel).toBe('الصيانة القادمة');
  });
});

describe('widget sync: triggers and failure states', () => {
  it('stays completely off when there is no native publisher', async () => {
    const h = harness({ available: false });
    expect(await h.sync.refresh()).toBe(false);
    expect(h.calls).toEqual([]);
    const stop = h.sync.start();
    expect(h.writes).toHaveLength(0);
    expect(typeof stop).toBe('function');
    stop();
  });

  it('refreshes once on start, then batches writes into one update', async () => {
    const h = harness();
    h.sync.start();
    await flush();
    expect(h.published).toHaveLength(1);
    expect(h.writes).toHaveLength(1);

    h.writes[0]();
    h.writes[0]();
    h.writes[0]();
    expect(h.published).toHaveLength(1);
    expect(h.timers.some((t) => t.ms === 800)).toBe(true);

    await h.fireTimers();
    expect(h.published).toHaveLength(2);
  });

  it('re-renders when the app language changes', async () => {
    const h = harness();
    h.sync.start();
    await flush();
    expect(h.langs).toHaveLength(1);
    h.langs[0]();
    await h.fireTimers();
    expect(h.published).toHaveLength(2);
  });

  it('detaches every trigger on stop', async () => {
    const h = harness();
    const stop = h.sync.start();
    await flush();
    stop();
    expect(h.writes).toHaveLength(0);
    expect(h.langs).toHaveLength(0);
    expect(h.timers).toHaveLength(0);
    const before = h.published.length;
    await h.sync.refresh();
    expect(h.published.length).toBe(before + 1);
  });

  it('reports a publish failure instead of swallowing it', async () => {
    const h = harness({ publishFails: true });
    expect(await h.sync.refresh()).toBe(false);
    expect(h.errors).toEqual(['plugin gone']);
    expect(h.published).toEqual([]);
  });

  it('keeps scheduling after a failure with a longer wait', async () => {
    const h = harness({ publishFails: true });
    h.sync.start();
    await flush();
    expect(h.timers.length).toBe(1);
    expect(h.timers[0].ms).toBeGreaterThan(15 * 60_000);
  });

  it('never runs two reads at once for a burst of triggers', async () => {
    const h = harness();
    const first = h.sync.refresh();
    const second = h.sync.refresh();
    expect(first).toBe(second);
    expect(await Promise.all([first, second])).toEqual([true, true]);
    expect(h.published).toHaveLength(1);
  });
});
