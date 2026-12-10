/**
 * The home-screen widget's content model (pure).
 *
 * The widget is a native RemoteViews surface, and the app's data lives in a
 * LokiJS snapshot inside this WebView's localStorage — unreadable from Java. So
 * the shell renders ONE small JSON document here and hands it to the native
 * plugin; the provider only lays text out. Building the strings in JS keeps the
 * widget in the exact language, number format and wording the app uses (the same
 * dictionaries, units and evaluators) instead of forking a second copy of that
 * logic into XML and Java.
 *
 * Every field is a finished display string. A fact that is not known is an empty
 * string — never a fabricated 0 — and the provider hides an empty row.
 */

import { projectDueDate, usageFromFuelLogs, type UsagePoint } from '@app/services/calculator';
import { tStatic } from '@app/i18n/staticTranslate';
import { dirFor, formatDate, localeFor, localizedField } from '@app/i18n/util';

export type WidgetTone = 'overdue' | 'due_soon' | 'ok' | 'none';

export interface WidgetSnapshot {
  /** Schema version the Java provider reads; bump when the field set changes. */
  v: 1;
  updatedAt: number;
  rtl: boolean;
  empty: boolean;
  brand: string;
  vehicle: string;
  odometerLabel: string;
  odometerValue: string;
  dueLabel: string;
  dueTitle: string;
  dueValue: string;
  dueDate: string;
  dueTone: WidgetTone;
  consumptionLabel: string;
  consumptionValue: string;
  fillLabel: string;
  fillValue: string;
  footer: string;
}

export interface WidgetModelDeps {
  lang: string;
  t?: (key: string, vars?: Record<string, string | number>, count?: number) => string;
  /** Epoch ms for the snapshot stamp and all date arithmetic (injected for tests). */
  now: number;
}

/** Worst-first, in the evaluator's own vocabulary. */
const SEVERITY: Record<string, number> = { overdue: 0, due_soon: 1, ok: 2, needs_record: 3 };

/**
 * A number, or null when the field is absent. `Number(null)` is 0, so a bare
 * Number() would turn "never measured" into a confident "0 km" — the same rule
 * the evaluator applies to a missing odometer baseline.
 */
