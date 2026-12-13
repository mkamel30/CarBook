import React, { useState, useRef, useEffect } from 'react';
import { AlertTriangle, Fuel, Wrench, Pencil, Trash2, Car, MoreVertical, Plus, Gauge, Wallet, TrendingUp, X } from 'lucide-react';
import { useTranslation } from '@/i18n/context';
import { formatDate, localizedField } from '@/i18n/util';
import { useOverlayRegistration } from '@/components/ui/useOverlayRegistration';
import { MetricRow } from '@/components/ui/MetricRow';
import { SectionCard } from '@/components/ui/SectionCard';
import { Sparkline } from '@/components/ui/Sparkline';
import { summarizeOverview } from '@/services/overviewSummary';
import { fmtConsumption, fmtInt, fmtLiters, fmtMoney } from '@/services/numbers';
import { relativeAge } from '@/services/dates';

export interface OverviewTabProps {
  selectedVehicle: any;
  reportData: any | null;
  schedules: any[];
  fuelLogs: any[];
  maintenanceLogs: any[];
  onSelectTab: (tab: any) => void;
  onEditVehicle?: (vehicle: any) => void;
  onDeleteVehicle?: (vehicle: any) => void;
  onOpenAddVehicle?: () => void;
}

export const OverviewTab: React.FC<OverviewTabProps> = ({
  selectedVehicle,
  reportData,
  schedules,
  fuelLogs,
  maintenanceLogs,
  onSelectTab,
  onEditVehicle,
  onDeleteVehicle,
  onOpenAddVehicle,
}) => {
  const { t, dir, lang } = useTranslation();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(
    () => typeof window !== 'undefined' && window.localStorage.getItem('carbook_ov_banner') === '1',
  );
  const summary = summarizeOverview(fuelLogs, maintenanceLogs);
  const menuRef = useRef<HTMLDivElement>(null);
  // §4: this hand-rolled 3-dots dropdown does not use the Menu primitive, so it
  // registers with the Back stack on its own.
  useOverlayRegistration(isMenuOpen, () => setIsMenuOpen(false));

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsMenuOpen(false);
      }
    };
    if (isMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isMenuOpen]);

  // Sort schedules by urgency: Overdue first, Due Soon second, OK last
  const prioritizedSchedules = [...schedules].sort((a, b) => {
    const score = (s: any) => (s.status === 'overdue' ? 2 : s.status === 'due_soon' ? 1 : 0);
    return score(b) - score(a);
  });

  return (
    <div className="space-y-6">
      {/* Vehicle Info & Action Header */}
      <div className="bg-slate-950 border border-slate-800 p-4 rounded-xl relative">
        <div className="flex items-start gap-3 pe-12">
          <div className="w-10 h-10 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-500 shrink-0 mt-0.5">
            <Car className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base font-bold text-slate-100 truncate">{selectedVehicle.name}</h2>
              <span className="text-xs text-slate-400 font-medium">
                ({selectedVehicle.make} {selectedVehicle.model} - {selectedVehicle.year})
              </span>
              {selectedVehicle.engineCc && (
                <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-400 border border-amber-500/30">
                  {selectedVehicle.engineCc}
                </span>
              )}
            </div>
            <div className="text-xs text-slate-400 flex items-center gap-3 mt-1.5 flex-wrap">
              {selectedVehicle.licensePlate && (
                <span>{t('modal_car_plate')}: <strong className="text-slate-300 font-mono">{selectedVehicle.licensePlate}</strong></span>
              )}
              {selectedVehicle.recommendedOil && (
                <span>{t('modal_car_oil_label')}: <strong className="text-amber-400/90">{selectedVehicle.recommendedOil}</strong></span>
              )}
            </div>
          </div>
        </div>

        {/* 3-dots Menu for Vehicle Actions - Firmly pinned in the top-end corner */}
        {(onOpenAddVehicle || onEditVehicle || onDeleteVehicle) && (
          <div className="absolute top-3.5 end-3.5 z-20" ref={menuRef}>
            <button
              type="button"
              onClick={() => setIsMenuOpen((prev) => !prev)}
              aria-label={t('vehicle_actions_aria')}
              className="p-1.5 rounded-lg bg-slate-900/90 hover:bg-slate-800 text-slate-400 hover:text-amber-400 border border-slate-800 hover:border-slate-700 transition active:scale-95 shadow-sm"
            >
              <MoreVertical className="w-4 h-4" />
            </button>

            {isMenuOpen && (
              <div
                className={`absolute top-full mt-1.5 w-48 bg-slate-900/95 border border-slate-700 rounded-xl shadow-2xl z-30 py-1.5 backdrop-blur-md animate-in fade-in zoom-in-95 duration-100 ${
                  dir === 'rtl' ? 'left-0' : 'right-0'
                }`}
              >
                {onOpenAddVehicle && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsMenuOpen(false);
                      onOpenAddVehicle();
                    }}
                    className="w-full text-start px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800/80 hover:text-amber-400 flex items-center gap-2.5 transition"
                  >
                    <Plus className="w-4 h-4 text-emerald-400" />
                    <span>{t('action_add_vehicle')}</span>
                  </button>
                )}

                {onEditVehicle && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsMenuOpen(false);
                      onEditVehicle(selectedVehicle);
                    }}
                    className="w-full text-start px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800/80 hover:text-amber-400 flex items-center gap-2.5 transition"
                  >
                    <Pencil className="w-4 h-4 text-amber-400" />
                    <span>{t('btn_edit_vehicle')}</span>
                  </button>
                )}

                {onDeleteVehicle && (
                  <>
                    <div className="my-1 border-t border-slate-800" />
                    <button
                      type="button"
                      onClick={() => {
                        setIsMenuOpen(false);
                        onDeleteVehicle(selectedVehicle);
                      }}
                      className="w-full text-start px-3.5 py-2 text-xs font-medium text-rose-400 hover:bg-rose-950/40 hover:text-rose-300 flex items-center gap-2.5 transition"
                    >
                      <Trash2 className="w-4 h-4 text-rose-400" />
                      <span>{t('btn_delete_vehicle')}</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Dismissible tip banner */}
      {!bannerDismissed && (
        <div className="flex items-start justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3">
          <p className="text-xs leading-5 text-amber-200">{t('ov_banner_tip')}</p>
          <button
            type="button"
            aria-label={t('ov_banner_dismiss_aria')}
            onClick={() => {
              setBannerDismissed(true);
              if (typeof window !== 'undefined') window.localStorage.setItem('carbook_ov_banner', '1');
            }}
            className="shrink-0 rounded-lg p-1 text-amber-300 transition hover:bg-amber-500/20"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Hero: this month at a glance */}
      <div className="rounded-2xl border border-amber-500/30 bg-gradient-to-b from-amber-500/15 to-slate-950 p-4">
        <div className="text-xs text-slate-300">{t('ov_hero_month_cost')}</div>
        <div className="text-3xl font-bold font-mono tabular-nums text-amber-400">
          {fmtMoney(summary.monthTotal)} <span className="text-sm font-normal text-slate-300">{t('unit_currency')}</span>
        </div>
        <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <MetricRow
            className="bg-slate-950/60"
            icon={<Fuel className="w-4 h-4" />}
            label={t('ov_hero_last_price')}
            value={
              summary.lastFuelPrice !== null
                ? `${fmtMoney(summary.lastFuelPrice)} ${t('unit_currency')}/${t('unit_liter')}`
                : '—'
            }
            sub={
              summary.lastFuelDate
                ? `${formatDate(summary.lastFuelDate, lang)} · ${relativeAge(summary.lastFuelDate, lang)}`
                : undefined
            }
          />
          <MetricRow
            className="bg-slate-950/60"
            icon={<Gauge className="w-4 h-4" />}
            label={t('ov_avg_consumption')}
            tone="emerald"
            value={
              summary.avgConsumption !== null
                ? `${fmtConsumption(summary.avgConsumption)} ${t('unit_l_per_100km')}`
                : t('ov_calculating')
            }
            sub={
              summary.changePct !== null
                ? `${t('ov_trends_change')}: ${summary.changePct > 0 ? '+' : ''}${summary.changePct}%`
                : undefined
            }
          />
        </div>
      </div>

      {/* Key Metrics Cards */}
      <SectionCard icon={<Gauge className="w-3.5 h-3.5 text-amber-400" />} title={t('ov_section_metrics')}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <MetricRow
            icon={<Gauge className="w-4 h-4" />}
            label={t('ov_current_odometer')}
            tone="amber"
            value={
              <>
                {fmtInt(selectedVehicle.currentOdometer)}{' '}
                <span className="text-xs font-normal text-slate-400">{t('unit_km')}</span>
              </>
            }
          />
          <MetricRow
            icon={<Fuel className="w-4 h-4" />}
            label={t('ov_avg_consumption')}
            tone="emerald"
            value={
              reportData?.summary?.averageLitersPer100Km
                ? `${reportData.summary.averageLitersPer100Km} ${t('unit_l_per_100km')}`
                : t('ov_calculating')
            }
          />
          <MetricRow
            icon={<Wallet className="w-4 h-4" />}
            label={t('ov_total_fuel_cost')}
            value={
              <>
                {fmtMoney(reportData?.summary?.totalFuelCost)}{' '}
                <span className="text-xs font-normal text-slate-400">{t('unit_currency')}</span>
              </>
            }
          />
          <MetricRow
            icon={<Wrench className="w-4 h-4" />}
            label={t('ov_total_maint_cost')}
            value={
              <>
                {fmtMoney(reportData?.summary?.totalMaintenanceCost)}{' '}
                <span className="text-xs font-normal text-slate-400">{t('unit_currency')}</span>
              </>
            }
          />
        </div>
      </SectionCard>

      {/* Urgent Alerts Preview */}
      <SectionCard
        icon={<AlertTriangle className="w-3.5 h-3.5 text-amber-400" />}
        title={t('ov_upcoming_alerts')}
        action={
          <button onClick={() => onSelectTab('alerts')} className="text-xs text-amber-400 hover:underline">
            {t('ov_view_all')}
          </button>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {prioritizedSchedules.slice(0, 4).map((s, idx) => (
            <div
              key={idx}
              className={`p-3 rounded border text-xs flex items-center justify-between ${
                s.status === 'overdue'
                  ? 'bg-rose-950/20 border-rose-900/50 text-rose-300'
                  : s.status === 'due_soon'
                  ? 'bg-amber-950/20 border-amber-900/50 text-amber-300'
                  : 'bg-slate-900 border-slate-800 text-slate-300'
              }`}
            >
              <div>
                <div className="font-semibold">
                  {localizedField(lang, s.schedule.titleAr, s.schedule.titleEn)}
                </div>
                <div className="text-xs opacity-80">
                  {lang === 'ar'
                    ? s.alertMessageAr
                    : s.status === 'overdue'
                    ? t('alerts_overdue_by', { km: fmtInt(Math.abs(s.remainingKm || 0)) })
                    : s.status === 'due_soon'
                    ? t('alerts_due_soon_remaining', { km: fmtInt(s.remainingKm) })
                    : t('alerts_good_remaining', { km: fmtInt(s.remainingKm) })}
                </div>
              </div>
              <span
                className={`px-2 py-0.5 rounded text-xs font-bold ${
                  s.status === 'overdue'
                    ? 'bg-rose-500 text-white'
                    : s.status === 'due_soon'
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-slate-800 text-slate-300'
                }`}
              >
                {s.status === 'overdue'
                  ? t('alerts_status_overdue')
                  : s.status === 'due_soon'
                  ? t('alerts_status_due_soon')
                  : t('alerts_status_ok')}
              </span>
            </div>
          ))}
        </div>
      </SectionCard>

      {/* Trends */}
      <SectionCard icon={<TrendingUp className="w-3.5 h-3.5 text-amber-400" />} title={t('ov_trends_title')}>
        {summary.series.length >= 2 ? (
          <>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div>
                <div className="text-xs text-slate-400">{t('ov_trends_last')}</div>
                <div className="text-base font-bold font-mono tabular-nums text-emerald-400">
                  {fmtConsumption(summary.lastConsumption)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">{t('ov_trends_avg')}</div>
                <div className="text-base font-bold font-mono tabular-nums text-slate-100">
                  {fmtConsumption(summary.avgConsumption)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">{t('ov_trends_change')}</div>
                <div
                  className={`text-base font-bold font-mono tabular-nums ${
                    (summary.changePct ?? 0) > 0 ? 'text-rose-300' : 'text-emerald-400'
                  }`}
                >
                  {summary.changePct !== null ? `${summary.changePct > 0 ? '+' : ''}${summary.changePct}%` : '—'}
                </div>
              </div>
            </div>
            <Sparkline
              series={summary.series}
              className={`mt-2 ${(summary.changePct ?? 0) > 0 ? 'text-rose-300' : 'text-emerald-400'}`}
            />
            <div className="mt-1 text-xs text-slate-500 font-mono">
              {formatDate(summary.series[0].date, lang)} — {formatDate(summary.series[summary.series.length - 1].date, lang)}
            </div>
          </>
        ) : (
          <div className="text-xs text-slate-500 text-center py-4">{t('ov_no_logs_yet')}</div>
        )}
      </SectionCard>

      {/* Recent Logs Preview */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Recent Fuel */}
        <SectionCard
          icon={<Fuel className="w-3.5 h-3.5 text-amber-400" />}
          title={t('ov_recent_fuel')}
          action={
            <button onClick={() => onSelectTab('fuel')} className="text-xs text-amber-400 hover:underline">
              {t('ov_view_all')}
            </button>
          }
          bodyClassName="space-y-2"
        >
          {fuelLogs.length === 0 ? (
            <div className="text-xs text-slate-500 text-center py-4">{t('ov_no_logs_yet')}</div>
          ) : (
            fuelLogs.slice(0, 3).map((f, idx) => (
              <MetricRow
                key={idx}
                icon={<Fuel className="w-4 h-4" />}
                label={`${formatDate(f.fillDate, lang)} — ${fmtInt(f.odometer)} ${t('unit_km')}`}
                sub={
                  <>
                    {fmtLiters(f.liters)} {t('unit_liter')} @ {fmtMoney(f.pricePerLiter)} {t('unit_currency')}/{t('unit_liter')}
                    {f.litersPer100Km ? (
                      <span className="text-emerald-400 font-mono">
                        {' '}• {fmtConsumption(f.litersPer100Km)} {t('unit_l_per_100km')}
                      </span>
                    ) : null}
                  </>
                }
                trailing={
                  <span className="text-base font-bold text-amber-400 font-mono tabular-nums">
                    {fmtMoney(f.totalCost)} <span className="text-xs font-normal text-slate-400">{t('unit_currency')}</span>
                  </span>
                }
              />
            ))
          )}
        </SectionCard>

        {/* Recent Maintenance */}
        <SectionCard
          icon={<Wrench className="w-3.5 h-3.5 text-amber-400" />}
          title={t('ov_recent_maint')}
          action={
            <button onClick={() => onSelectTab('maintenance')} className="text-xs text-amber-400 hover:underline">
              {t('ov_view_all')}
            </button>
          }
          bodyClassName="space-y-2"
        >
          {maintenanceLogs.length === 0 ? (
            <div className="text-xs text-slate-500 text-center py-4">{t('ov_no_logs_yet')}</div>
          ) : (
            maintenanceLogs.slice(0, 3).map((m, idx) => (
              <MetricRow
                key={idx}
                icon={<Wrench className="w-4 h-4" />}
                label={m.title}
                sub={`${formatDate(m.serviceDate, lang)} — ${fmtInt(m.odometer)} ${t('unit_km')}`}
                trailing={
                  <span className="text-base font-bold text-slate-100 font-mono tabular-nums">
                    {fmtMoney(m.totalCost)} <span className="text-xs font-normal text-slate-400">{t('unit_currency')}</span>
                  </span>
                }
              />
            ))
          )}
        </SectionCard>
      </div>
    </div>
  );
};
