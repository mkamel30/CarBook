// Fuelio CSV export -> CarBook backup document.
//
// Fuelio ships one CSV with `## Section` blocks (Vehicle, Log, CostCategories,
// Costs, FavStations, Category, Trips). Nothing here writes: the caller feeds the
// result to the existing backup-restore path, which marks rows dirty so they ride
// normal sync to the server.

export const FUELIO_SECTION_NAMES = [
  'Vehicle', 'Log', 'CostCategories', 'Costs', 'FavStations', 'Category', 'Trips',
] as const;

export type FuelioCell = Record<string, string>;
export type FuelioSections = Record<string, { header: string[]; rows: FuelioCell[] }>;

/** RFC4180: quoted fields, "" as an escaped quote, CRLF or LF terminators. */
export function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch !== '"') cur += ch;
      else if (line[i + 1] === '"') { cur += '"'; i++; }
      else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

export function parseFuelioCsv(text: string): FuelioSections {
  const sections: FuelioSections = {};
  let name: string | null = null;
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const cells = parseCsvLine(line);
    if (cells[0].startsWith('##')) {
      name = cells[0].slice(2).trim();
      sections[name] = { header: [], rows: [] };
      continue;
    }
    if (!name) continue;
    const section = sections[name];
    if (!section.header.length) { section.header = cells; continue; }
    const row: FuelioCell = {};
    cells.forEach((cell, i) => { row[section.header[i]] = cell; });
    section.rows.push(row);
  }
  return sections;
}

export type FuelioFuelRow = {
  date: string;
  dateTime: string;
  odometer: number;
  liters: number;
  pricePerLiter: number;
  totalCost: number;
  fullTank: boolean;
  fuelType: string;
  reportedConsumption: number | null;
  notes: string;
  guid: string;
};

/** `Data` is "YYYY-MM-DD HH:MM"; CarBook stores the date part only. */
export function readFuelioFuelRows(rows: FuelioCell[]): FuelioFuelRow[] {
  return rows.map((r) => ({
    dateTime: (r['Data'] || '').trim(),
    date: (r['Data'] || '').trim().slice(0, 10),
    odometer: Number(r['Odo (km)']),
    liters: Number(r['Fuel (litres)']),
    pricePerLiter: Number(r['VolumePrice']),
    totalCost: Number(r['Price (optional)']),
    fullTank: r['Full'] === '1',
    fuelType: (r['FuelType'] || '').trim(),
    reportedConsumption: r['l/100km (optional)'] ? Number(r['l/100km (optional)']) : null,
    notes: (r['Notes (optional)'] || '').trim(),
    guid: (r.guid || '').trim(),
  })).filter((r) => r.date && Number.isFinite(r.odometer) && r.odometer > 0
    && Number.isFinite(r.liters) && r.liters > 0
    && Number.isFinite(r.pricePerLiter) && r.pricePerLiter > 0
    && Number.isFinite(r.totalCost) && r.totalCost > 0);
}

export type FuelioCostRow = {
  title: string;
  date: string;
  odometer: number;
  costTypeId: string;
  cost: number;
  notes: string;
  remindOdometer: number;
  remindDate: string;
  isTemplate: boolean;
  repeatOdometer: number;
  repeatMonths: number;
  isIncome: boolean;
  guid: string;
};

export function readFuelioCostRows(rows: FuelioCell[]): FuelioCostRow[] {
  return rows.map((r) => ({
    title: (r.CostTitle || '').trim(),
    date: (r.Date || '').trim().slice(0, 10),
    odometer: Number(r.Odo) || 0,
    costTypeId: (r.CostTypeID || '').trim(),
    cost: Number(r.Cost) || 0,
    notes: (r.Notes || '').trim(),
    remindOdometer: Number(r.RemindOdo) || 0,
    remindDate: (r.RemindDate || '').trim().slice(0, 10),
    isTemplate: r.isTemplate === '1',
    repeatOdometer: Number(r.RepeatOdo) || 0,
    repeatMonths: Number(r.RepeatMonths) || 0,
    isIncome: r.isIncome === '1',
    guid: (r.guid || '').trim(),
  })).filter((r) => r.title && !r.isIncome);
}