function finite(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function numberFormat(lang: string, digits: number): (n: number) => string {
  let fmt: Intl.NumberFormat | null = null;
  try {
    fmt = new Intl.NumberFormat(localeFor(lang), {
      minimumFractionDigits: 0,
      maximumFractionDigits: digits,
    });
  } catch {
    fmt = null;
  }
  return (n: number) => (fmt ? fmt.format(n) : String(n));
}

type Translate = NonNullable<WidgetModelDeps['t']>;

function translator(deps: WidgetModelDeps): Translate {
  return deps.t ?? ((k, v, c) => tStatic(k, v, c));
}

export interface RankedSchedule {
  evaluation: any;
  /** Days until it comes due, or null when nothing anchors a date. */
  days: number | null;
  dueDate: Date | null;
}

/**
 * Orders every schedulable item worst-first.
 *
 * A kilometres margin and a calendar margin cannot be compared head to head
 * ("500 km" vs "12 days"), so ordering inside a severity uses the app's own
 * projection: the car's measured km/day when there is one, else the
 * intervalMonths date — the same rule the reminder scheduler uses. Items with no
 * anchor at all sort last, and an id tie-break keeps the order stable so the
 * widget does not change headlines on every refresh.
 */
export function rankSchedules(
  schedules: readonly any[],
  usage: readonly UsagePoint[],
  now: Date,
): RankedSchedule[] {
  return (schedules || [])
    .filter((s) => s && s.schedule && SEVERITY[s.status] !== undefined)
    .map((evaluation) => {
      const projected = projectDueDate(evaluation.schedule, [...usage], { now });
      const days = finite(projected.daysToDue) ?? finite(evaluation.remainingDays);
      return { evaluation, days, dueDate: projected.dueDate ?? null };
    })
    .sort((a, b) => {
      const bySeverity = SEVERITY[a.evaluation.status] - SEVERITY[b.evaluation.status];
      if (bySeverity !== 0) return bySeverity;
      const byDays = (a.days ?? Number.MAX_SAFE_INTEGER) - (b.days ?? Number.MAX_SAFE_INTEGER);
      if (byDays !== 0) return byDays;
      const byKm = (finite(a.evaluation.remainingKm) ?? Number.MAX_SAFE_INTEGER)
        - (finite(b.evaluation.remainingKm) ?? Number.MAX_SAFE_INTEGER);
      if (byKm !== 0) return byKm;
      return String(a.evaluation.schedule.id ?? '').localeCompare(String(b.evaluation.schedule.id ?? ''));
    });
}

/** The item the widget headlines; null when there is nothing to show. */
export function pickUrgentSchedule(
  schedules: readonly any[],
  usage: readonly UsagePoint[] = [],
  now: Date = new Date(),
): RankedSchedule | null {
  const ranked = rankSchedules(schedules, usage, now);
  return ranked.length > 0 ? ranked[0] : null;
}

/** Compact, app-worded status line for one evaluated schedule. */
export function widgetDueText(
  evaluated: any,
  t: Translate,
  num: (n: number) => string,
): { value: string; tone: WidgetTone } {
  if (!evaluated) return { value: t('widget_no_service_due'), tone: 'none' };
  const status = evaluated.status;
  const km = finite(evaluated.remainingKm);

  if (status === 'overdue') {
    return {
      value: km !== null ? t('alerts_overdue_by', { km: num(Math.abs(km)) }) : t('alerts_status_overdue'),
      tone: 'overdue',
    };
  }
  if (status === 'due_soon') {
    return {
      value: km !== null ? t('alerts_due_soon_remaining', { km: num(km) }) : t('alerts_status_due_soon'),
      tone: 'due_soon',
    };
  }
  if (status === 'needs_record') return { value: t('alerts_last_done_none'), tone: 'none' };
  if (km !== null) return { value: t('widget_due_in_km', { km: num(km) }), tone: 'ok' };
  return { value: t('widget_status_ok'), tone: 'ok' };
}

/** The vehicle's display name, mirroring the sidebar: name, else make/model (year). */
function vehicleLabel(vehicle: any): string {
  if (!vehicle) return '';
  const name = String(vehicle.name ?? '').trim();
  if (name) return name;
  const badge = [String(vehicle.make ?? '').trim(), String(vehicle.model ?? '').trim()]
    .filter(Boolean)
    .join(' ');
  const year = finite(vehicle.year);
  if (!badge) return year !== null && year > 0 ? String(year) : '';
  return year !== null && year > 0 ? `${badge} (${year})` : badge;
}

export function emptyWidgetSnapshot(deps: WidgetModelDeps): WidgetSnapshot {
  const t = translator(deps);
  return {
    v: 1,
    updatedAt: deps.now,
    rtl: dirFor(deps.lang) === 'rtl',
    empty: true,
    brand: t('app_name'),
    vehicle: '',
    odometerLabel: '',
    odometerValue: '',
    dueLabel: '',
    dueTitle: '',
    dueValue: '',
    dueDate: '',
    dueTone: 'none',
    consumptionLabel: '',
    consumptionValue: '',
    fillLabel: '',
    fillValue: '',
    footer: t('app_no_vehicles'),
  };
}

/**
 * Turn the bridge's `/api/reports` payload into the widget document. No vehicle
 * (or a read that failed) collapses to the empty state, so the widget never
 * shows half a dashboard.
 */
export function buildWidgetSnapshot(reports: any, deps: WidgetModelDeps): WidgetSnapshot {
  const { lang, now } = deps;
  const vehicle = reports?.vehicle ?? null;
  if (!vehicle) return emptyWidgetSnapshot(deps);

  const t = translator(deps);
  const num = numberFormat(lang, 1);
  const summary = reports?.summary ?? {};
  const schedules = Array.isArray(reports?.schedules) ? reports.schedules : [];
  const fuelLogs = Array.isArray(reports?.fuelLogs) ? reports.fuelLogs : [];
  const usage = usageFromFuelLogs(fuelLogs);
  const headline = pickUrgentSchedule(schedules, usage, new Date(now));
  const evaluation = headline?.evaluation ?? null;
  const dueTitle = evaluation
    ? localizedField(lang, evaluation.schedule.titleAr, evaluation.schedule.titleEn)
    : '';
  const due = widgetDueText(dueTitle ? evaluation : null, t, num);
  const dueDateMs = finite(headline?.dueDate?.getTime());

  const odometer = finite(vehicle.currentOdometer);
  const average = finite(summary.averageLitersPer100Km);
  // One short date, not "45.5 L · 12 Nov 2026": each metric column is a third of
  // a 3-cell card (~97dp), and the combined string ellipsized in every locale.
  // The date is the fact that answers "is this card current?", and it fits.
  // Only parseable dates compete for "newest" — `formatDate` echoes an unreadable
  // value back rather than losing it, and raw junk on a home screen is worse.
  const lastFillDate = (fuelLogs as Array<{ fillDate?: unknown }>)
    .map((f) => f?.fillDate)
    .filter((d): d is string => typeof d === 'string' && d.trim() !== '' && !Number.isNaN(new Date(d).getTime()))
    .sort((a, b) => b.localeCompare(a))[0] ?? '';

  return {
    v: 1,
    updatedAt: now,
    rtl: dirFor(lang) === 'rtl',
    empty: false,
    brand: t('app_name'),
    vehicle: vehicleLabel(vehicle),
    odometerLabel: t('fuel_th_odometer'),
    odometerValue: odometer !== null ? `${num(odometer)} ${t('unit_km')}` : '',
    dueLabel: t('widget_next_service'),
    dueTitle,
    dueValue: dueTitle ? due.value : t('widget_no_service_due'),
    dueDate: dueTitle && dueDateMs !== null
      ? t('widget_due_on', { date: formatDate(new Date(dueDateMs).toISOString(), lang) })
      : '',
    dueTone: dueTitle ? due.tone : 'none',
    consumptionLabel: t('widget_avg_consumption'),
    consumptionValue: average !== null ? `${num(average)} ${t('unit_l_per_100km')}` : '',
    fillLabel: t('widget_last_fill'),
    fillValue: lastFillDate ? formatDate(lastFillDate, lang) : '',
    footer: t('widget_as_of', { date: formatDate(new Date(now).toISOString(), lang) }),
  };
}
