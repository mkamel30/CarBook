import { describe, it, expect } from 'vitest';
import {
  assembleBackupDocument,
  deriveUuid,
  isFuelioReminderOnly,
  parseCsvLine,
  parseFuelioCsv,
  planFuelioCosts,
  planFuelioFuel,
  readFuelioCostRows,
  readFuelioFuelRows,
} from '@/services/fuelioImport';

const FUEL_HEADER = 'Data,Odo (km),Fuel (litres),Full,Price (optional),l/100km (optional),latitude (optional),longitude (optional),City (optional),Notes (optional),Missed,TankNumber,FuelType,VolumePrice,StationID (optional),ExcludeDistance,UniqueId,TankCalc,Weather,guid,lastupdated';
const COST_HEADER = 'CostTitle,Date,Odo,CostTypeID,Notes,Cost,flag,idR,read,RemindOdo,RemindDate,isTemplate,RepeatOdo,RepeatMonths,isIncome,UniqueId,guid,lastupdated';

function q(v: string): string {
  return /[",]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

function fuelLine(cells: Partial<Record<string, string>>): string {
  const base: Record<string, string> = {
    Data: '2025-01-02 16:57', 'Odo (km)': '180876', 'Fuel (litres)': '22.951', Full: '1',
    'Price (optional)': '350', 'l/100km (optional)': '', 'latitude (optional)': '',
    'longitude (optional)': '', 'City (optional)': '', 'Notes (optional)': '', Missed: '0',
    TankNumber: '1', FuelType: '107', VolumePrice: '15.25', 'StationID (optional)': '',
    ExcludeDistance: '0', UniqueId: '1', TankCalc: '0.0', Weather: '', guid: 'g1', lastupdated: '0',
  };
  Object.assign(base, cells);
  return FUEL_HEADER.split(',').map((h) => q(base[h] ?? '')).join(',');
}

function costLine(cells: Partial<Record<string, string>>): string {
  const base: Record<string, string> = {
    CostTitle: 'oil change', Date: '2025-02-11 16:45', Odo: '183777', CostTypeID: '1',
    Notes: '', Cost: '1975.0', flag: '0', idR: '0', read: '1', RemindOdo: '0',
    RemindDate: '2011-01-01', isTemplate: '0', RepeatOdo: '0', RepeatMonths: '0',
    isIncome: '0', UniqueId: '1', guid: 'c1', lastupdated: '0',
  };
  Object.assign(base, cells);
  return COST_HEADER.split(',').map((h) => q(base[h] ?? '')).join(',');
}

function csv(fuelRows: string[], costRows: string[] = []): string {
  return [
    '## Vehicle', 'Name,Description,Make', '"My Chevy","Chevrolet Optra",Chevrolet', '',
    '## Log', FUEL_HEADER, ...fuelRows, '',
    '## Costs', COST_HEADER, ...costRows,
  ].join('\r\n');
}

describe('parseCsvLine', () => {
  it('keeps commas and quotes inside a quoted field', () => {
    expect(parseCsvLine('a,"b,c","say ""hi""",d')).toEqual(['a', 'b,c', 'say "hi"', 'd']);
  });
  it('returns one cell for an unquoted line', () => {
    expect(parseCsvLine('## Vehicle')).toEqual(['## Vehicle']);
  });
});

describe('parseFuelioCsv', () => {
  const sections = parseFuelioCsv(csv([fuelLine({})], [costLine({})]));

  it('keys sections by name and zips the header onto each row', () => {
    expect(Object.keys(sections)).toEqual(['Vehicle', 'Log', 'Costs']);
    expect(sections.Log.rows).toHaveLength(1);
    expect(sections.Log.rows[0]['Odo (km)']).toBe('180876');
    expect(sections.Vehicle.rows[0].Name).toBe('My Chevy');
  });

  it('ignores rows before the first section marker', () => {
    expect(parseFuelioCsv('junk,line\n## Log\n' + FUEL_HEADER).Log.rows).toEqual([]);
  });
});

describe('readFuelioFuelRows', () => {
  it('drops rows the domain schema would reject instead of importing zeros', () => {
    const rows = readFuelioFuelRows(parseFuelioCsv(csv([
      fuelLine({ guid: 'ok' }),
      fuelLine({ 'Fuel (litres)': '0', guid: 'nolitres' }),
      fuelLine({ VolumePrice: '', guid: 'noprice' }),
      fuelLine({ 'Odo (km)': 'x', guid: 'noodo' }),
    ])).Log.rows);
    expect(rows.map((r) => r.guid)).toEqual(['ok']);
  });

  it('splits the date from the time and keeps the time for created_at', () => {
    const [row] = readFuelioFuelRows(parseFuelioCsv(csv([fuelLine({})])).Log.rows);
    expect(row.date).toBe('2025-01-02');
    expect(row.dateTime).toBe('2025-01-02 16:57');
    expect(row.fullTank).toBe(true);
  });
});

describe('readFuelioCostRows', () => {
  it('drops income rows, which have no place in a maintenance log', () => {
    const rows = readFuelioCostRows(parseFuelioCsv(csv([], [
      costLine({ guid: 'a' }), costLine({ guid: 'b', isIncome: '1' }),
    ])).Costs.rows);
    expect(rows.map((r) => r.guid)).toEqual(['a']);
  });
});

describe('deriveUuid', () => {
  it('is stable per seed and shaped like a uuid', () => {
    const a = deriveUuid('fuel:g1');
    expect(a).toBe(deriveUuid('fuel:g1'));
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
  it('does not collide across a realistic import', () => {
    const ids = new Set(Array.from({ length: 500 }, (_, i) => deriveUuid(`fuel:g${i}`)));
    expect(ids.size).toBe(500);
  });
});

describe('planFuelioFuel', () => {
  const rows = readFuelioFuelRows(parseFuelioCsv(csv([
    fuelLine({ guid: 'f1' }),
    fuelLine({ guid: 'f2', Data: '2025-01-06 16:29', 'Odo (km)': '181297', 'Fuel (litres)': '22.87', 'Price (optional)': '348.77' }),
    fuelLine({ guid: 'f3', Data: '2025-01-06 16:27', 'Odo (km)': '181374', 'Fuel (litres)': '19.14', 'Price (optional)': '291.89' }),
    fuelLine({ guid: 'f4', Data: '2025-01-14 16:30', 'Odo (km)': '181633', 'Fuel (litres)': '25.18', 'Price (optional)': '384' }),
  ])).Log.rows);

  it('skips readings CarBook already holds', () => {
    const plan = planFuelioFuel(rows, { vehicleId: 'v1', existingOdometers: [181297] });
    expect(plan.rows.map((r) => r.odometer)).toEqual([180876, 181374, 181633]);
    expect(plan.skippedDuplicates).toEqual([{ date: '2025-01-06', odometer: 181297 }]);
  });

  it('labels the octane in notes the way the owner already writes it', () => {
    const plan = planFuelioFuel(rows, { vehicleId: 'v1' });
    expect(plan.rows[0].notes).toBe('بنزين 92');
    expect(plan.unmappedFuelTypes).toEqual([]);
  });

  it('reports a FuelType the octane table does not know instead of guessing', () => {
    const plan = planFuelioFuel(rows, { vehicleId: 'v1', octaneLabels: { '107': 'بنزين 92' } });
    expect(plan.rows[0].notes).toBe('بنزين 92');
    const unknown = planFuelioFuel(
      readFuelioFuelRows(parseFuelioCsv(csv([fuelLine({ FuelType: '999' })])).Log.rows),
      { vehicleId: 'v1' },
    );
    expect(unknown.unmappedFuelTypes).toEqual(['999']);
    expect(unknown.rows[0].notes).toBeNull();
  });

  it('opens an impossible 77 km full-tank window so the leg stops reporting 24.86 L/100km', () => {
    const plan = planFuelioFuel(rows, { vehicleId: 'v1' });
    expect(plan.demotedToPartial).toEqual([{ date: '2025-01-06', odometer: 181374, litersPer100Km: 24.86 }]);
    const byOdo = Object.fromEntries(plan.rows.map((r) => [r.odometer, r]));
    expect(byOdo[180876].is_full_tank).toBe(1);
    expect(byOdo[181374].is_full_tank).toBe(0);
    // litres and money survive the demotion untouched
    expect(Number(byOdo[181374].liters)).toBe(19.14);
    expect(Number(byOdo[181374].total_cost)).toBe(291.89);
  });

  it('leaves a plausible short window alone', () => {
    const plan = planFuelioFuel(readFuelioFuelRows(parseFuelioCsv(csv([
      fuelLine({ guid: 'a', 'Odo (km)': '180876', 'Fuel (litres)': '22.951' }),
      fuelLine({ guid: 'b', Data: '2025-01-20 12:00', 'Odo (km)': '181633', 'Fuel (litres)': '25.18' }),
    ])).Log.rows), { vehicleId: 'v1' });
    expect(plan.demotedToPartial).toEqual([]);
    expect(plan.rows.map((r) => r.is_full_tank)).toEqual([1, 1]);
  });

  it('sums what the import will add to the reports', () => {
    const plan = planFuelioFuel(rows, { vehicleId: 'v1' });
    expect(plan.liters).toBeCloseTo(90.14, 2);
    expect(plan.totalCost).toBeCloseTo(1374.66, 2);
  });

  it('carries the source timestamp into created_at so the history keeps its order', () => {
    const plan = planFuelioFuel(rows, { vehicleId: 'v1' });
    expect(plan.rows[0].created_at).toBe('2025-01-02T16:57:00.000Z');
  });
});

describe('isFuelioReminderOnly', () => {
  it('is true only for a row with no odometer, no cost and a future reading', () => {
    expect(isFuelioReminderOnly(readFuelioCostRows(parseFuelioCsv(csv([], [
      costLine({ Odo: '0', Cost: '0.0', RemindOdo: '243820', RepeatOdo: '40000' }),
    ])).Costs.rows)[0])).toBe(true);
    expect(isFuelioReminderOnly(readFuelioCostRows(parseFuelioCsv(csv([], [
      costLine({ Odo: '183777', Cost: '1975.0', RemindOdo: '202000' }),
    ])).Costs.rows)[0])).toBe(false);
  });
});

describe('planFuelioCosts', () => {
  const source = readFuelioCostRows(parseFuelioCsv(csv([], [
    costLine({ guid: 'oil1', CostTitle: 'oil changing', Cost: '1975.0', Odo: '183777', Date: '2025-02-11 16:45', RemindOdo: '202000' }),
    costLine({ guid: 'belts', CostTitle: 'change belts', Cost: '0.0', Odo: '0', Date: '2025-07-29 17:23', CostTypeID: '2', RemindOdo: '243820', RepeatOdo: '40000', Notes: '' }),
    costLine({ guid: 'gears', CostTitle: "gears oil change, car's control ECU", Cost: '6600.0', Odo: '207635', Date: '2026-05-08 21:55', Notes: '' }),
  ])).Costs.rows);

  it('keeps reminders out of the cost history and exposes the implied baseline', () => {
    const plan = planFuelioCosts(source, { vehicleId: 'v1' });
    expect(plan.rows.map((r) => r.title)).toEqual(['oil changing', "gears oil change, car's control ECU"]);
    expect(plan.reminders).toEqual([
      { title: 'change belts', remindOdometer: 243820, repeatOdometer: 40000, impliedDoneOdometer: 203820 },
    ]);
  });

  it('skips a visit CarBook already logged on the same date', () => {
    const plan = planFuelioCosts(source, {
      vehicleId: 'v1',
      existingLogs: [{ date: '2026-05-08', odometer: 207635, title: 'تغيير زيت الفتيس' }],
    });
    expect(plan.rows.map((r) => r.odometer)).toEqual([183777]);
    expect(plan.skippedDuplicates[0].reason).toContain('تغيير زيت الفتيس');
  });

  it('skips a visit whose odometer lands within the tolerance even on another date', () => {
    const plan = planFuelioCosts(source, {
      vehicleId: 'v1',
      existingLogs: [{ date: '2026-05-11', odometer: 207560, title: 'تغيير زيت الفتيس' }],
    });
    expect(plan.rows.map((r) => r.odometer)).toEqual([183777]);
  });

  it('imports an adjudicated row that clashes with an existing log only when forced', () => {
    const base = { vehicleId: 'v1', existingLogs: [{ date: '2026-05-08', odometer: 207635, title: 'x' }] };
    expect(planFuelioCosts(source, {
      ...base,
      overrides: [{ guid: 'gears', date: '2026-05-08', odometer: 207635, cost: 6600 }],
    }).rows.map((r) => r.odometer)).toEqual([183777]);
    const forced = planFuelioCosts(source, {
      ...base,
      overrides: [{ guid: 'gears', date: '2026-05-08', odometer: 207635, cost: 6600, force: true }],
    });
    expect(forced.rows.map((r) => r.odometer)).toContain(207635);
  });

  it('accepts a hand-adjudicated odometer and price for a reminder row', () => {
    const plan = planFuelioCosts(source, {
      vehicleId: 'v1',
      overrides: [{ guid: 'belts', date: '2025-07-29', odometer: 192918, cost: 0, title: 'تغيير سيور' }],
    });
    const belts = plan.rows.find((r) => r.title === 'تغيير سيور');
    expect(belts).toBeTruthy();
    expect(belts!.odometer).toBe(192918);
    expect(belts!.service_date).toBe('2025-07-29');
    expect(belts!.total_cost).toBe(0);
    expect(belts!.service_type).toBe('repair');
    expect(String(belts!.notes)).toContain('لم تُسجَّل التكلفة في Fuelio');
    expect(String(belts!.notes)).toContain('مستنتجان من سجل Fuelio');
    expect(plan.reminders).toEqual([]);
  });

  it('derives oil_change from the title and keeps the reminder target as next due', () => {
    const plan = planFuelioCosts(source, { vehicleId: 'v1' });
    expect(plan.rows.map((r) => r.service_type)).toEqual(['oil_change', 'oil_change']);
    const gears = plan.rows.find((r) => r.service_date === '2026-05-08');
    expect(gears!.next_due_odometer).toBeNull();
    expect(gears!.next_due_date).toBeNull();
    const oil = plan.rows.find((r) => r.service_date === '2025-02-11');
    expect(oil!.next_due_odometer).toBe(202000);
  });

  it('drops a reminder reading that already sits behind the car', () => {
    const plan = planFuelioCosts(readFuelioCostRows(parseFuelioCsv(csv([], [
      costLine({ guid: 'past', CostTitle: 'بوچيهات', Odo: '192918', Cost: '0.0', RemindOdo: '192000', RemindDate: '2011-01-01' }),
    ])).Costs.rows), {
      vehicleId: 'v1',
      overrides: [{ guid: 'past', date: '2025-07-29', odometer: 192918, cost: 0 }],
    });
    expect(plan.rows[0].next_due_odometer).toBeNull();
    expect(plan.rows[0].next_due_date).toBeNull();
  });

  it('keeps a source title untouched when an override only renames it', () => {
    const plan = planFuelioCosts(readFuelioCostRows(parseFuelioCsv(csv([], [
      costLine({ guid: 'rename', CostTitle: 'oil changing', Odo: '183777', Cost: '1975.0', RemindOdo: '202000' }),
    ])).Costs.rows), {
      vehicleId: 'v1',
      overrides: [{ guid: 'rename', date: '2025-02-11', odometer: 183777, cost: 1975, title: 'تغيير زيت' }],
    });
    expect(plan.rows[0].title).toBe('تغيير زيت');
    expect(plan.rows[0].notes).toBeNull();
  });

  it('maps a Fuelio cost category onto our service_type when told to', () => {
    const withCategory = planFuelioCosts(readFuelioCostRows(parseFuelioCsv(csv([], [
      costLine({ guid: 'z', CostTitle: 'alignment', CostTypeID: '2', Odo: '190000', Cost: '100' }),
    ])).Costs.rows), { vehicleId: 'v1', categoryToServiceType: { '2': 'tires' } });
    expect(withCategory.rows[0].service_type).toBe('tires');
  });

  it('refuses to invent an odometer it was not given', () => {
    const plan = planFuelioCosts(readFuelioCostRows(parseFuelioCsv(csv([], [
      costLine({ guid: 'bare', Odo: '0', Cost: '0.0', RemindOdo: '0' }),
    ])).Costs.rows), { vehicleId: 'v1' });
    expect(plan.rows).toEqual([]);
    expect(plan.needsReview[0].reason).toContain('no odometer');
  });
});

describe('assembleBackupDocument', () => {
  const doc = assembleBackupDocument({
    fuel: [{ id: deriveUuid('fuel:x'), vehicle_id: 'v1' }],
    logs: [{ id: deriveUuid('cost:x'), vehicle_id: 'v1' }],
    schedules: [{ id: deriveUuid('sch:x'), vehicle_id: 'v1' }],
    exportedAt: '2026-12-13T09:00:00.000Z',
  });

  it('is a document the device restore path recognises', () => {
    expect(doc.kind).toBe('carbook-backup');
    expect(doc.version).toBe(1);
    expect(doc.exportedAt).toBe('2026-12-13T09:00:00.000Z');
    expect(doc.counts).toEqual({ vehicles: 0, maintenance_schedules: 1, maintenance_logs: 1, fuel_logs: 1 });
    expect(Object.keys(doc.tables)).toEqual(['vehicles', 'maintenance_schedules', 'maintenance_logs', 'fuel_logs']);
  });
});