// A "no reminder date" sentinel Fuelio writes instead of an empty date.
const FUELIO_EPOCH_SENTINEL = '2011-01-01';

/**
 * Fuelio keeps two kinds of rows in `## Costs`: a dated expense, and a bare
 * reminder written with no odometer and no cost. A reminder is intent, not
 * history, so it must not become a maintenance log.
 */
export function isFuelioReminderOnly(row: FuelioCostRow): boolean {
  return row.odometer === 0 && row.cost === 0 && row.remindOdometer > 0;
}

export type BackupRow = Record<string, unknown> & { id: string };

/**
 * Deterministic id from a seed: re-running an import for the same source row
 * produces the same row id, so the merge path sees it as already applied instead
 * of inserting a second copy.
 */
export function deriveUuid(seed: string): string {
  const words: number[] = [];
  for (let salt = 0; salt < 4; salt++) {
    let h = 0x811c9dc5 ^ (salt * 0x01000193);
    for (let i = 0; i < seed.length; i++) {
      h ^= seed.charCodeAt(i) + salt;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    words.push(h >>> 0);
  }
  const hex = words.map((w) => w.toString(16).padStart(8, '0')).join('');
  const v = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-`
    + `${((parseInt(hex.slice(16, 18), 16) & 0x3f) | 0x80).toString(16).padStart(2, '0')}${hex.slice(18, 20)}-`
    + hex.slice(20, 32);
  return v;
}

export const DEFAULT_OCTANE_LABELS: Record<string, string> = { '107': 'بنزين 92', '110': 'بنزين 95' };

/** Above this, a full-tank window that short is an odometer mistake, not driving. */
export const MAX_PLAUSIBLE_L_PER_100KM = 20;
export const MIN_WINDOW_KM = 150;

export type FuelPlanOptions = {
  vehicleId: string;
  existingOdometers?: number[];
  octaneLabels?: Record<string, string>;
  serviceTypeByCostTitle?: (row: FuelioCostRow) => string;
};

export type FuelLogPlan = {
  rows: BackupRow[];
  skippedDuplicates: Array<{ date: string; odometer: number }>;
  demotedToPartial: Array<{ date: string; odometer: number; litersPer100Km: number }>;
  unmappedFuelTypes: string[];
  liters: number;
  totalCost: number;
};

/**
 * Mirrors `enrichFuelMetrics`: only a full-tank fill closes a window, so a
 * physically impossible window is repaired by opening the next one instead of
 * trusting the source flag. Litres and money are never changed.
 */
export function planFuelioFuel(
  source: FuelioFuelRow[],
  options: FuelPlanOptions,
): FuelLogPlan {
  const labels = options.octaneLabels ?? DEFAULT_OCTANE_LABELS;
  const taken = new Set(options.existingOdometers ?? []);
  const ordered = [...source].sort((a, b) => a.odometer - b.odometer);

  const kept: FuelioFuelRow[] = [];
  const skippedDuplicates: FuelLogPlan['skippedDuplicates'] = [];
  for (const row of ordered) {
    if (taken.has(row.odometer)) { skippedDuplicates.push({ date: row.date, odometer: row.odometer }); continue; }
    kept.push(row);
  }

  const demoted: FuelLogPlan['demotedToPartial'] = [];
  const fullTank = kept.map((r) => r.fullTank);
  for (let i = 0; i < kept.length; i++) {
    if (!fullTank[i]) continue;
    let prev = -1;
    for (let j = i - 1; j >= 0; j--) if (fullTank[j]) { prev = j; break; }
    if (prev < 0) continue;
    const distance = kept[i].odometer - kept[prev].odometer;
    if (distance <= 0 || distance >= MIN_WINDOW_KM) continue;
    let liters = 0;
    for (let j = prev + 1; j <= i; j++) liters += kept[j].liters;
    const per100 = (liters / distance) * 100;
    if (per100 > MAX_PLAUSIBLE_L_PER_100KM) {
      fullTank[i] = false;
      demoted.push({ date: kept[i].date, odometer: kept[i].odometer, litersPer100Km: Number(per100.toFixed(2)) });
    }
  }

  const unmapped = new Set<string>();
  const rows: BackupRow[] = kept.map((row, i) => {
    const octane = labels[row.fuelType];
    if (!octane && row.fuelType) unmapped.add(row.fuelType);
    const notes = [row.notes, octane].filter(Boolean).join(' — ') || null;
    return {
      id: deriveUuid(`fuel:${row.guid || `${row.dateTime}:${row.odometer}`}`),
      vehicle_id: options.vehicleId,
      fill_date: row.date,
      odometer: Math.trunc(row.odometer),
      liters: row.liters,
      price_per_liter: row.pricePerLiter,
      total_cost: row.totalCost,
      is_full_tank: fullTank[i] ? 1 : 0,
      notes,
      created_at: toIsoUtc(row.dateTime),
    };
  });

  return {
    rows,
    skippedDuplicates,
    demotedToPartial: demoted,
    unmappedFuelTypes: [...unmapped],
    liters: Number(rows.reduce((a, r) => a + Number(r.liters), 0).toFixed(2)),
    totalCost: Number(rows.reduce((a, r) => a + Number(r.total_cost), 0).toFixed(2)),
  };
}

function toIsoUtc(dateTime: string): string {
  const [d, t] = dateTime.split(' ');
  const [y, m, day] = d.split('-').map(Number);
  const [hh = 12, mm = 0, ss = 0] = (t || '').split(':').map(Number);
  const stamp = new Date(Date.UTC(y, (m || 1) - 1, day || 1, hh || 0, mm || 0, ss || 0));
  return Number.isNaN(stamp.getTime()) ? new Date().toISOString() : stamp.toISOString();
}

export const SERVICE_TYPES = ['oil_change', 'periodic', 'repair', 'inspection', 'tires', 'brakes', 'other'];

/** Hand-adjudicated rows: Fuelio stores some completed jobs with the odometer
 *  left in `RemindOdo` and the price inside `Notes`, which the source cannot prove. */
export type CostOverride = {
  guid: string;
  date: string;
  odometer: number;
  cost?: number;
  serviceType?: string;
  title?: string;
  workshop?: string;
  notes?: string;
  /** Import anyway even though a CarBook log sits at the same visit. */
  force?: boolean;
};

export type CostPlanOptions = {
  vehicleId: string;
  existingLogs?: Array<{ date: string; odometer: number; title?: string }>;
  overrides?: CostOverride[];
  categoryToServiceType?: Record<string, string>;
  duplicateOdometerWindowKm?: number;
};

export type CostPlan = {
  rows: BackupRow[];
  reminders: Array<{ title: string; remindOdometer: number; repeatOdometer: number; impliedDoneOdometer: number | null }>;
  skippedDuplicates: Array<{ date: string; odometer: number; reason: string }>;
  needsReview: Array<{ date: string; title: string; reason: string }>;
};

/**
 * A Fuelio cost row is only history when it carries an odometer and a price. Rows
 * written as reminders (`Odo=0, Cost=0, RemindOdo>0`) describe an intended future
 * job: their `RemindOdo - RepeatOdo` is the reading of the *last* completion, which
 * is schedule state, not a new expense. `overrides` is where a human adjudication
 * of such a row enters the plan, so the module never invents one on its own.
 */
export function planFuelioCosts(
  source: FuelioCostRow[],
  options: CostPlanOptions,
): CostPlan {
  const overrides = new Map((options.overrides ?? []).map((o) => [o.guid, o]));
  const existing = options.existingLogs ?? [];
  const window = options.duplicateOdometerWindowKm ?? 150;
  const rows: BackupRow[] = [];
  const reminders: CostPlan['reminders'] = [];
  const skippedDuplicates: CostPlan['skippedDuplicates'] = [];
  const needsReview: CostPlan['needsReview'] = [];

  for (const row of [...source].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))) {
    const override = overrides.get(row.guid);
    if (isFuelioReminderOnly(row) && !override) {
      reminders.push({
        title: row.title,
        remindOdometer: row.remindOdometer,
        repeatOdometer: row.repeatOdometer,
        impliedDoneOdometer: row.repeatOdometer > 0 ? row.remindOdometer - row.repeatOdometer : null,
      });
      continue;
    }

    const odometer = Math.trunc(override ? override.odometer : row.odometer);
    const date = override?.date ?? row.date;
    const cost = override?.cost ?? row.cost;
    const title = (override?.title ?? row.title).trim();

    if (!odometer || odometer <= 0) {
      needsReview.push({ date, title, reason: 'no odometer in Fuelio and no adjudicated override' });
      continue;
    }

    const clash = existing.find((e) => e.date === date || Math.abs(Number(e.odometer) - odometer) <= window);
    if (clash && !override?.force) {
      skippedDuplicates.push({
        date, odometer,
        reason: `CarBook already has '${clash.title ?? 'a log'}' on ${clash.date}@${clash.odometer}`,
      });
      continue;
    }

    const serviceType = override?.serviceType
      ?? options.categoryToServiceType?.[row.costTypeId]
      ?? (/زيت|oil/i.test(`${title} ${row.notes}`) ? 'oil_change' : 'repair');
    if (!SERVICE_TYPES.includes(serviceType)) {
      needsReview.push({ date, title, reason: `unknown service_type '${serviceType}'` });
      continue;
    }

    const noteParts = [row.notes, override?.notes].filter(Boolean);
    const adjudicated = override
      && (override.date !== row.date || Math.trunc(override.odometer) !== Math.trunc(row.odometer));
    if (adjudicated) {
      noteParts.push(`العدّاد والتاريخ مستنتجان من سجل Fuelio (سطر ${row.date})`);
    }
    if (!(cost > 0)) noteParts.push('لم تُسجَّل التكلفة في Fuelio');

    rows.push({
      id: deriveUuid(`cost:${row.guid || `${row.date}:${row.title}:${row.odometer}`}`),
      vehicle_id: options.vehicleId,
      service_date: date,
      odometer,
      service_type: serviceType,
      title,
      parts_list: null,
      parts_cost: 0,
      labor_cost: 0,
      total_cost: Number(cost) || 0,
      workshop: override?.workshop ?? null,
      notes: noteParts.length ? noteParts.join(' — ') : null,
      // Fuelio accepts a reminder reading that already sits behind the car, which
      // would land in CarBook as an instantly overdue interval.
      next_due_odometer: row.remindOdometer > odometer ? Math.trunc(row.remindOdometer) : null,
      next_due_date: row.remindDate && row.remindDate !== FUELIO_EPOCH_SENTINEL && row.remindDate > date
        ? row.remindDate
        : null,
      created_at: toIsoUtc(row.date),
    });
  }

  return { rows, reminders, skippedDuplicates, needsReview };
}

export type BackupDocument = {
  kind: 'carbook-backup';
  version: 1;
  exportedAt: string;
  counts: Record<string, number>;
  tables: {
    vehicles: BackupRow[];
    maintenance_schedules: BackupRow[];
    maintenance_logs: BackupRow[];
    fuel_logs: BackupRow[];
  };
};

export function assembleBackupDocument(parts: {
  fuel: BackupRow[];
  logs: BackupRow[];
  schedules?: BackupRow[];
  exportedAt?: string;
}): BackupDocument {
  const tables = {
    vehicles: [] as BackupRow[],
    maintenance_schedules: parts.schedules ?? [],
    maintenance_logs: parts.logs,
    fuel_logs: parts.fuel,
  };
  return {
    kind: 'carbook-backup',
    version: 1,
    exportedAt: parts.exportedAt ?? new Date().toISOString(),
    counts: {
      vehicles: 0,
      maintenance_schedules: tables.maintenance_schedules.length,
      maintenance_logs: tables.maintenance_logs.length,
      fuel_logs: tables.fuel_logs.length,
    },
    tables,
  };
}
