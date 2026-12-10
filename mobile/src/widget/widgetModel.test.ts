import { describe, expect, it } from 'vitest';
import { evaluateMaintenanceStatus } from '@app/services/calculator';
import { DICTIONARIES } from '@app/i18n/config';
import { translate } from '@app/i18n/resolve';
import {
  buildWidgetSnapshot,
  emptyWidgetSnapshot,
  pickUrgentSchedule,
  rankSchedules,
  widgetDueText,
  type WidgetSnapshot,
} from './widgetModel';

/** Real dictionaries, fixed language — the widget must speak what the app speaks. */
function tester(lang: string) {
  return (key: string, vars?: Record<string, string | number>, count?: number) =>
    translate(DICTIONARIES, lang, key, vars, count);
}

const NOW = Date.parse('2026-12-10T09:00:00.000Z');
const ODOMETER = 142300;

/**
 * Schedules are evaluated by the app's own calculator, never hand-written
 * statuses, so a fixture cannot drift from what /api/reports really returns.
 */
function evald(fields: Record<string, unknown>, odometer = ODOMETER) {
  const schedule = {
    id: 's1',
    vehicleId: 'v1',
    itemCode: 'engine_oil',
    titleAr: 'تغيير زيت المحرك',
    titleEn: 'Engine oil change',
    intervalKm: 5000,
    intervalMonths: null,
    lastDoneOdometer: 137300,
    lastDoneDate: null,
    ...fields,
  };
  return evaluateMaintenanceStatus(schedule as any, odometer, new Date(NOW));
}

function reports(over: Record<string, unknown> = {}) {
  return {
    vehicle: { id: 'v1', name: 'Tokad', make: 'Peugeot', model: '301', year: 2019, currentOdometer: ODOMETER },
    summary: { averageLitersPer100Km: 7.42, totalExpenses: 5100 },
    fuelLogs: [
      { fillDate: '2026-11-12', liters: 45.5, odometer: 140900 },
      { fillDate: '2026-09-01', liters: 40, odometer: 138200 },
    ],
    maintenanceLogs: [],
    schedules: [evald({})],
    ...over,
  };
}

function build(payload: any, lang = 'en'): WidgetSnapshot {
  return buildWidgetSnapshot(payload, { lang, t: tester(lang), now: NOW });
}

