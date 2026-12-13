'use client';

import React from 'react';
import { Fuel, Wrench, Edit2, Trash2, CalendarClock, MapPin } from 'lucide-react';
import { useTranslation } from '@/i18n/context';
import { formatDate } from '@/i18n/util';
import { formatMonth, relativeAge } from '@/services/dates';
import { fmtConsumption, fmtInt, fmtLiters, fmtMoney } from '@/services/numbers';
import type { TimelineEntry, TimelineGroup } from '@/services/timeline';

/**
 * The chronological story of the car: month headers, an icon-node spine (on the
 * logical start side, so it sits right in RTL), odometer context per entry,
 * cost trailing, and domain chips (full-tank / consumption for fuel, parts /
 * next-due / workshop for service). Fuel and Maintenance tabs are filtered
 * views of the same grammar.
 */
export interface TimelineProps {
  groups: TimelineGroup[];
  emptyLabel: string;
  onEdit?: (entry: TimelineEntry) => void;
  onDelete?: (entry: TimelineEntry) => void;
}

const CHIP = 'inline-flex items-center gap-1 text-xs font-mono px-2 py-0.5 rounded-full border';

const EntryNode: React.FC<{
  entry: TimelineEntry;
  onEdit?: (entry: TimelineEntry) => void;
  onDelete?: (entry: TimelineEntry) => void;
}> = ({ entry, onEdit, onDelete }) => {
  const { t, lang } = useTranslation();
  const isFuel = entry.kind === 'fuel';

  const meta = [
    formatDate(entry.date, lang),
    entry.odometer !== null ? `${fmtInt(entry.odometer)} ${t('unit_km')}` : null,
    entry.kmSincePrev ? `+${fmtInt(entry.kmSincePrev)} ${t('unit_km')}` : null,
    relativeAge(entry.date, lang),
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <li className="relative ps-11">
      <span
        className={`absolute start-1 top-3 z-10 grid h-7 w-7 place-items-center rounded-full border bg-slate-950 ${
          isFuel ? 'border-amber-500/40 text-amber-400' : 'border-emerald-500/40 text-emerald-400'
        }`}
        aria-hidden="true"
      >
        {isFuel ? <Fuel className="h-3.5 w-3.5" /> : <Wrench className="h-3.5 w-3.5" />}
      </span>

      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-bold text-slate-100">
              {entry.title || (isFuel ? t('fuel_unnamed_fill') : t('maint_unnamed_service'))}
            </div>
            <div className="mt-0.5 text-xs text-slate-400 font-mono">{meta}</div>
          </div>
          <div className="shrink-0 text-end">
            <div className={`text-lg font-bold font-mono tabular-nums ${isFuel ? 'text-amber-400' : 'text-emerald-400'}`}>
              {fmtMoney(entry.cost)}
            </div>
            <div className="text-xs text-slate-400">{t('unit_currency')}</div>
          </div>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {isFuel ? (
            <>
              {entry.litersPer100Km ? (
                <span className={`${CHIP} bg-emerald-500/15 text-emerald-400 border-emerald-500/20`}>
                  ⚡ {fmtConsumption(entry.litersPer100Km)} {t('unit_l_per_100km')}
                </span>
              ) : null}
              {entry.liters ? (
                <span className={`${CHIP} bg-slate-800 text-slate-300 border-slate-700`}>
                  {fmtLiters(entry.liters)} {t('unit_liter')} @ {fmtMoney(entry.pricePerLiter || 0)}
                </span>
              ) : null}
              <span
                className={`${CHIP} ${
                  entry.isFullTank
                    ? 'bg-emerald-950/80 text-emerald-400 border-emerald-800/50'
                    : 'bg-slate-800 text-slate-400 border-slate-700'
                }`}
              >
                {entry.isFullTank ? t('fuel_full_badge') : t('fuel_partial_badge')}
              </span>
            </>
          ) : (
            <>
              {entry.nextDueOdometer ? (
                <span className={`${CHIP} bg-amber-500/15 text-amber-400 border-amber-500/25`}>
                  <CalendarClock className="h-3 w-3" /> {t('tl_next_due', { odo: fmtInt(entry.nextDueOdometer) })}
                </span>
              ) : null}
              {(entry.partsList || []).slice(0, 3).map((p, i) => (
                <span key={i} className={`${CHIP} bg-slate-800 text-slate-200 border-slate-700`}>
                  {p.name}
                  <span className={p.condition === 'new' ? 'text-emerald-300' : 'text-amber-300'}>
                    {p.condition === 'new' ? t('maint_cond_new') : t('maint_cond_used')}
                  </span>
                  <span className="text-amber-400 font-bold">{fmtMoney(p.cost)}</span>
                </span>
              ))}
              {(entry.partsList || []).length > 3 ? (
                <span className="text-xs text-slate-500">+{(entry.partsList || []).length - 3}</span>
              ) : null}
              {!entry.partsList?.length && (entry.partsCost || entry.laborCost) ? (
                <span className={`${CHIP} bg-slate-800 text-slate-300 border-slate-700`}>
                  {fmtMoney(entry.partsCost || 0)} {t('maint_parts_count')} + {fmtMoney(entry.laborCost || 0)}{' '}
                  {t('maint_labor')}
                </span>
              ) : null}
            </>
          )}
        </div>

        {!isFuel && (entry.workshop || entry.notes) ? (
          <div className="mt-2 flex items-center gap-1.5 text-xs text-slate-400 bg-slate-950/70 p-2 rounded-xl border border-slate-800/70">
            {entry.workshop ? (
              <span className="inline-flex items-center gap-1 font-medium text-slate-300">
                <MapPin className="h-3 w-3" /> {entry.workshop}
              </span>
            ) : null}
            {entry.notes ? <span className="truncate">{entry.notes}</span> : null}
          </div>
        ) : null}

        {(onEdit || onDelete) && (
          <div className="mt-2 flex items-center justify-end gap-1 border-t border-slate-800/80 pt-2">
            {onEdit ? (
              <button
                onClick={() => onEdit(entry)}
                className="p-1.5 rounded-full text-slate-400 hover:text-amber-400 hover:bg-slate-800 transition"
                title={t('btn_edit')}
                aria-label={t('btn_edit')}
              >
                <Edit2 className="w-3.5 h-3.5" />
              </button>
            ) : null}
            {onDelete ? (
              <button
                onClick={() => onDelete(entry)}
                className="p-1.5 rounded-full text-slate-400 hover:text-rose-400 hover:bg-slate-800 transition"
                title={t('btn_delete')}
                aria-label={t('btn_delete')}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            ) : null}
          </div>
        )}
      </div>
    </li>
  );
};

export const Timeline: React.FC<TimelineProps> = ({ groups, emptyLabel, onEdit, onDelete }) => {
  const { t, lang } = useTranslation();
  if (groups.length === 0) {
    return (
      <div className="p-8 text-center bg-slate-900/40 rounded-2xl border border-slate-800 text-xs text-slate-500">
        {emptyLabel}
      </div>
    );
  }
  return (
    <div className="space-y-5">
      {groups.map((group) => (
        <section key={group.monthKey || 'undated'}>
          <header className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-200">
              {formatMonth(group.entries[0]?.date, lang) || t('tl_undated')}
            </h3>
            <span className="text-xs font-mono text-slate-500">
              {group.entries.length} {t('tl_entries_count')}
            </span>
          </header>
          <ol className="relative space-y-3">
            <span
              className="absolute start-[1.1rem] top-2 bottom-2 w-px bg-slate-800"
              aria-hidden="true"
            />
            {group.entries.map((entry) => (
              <EntryNode key={`${entry.kind}:${entry.id}`} entry={entry} onEdit={onEdit} onDelete={onDelete} />
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
};
