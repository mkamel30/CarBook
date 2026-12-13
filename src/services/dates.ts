/**
 * One date vocabulary for every list: the long localized form already lives in
 * i18n/util (formatDate); this adds the humanized relative age ("منذ يومين")
 * that makes a log read as a story instead of a table of ISO strings.
 */
import { localeFor } from '@/i18n/util';

export function daysBetween(iso: string, now: Date = new Date()): number {
  const then = new Date(`${iso.slice(0, 10)}T00:00:00`);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((today.getTime() - then.getTime()) / 86400000);
}

export function relativeAge(iso: string, lang: string, now: Date = new Date()): string {
  const days = daysBetween(iso, now);
  if (lang === 'ar') {
    if (days <= 0) return 'اليوم';
    if (days === 1) return 'منذ يوم';
    if (days === 2) return 'منذ يومين';
    if (days <= 10) return `منذ ${days} أيام`;
    return `منذ ${days} يوماً`;
  }
  if (lang === 'pl') {
    if (days <= 0) return 'dzisiaj';
    if (days === 1) return 'wczoraj';
    return `${days} dni temu`;
  }
  if (days <= 0) return 'today';
  if (days === 1) return '1 day ago';
  return `${days} days ago`;
}

/** `YYYY-MM` bucket for a calendar date; '' for anything undated. */
export function monthKeyOf(iso: string | null | undefined): string {
  return /^\d{4}-\d{2}/.test(iso || '') ? (iso as string).slice(0, 7) : '';
}

/** Month-and-year header for timeline groups ("ديسمبر ٢٠٢٦"). */
export function formatMonth(iso: string | null | undefined, lang: string): string {
  const key = monthKeyOf(iso);
  if (!key) return '';
  const [year, month] = key.split('-').map(Number);
  try {
    return new Intl.DateTimeFormat(localeFor(lang), { year: 'numeric', month: 'long' }).format(
      new Date(year, month - 1, 1),
    );
  } catch {
    return key;
  }
}
/**
 * Document-header form ("السبت، ١٣ ديسمبر ٢٠٢٦"). Lists use the compact
 * i18n/util formatDate; only the printable report cover wants the long shape.
 */
export function formatLongDate(input: string | number | Date, lang: string): string {
  const date =
    input instanceof Date
      ? input
      : /^\d{4}-\d{2}-\d{2}/.test(String(input))
        ? new Date(
            Number(String(input).slice(0, 4)),
            Number(String(input).slice(5, 7)) - 1,
            Number(String(input).slice(8, 10)),
          )
        : new Date(input);
  if (Number.isNaN(date.getTime())) return String(input);
  try {
    return new Intl.DateTimeFormat(localeFor(lang), {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }).format(date);
  } catch {
    return formatDateish(date);
  }
}

/** Timestamp for the sync chip: calendar day plus wall-clock time. */
export function formatTimestamp(input: string | number | Date, lang: string): string {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return String(input);
  try {
    return new Intl.DateTimeFormat(localeFor(lang), {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return formatDateish(date);
  }
}

function formatDateish(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
}