describe('widget snapshot model: next service', () => {
  it('renders an overdue km margin with the app wording', () => {
    const out = build(reports({ schedules: [evald({ lastDoneOdometer: 136100 })] }));
    expect(out.dueTitle).toBe('Engine oil change');
    expect(out.dueValue).toBe('Overdue by 1,200 km');
    expect(out.dueTone).toBe('overdue');
  });

  it('renders due-soon and upcoming km separately', () => {
    const soon = build(reports({ schedules: [evald({ lastDoneOdometer: 137800 })] }));
    expect(soon.dueValue).toBe('Due soon (500 km remaining)');
    expect(soon.dueTone).toBe('due_soon');
    const ok = build(reports({ schedules: [evald({ lastDoneOdometer: 140700 })] }));
    expect(ok.dueValue).toBe('in 3,400 km');
    expect(ok.dueTone).toBe('ok');
    expect(ok.dueDate).toBe('');
  });

  it('adds the calendar date when the item is bounded by one', () => {
    const out = build(reports({
      schedules: [evald({ lastDoneOdometer: 140700, lastDoneDate: '2026-11-01', intervalMonths: 2 })],
    }));
    expect(out.dueValue).toBe('in 3,400 km');
    expect(out.dueDate).toMatch(/^due .*2027$/);
  });

  it('falls back to the calendar wording when only a date is recorded', () => {
    const late = evald({ lastDoneOdometer: null, lastDoneDate: '2026-05-01', intervalMonths: 6 });
    expect(late.remainingKm).toBeNull();
    const out = build(reports({ schedules: [late] }));
    expect(out.dueValue).toBe('Overdue Service!');
    expect(out.dueTone).toBe('overdue');
    expect(out.dueDate).toMatch(/^due /);
  });

  it('says so when there is nothing to show', () => {
    expect(build(reports({ schedules: [] })).dueValue).toBe('No service scheduled');
    expect(build(reports({ schedules: [] })).dueTone).toBe('none');
    const unrecorded = evald({ lastDoneOdometer: null, lastDoneDate: null });
    expect(unrecorded.status).toBe('needs_record');
    const out = build(reports({ schedules: [unrecorded] }));
    expect(out.dueValue).toBe('Not recorded');
    expect(out.dueTone).toBe('none');
    expect(out.dueDate).toBe('');
  });

  it('ranks overdue first, then by the projected due day rather than raw km', () => {
    const overdue = evald({ id: 's-od', lastDoneOdometer: 136100 });
    const soonKm = evald({ id: 's-soon', lastDoneOdometer: 137800 });
    const healthy = evald({ id: 's-ok', lastDoneOdometer: 140700 });
    expect(overdue.status).toBe('overdue');
    const ranked = rankSchedules([healthy, soonKm, overdue], [], new Date(NOW));
    expect(ranked.map((r) => r.evaluation.schedule.id)).toEqual(['s-od', 's-soon', 's-ok']);
    expect(pickUrgentSchedule([healthy, soonKm, overdue], [], new Date(NOW))?.evaluation.schedule.id).toBe('s-od');

    // 1,500 km left driven hard comes before 900 km left of a parked car.
    const fast = evald({ id: 'fast', lastDoneOdometer: 138800 });
    const parked = evald({ id: 'parked', lastDoneOdometer: 140700, lastDoneDate: '2026-11-01', intervalMonths: 7 });
    const usage = [
      { odometer: 138000, date: '2026-12-01' },
      { odometer: 142300, date: '2026-12-10' },
    ];
    expect(pickUrgentSchedule([parked, fast], usage, new Date(NOW))?.evaluation.schedule.id).toBe('fast');
    expect(pickUrgentSchedule([], [], new Date(NOW))).toBeNull();
  });

  it('is stable: equal items keep the same headline across refreshes', () => {
    const a = evald({ id: 'a', lastDoneOdometer: 141800 });
    const b = evald({ id: 'b', lastDoneOdometer: 137800 });
    const first = rankSchedules([a, b], [], new Date(NOW)).map((r) => r.evaluation.schedule.id);
    const second = rankSchedules([b, a], [], new Date(NOW)).map((r) => r.evaluation.schedule.id);
    expect(first).toEqual(second);
  });
});

