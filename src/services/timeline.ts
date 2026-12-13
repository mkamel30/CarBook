import { monthKeyOf } from './dates';

/**
 * The car's story as one chronological stream: fuel fills and service records
 * merged, newest first, bucketed by month. Pure and framework-free so the
 * grouping rules are unit-testable and shared by every tab that renders the
 * Timeline; tabs are just filtered views (fuel-only or service-only) of it.
 */
export type TimelineKind = 'fuel' | 'service';

export interface TimelinePart {
  name: string;
  condition: string;
  cost: number;
}

export interface TimelineEntry {
  kind: TimelineKind;
  id: string;
  date: string;
  odometer: number | null;
  /** Kilometres between this reading and the next older one; null when unknowable. */
  kmSincePrev: number | null;
  cost: number;
  title: string;
  liters?: number;
  pricePerLiter?: number;
  litersPer100Km?: number | null;
  isFullTank?: boolean;
  partsList?: TimelinePart[] | null;
  workshop?: string | null;
  notes?: string | null;
  partsCost?: number;
  laborCost?: number;
  nextDueOdometer?: number | null;
}

export interface TimelineGroup {
  monthKey: string;
  entries: TimelineEntry[];
}

const reading = (v: unknown): number | null => {
  const n = Number(v);
  return v !== null && v !== undefined && v !== '' && Number.isFinite(n) ? n : null;
};

export function fuelEntry(log: any): TimelineEntry {
  return {
    kind: 'fuel',
    id: String(log?.id ?? log?.fillDate ?? ''),
    date: log?.fillDate || '',
    odometer: reading(log?.odometer),
    kmSincePrev: null,
    cost: Number(log?.totalCost) || 0,
    title: log?.notes || '',
    liters: Number(log?.liters) || 0,
    pricePerLiter: Number(log?.pricePerLiter) || 0,
    litersPer100Km: reading(log?.litersPer100Km),
    isFullTank: !!log?.isFullTank,
  };
}

export function serviceEntry(log: any): TimelineEntry {
  return {
    kind: 'service',
    id: String(log?.id ?? log?.serviceDate ?? ''),
    date: log?.serviceDate || '',
    odometer: reading(log?.odometer),
    kmSincePrev: null,
    cost: Number(log?.totalCost) || 0,
    title: log?.title || '',
    partsList: Array.isArray(log?.partsList) ? log.partsList : null,
    workshop: log?.workshop ?? null,
    notes: log?.notes ?? null,
    partsCost: Number(log?.partsCost) || 0,
    laborCost: Number(log?.laborCost) || 0,
    nextDueOdometer: reading(log?.nextDueOdometer),
  };
}

/**
 * Newest-first month groups. Within the merged stream each entry gets the
 * distance driven since the next older reading; an equal or backwards odometer
 * (or a missing reading) yields null instead of a fabricated distance.
 */
export function buildTimeline(entries: TimelineEntry[]): TimelineGroup[] {
  const sorted = [...entries]
    .map((e) => ({ ...e }))
    .sort((a, b) => {
      const byDate = (b.date || '').localeCompare(a.date || '');
      return byDate !== 0 ? byDate : (b.odometer ?? 0) - (a.odometer ?? 0);
    });

  for (let i = 0; i < sorted.length; i++) {
    const older = sorted[i + 1];
    if (!older) continue;
    if (sorted[i].odometer !== null && older.odometer !== null && sorted[i].odometer! > older.odometer) {
      sorted[i].kmSincePrev = sorted[i].odometer! - older.odometer;
    }
  }

  const groups: TimelineGroup[] = [];
  for (const entry of sorted) {
    const key = monthKeyOf(entry.date);
    const last = groups[groups.length - 1];
    if (last && last.monthKey === key) last.entries.push(entry);
    else groups.push({ monthKey: key, entries: [entry] });
  }
  return groups;
}
