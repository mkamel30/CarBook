import { describe, it, expect } from 'vitest';
import { buildTimeline, fuelEntry, serviceEntry } from '@/services/timeline';
import { formatMonth, monthKeyOf } from '@/services/dates';

const fuel = (id: string, fillDate: string, odometer: number, extra: Record<string, unknown> = {}) =>
  fuelEntry({ id, fillDate, odometer, totalCost: 100, liters: 40, pricePerLiter: 20, ...extra });
const service = (id: string, serviceDate: string, odometer: number, extra: Record<string, unknown> = {}) =>
  serviceEntry({ id, serviceDate, odometer, title: 'تغيير زيت', totalCost: 500, ...extra });

describe('timeline month grouping', () => {
  it('buckets entries newest-first by calendar month', () => {
    const groups = buildTimeline([
      fuel('f1', '2026-10-15', 220000),
      fuel('f2', '2026-11-20', 220480),
      service('m1', '2026-12-11', 220923),
      fuel('f3', '2026-12-13', 221000),
    ]);
    expect(groups.map((g) => g.monthKey)).toEqual(['2026-12', '2026-11', '2026-10']);
    expect(groups[0].entries.map((e) => e.id)).toEqual(['f3', 'm1']);
  });

  it('orders same-date entries by odometer descending', () => {
    const groups = buildTimeline([
      fuel('a', '2026-12-11', 220000),
      service('b', '2026-12-11', 220500),
    ]);
    expect(groups[0].entries.map((e) => e.id)).toEqual(['b', 'a']);
  });

  it('sorts unsorted input instead of trusting array order', () => {
    const groups = buildTimeline([
      service('m', '2026-12-11', 220923),
      fuel('f1', '2026-10-15', 220000),
      fuel('f2', '2026-11-20', 220480),
    ]);
    expect(groups.map((g) => g.monthKey)).toEqual(['2026-12', '2026-11', '2026-10']);
  });

  it('measures distance since the next older reading only when it moves forward', () => {
    const groups = buildTimeline([
      fuel('new', '2026-12-13', 221000),
      fuel('mid', '2026-11-20', 220480),
      fuel('old', '2026-10-15', 220000),
    ]);
    const [n, m, o] = groups.flatMap((g) => g.entries);
    expect(n.kmSincePrev).toBe(520);
    expect(m.kmSincePrev).toBe(480);
    expect(o.kmSincePrev).toBeNull();
  });

  it('reports null instead of a fabricated distance for equal or missing odometers', () => {
    const groups = buildTimeline([
      fuel('a', '2026-12-13', 220480),
      fuel('b', '2026-11-20', 220480),
      fuelEntry({ id: 'c', fillDate: '2026-10-15', totalCost: 0 }),
    ]);
    const entries = groups.flatMap((g) => g.entries);
    expect(entries.find((e) => e.id === 'a')!.kmSincePrev).toBeNull();
    expect(entries.find((e) => e.id === 'b')!.kmSincePrev).toBeNull();
    expect(entries.find((e) => e.id === 'c')!.odometer).toBeNull();
  });

  it('keeps a filtered fuel-only view and a service-only view in one grammar', () => {
    const all = [fuel('f1', '2026-12-13', 221000), service('m1', '2026-12-11', 220923)];
    expect(buildTimeline(all.filter((e) => e.kind === 'fuel')).map((e) => e.entries[0].kind)).toEqual(['fuel']);
    expect(buildTimeline(all.filter((e) => e.kind === 'service')).map((e) => e.entries[0].kind)).toEqual(['service']);
  });

  it('returns no groups for no entries', () => {
    expect(buildTimeline([])).toEqual([]);
  });
});

describe('timeline month headers', () => {
  it('derives the bucket key from the calendar date', () => {
    expect(monthKeyOf('2026-12-11')).toBe('2026-12');
    expect(monthKeyOf('')).toBe('');
    expect(monthKeyOf(null)).toBe('');
  });

  it('renders a localized month header per language', () => {
    expect(formatMonth('2026-12-11', 'en')).toContain('December');
    expect(formatMonth('2026-12-11', 'ar')).toContain('٢٠٢٦');
    expect(formatMonth('2026-12-11', 'pl')).toContain('grudzień');
    expect(formatMonth('', 'en')).toBe('');
  });
});