describe('widget snapshot model: numbers, language, absence', () => {
  it('carries odometer, average consumption and the newest fill', () => {
    const out = build(reports());
    expect(out.vehicle).toBe('Tokad');
    expect(out.odometerValue).toBe('142,300 km');
    expect(out.consumptionValue).toBe('7.4 L/100km');
    expect(out.fillValue).toBe('12 Nov 2026');
    expect(out.empty).toBe(false);
    expect(out.rtl).toBe(false);
    expect(out.updatedAt).toBe(NOW);
    expect(out.footer).toBe('updated 10 Dec 2026');
    expect(out.v).toBe(1);
  });

  it('keeps one short fact per metric column so nothing ellipsizes on a 3-cell card', () => {
    for (const lang of ['en', 'ar', 'pl']) {
      const out = build(reports(), lang);
      for (const value of [out.odometerValue, out.consumptionValue, out.fillValue]) {
        expect(value).not.toContain('·');
        expect(value.length).toBeLessThanOrEqual(14);
      }
    }
  });

  it('leaves a row empty instead of showing zero', () => {
    const out = build(reports({ summary: { averageLitersPer100Km: null }, fuelLogs: [] }));
    expect(out.consumptionValue).toBe('');
    expect(out.fillValue).toBe('');
    expect(out.vehicle).toBe('Tokad');
    const noOdo = build(reports({ vehicle: { id: 'v1', name: 'Tokad', currentOdometer: null } }));
    expect(noOdo.odometerValue).toBe('');
    // A missing odometer baseline must not read as "0 km".
    const noBaseline = build(reports({ schedules: [evald({ lastDoneOdometer: null })] }));
    expect(noBaseline.dueValue).toBe('Not recorded');
  });

  it('names a vehicle from make, model and year when the owner left the name blank', () => {
    const out = build(reports({ vehicle: { id: 'v1', name: '  ', make: 'Peugeot', model: '301', year: 2019 } }));
    expect(out.vehicle).toBe('Peugeot 301 (2019)');
    const noYear = build(reports({ vehicle: { id: 'v1', name: '', make: 'Peugeot', model: '301' } }));
    expect(noYear.vehicle).toBe('Peugeot 301');
    const unnamed = build(reports({ vehicle: { id: 'v1', name: null, make: null, model: null, year: null } }));
    expect(unnamed.vehicle).toBe('');
  });

  it('switches language and direction with the app', () => {
    const ar = build(reports(), 'ar');
    expect(ar.rtl).toBe(true);
    expect(ar.dueLabel).toBe('الصيانة القادمة');
    expect(ar.dueTitle).toBe('تغيير زيت المحرك');
    expect(ar.dueValue).toContain('كم');
    expect(ar.consumptionLabel).toBe('متوسط الاستهلاك');
    expect(ar.fillLabel).toBe('آخر تفويلة');
    expect(ar.odometerValue).toContain('كم');
    const pl = build(reports(), 'pl');
    expect(pl.rtl).toBe(false);
    expect(pl.dueLabel).toBe('Następny serwis');
    expect(pl.odometerValue).toContain('km');
  });

  it('collapses to the empty state without a vehicle', () => {
    const out = build(null);
    expect(out.empty).toBe(true);
    expect(out.vehicle).toBe('');
    expect(out.footer).toBe('No vehicles added yet');
    expect(out.brand).toBe('CarBook');
    const empty = emptyWidgetSnapshot({ lang: 'ar', t: tester('ar'), now: NOW });
    expect(empty.empty).toBe(true);
    expect(empty.rtl).toBe(true);
    expect(empty.footer).toBe('لا توجد سيارات بعد');
  });

  it('keeps an untitled item from headlining the widget', () => {
    const titleless = evald({ titleAr: '', titleEn: '' });
    const out = build(reports({ schedules: [titleless] }));
    expect(out.dueTitle).toBe('');
    expect(out.dueValue).toBe('No service scheduled');
    expect(out.dueDate).toBe('');
    expect(out.dueTone).toBe('none');
  });

  it('ignores malformed rows instead of throwing', () => {
    const out = build(reports({
      schedules: [null, { status: 'ok' }, { schedule: {}, status: 'weird' }, evald({})],
      fuelLogs: [null, { fillDate: '' }, { fillDate: 'not-a-date', liters: 40 }],
      summary: null,
    }));
    expect(out.dueTitle).toBe('Engine oil change');
    expect(out.fillValue).toBe('');
    expect(out.consumptionValue).toBe('');
    // Junk must not hide the one readable date in the same list.
    const mixed = build(reports({ fuelLogs: [{ fillDate: 'not-a-date' }, { fillDate: '2026-11-12' }] }));
    expect(mixed.fillValue).toBe('12 Nov 2026');
  });

  it('is JSON-safe for the native hand-off', () => {
    const out = build(reports());
    expect(JSON.parse(JSON.stringify(out))).toEqual(out);
    expect(JSON.stringify(out).length).toBeLessThan(900);
  });
});

describe('widgetDueText unit surface', () => {
  it('handles a missing evaluation', () => {
    expect(widgetDueText(null, tester('en'), String)).toEqual({
      value: 'No service scheduled',
      tone: 'none',
    });
  });
});
