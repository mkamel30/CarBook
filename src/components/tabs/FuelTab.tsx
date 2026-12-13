import React from 'react';
import { PlusCircle, FileSpreadsheet, Edit2, Trash2 } from 'lucide-react';
import { useTranslation } from '@/i18n/context';
import { formatDate } from '@/i18n/util';
import { fmtConsumption, fmtInt, fmtLiters, fmtMoney } from '@/services/numbers';
import { exportFuelToExcel } from '@/services/exportExcel';
import { useFileSaver } from '@/hooks/useFileSaver';
import { Timeline } from '@/components/ui/Timeline';
import { useVehicleTimeline } from '@/hooks/useVehicleTimeline';

export interface FuelTabProps {
  selectedVehicle: any;
  fuelLogs: any[];
  onOpenAddFuel: () => void;
  onOpenEditFuel: (log: any) => void;
  onDeleteFuel: (id: string) => void;
}

export const FuelTab: React.FC<FuelTabProps> = ({
  selectedVehicle,
  fuelLogs,
  onOpenAddFuel,
  onOpenEditFuel,
  onDeleteFuel,
}) => {
  const { t, lang } = useTranslation();
  const saver = useFileSaver();
  const timelineGroups = useVehicleTimeline(fuelLogs, []);

  return (
    <div className="space-y-4">
      {/* Tab Header (Responsive) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base sm:text-lg font-bold text-slate-100">{t('fuel_title')}</h2>
            <span className="text-xs font-mono bg-amber-500/15 text-amber-400 px-2 py-0.5 rounded-full font-bold">
              {fuelLogs.length}
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-0.5 hidden sm:block">{t('fuel_desc')}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => { void exportFuelToExcel(selectedVehicle, fuelLogs, lang, saver.deliverWorkbook); }}
            className="bg-slate-900 hover:bg-slate-800 text-emerald-400 hover:text-emerald-300 border border-slate-800 hover:border-emerald-500/50 px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 transition active:scale-95"
            title={t('rep_btn_excel_fuel')}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t('rep_btn_excel_fuel')}</span>
            <span className="sm:hidden">Excel</span>
          </button>
          <button
            onClick={onOpenAddFuel}
            className="bg-amber-500 hover:bg-amber-600 text-slate-950 px-3.5 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 transition active:scale-95 shadow-sm"
          >
            <PlusCircle className="w-3.5 h-3.5" /> {t('fuel_btn_new')}
          </button>
        </div>
      </div>

      {/* Mobile View: chronological month-grouped timeline (fuel-filtered) */}
      <div className="md:hidden">
        <Timeline
          groups={timelineGroups}
          emptyLabel={t('fuel_empty_state')}
          onEdit={(entry) => {
            const log = fuelLogs.find((l) => String(l.id) === entry.id);
            if (log) onOpenEditFuel(log);
          }}
          onDelete={(entry) => onDeleteFuel(entry.id)}
        />
      </div>

      {/* Desktop View: Full Grid Table with horizontal scroll */}
      <div className="hidden md:block bg-slate-950 border border-slate-800 rounded-xl overflow-x-auto table-scrollbar shadow-inner">
        <table className="w-full min-w-[760px] text-start text-xs">
          <thead className="bg-slate-900 border-b border-slate-800 text-slate-400">
            <tr>
              <th className="p-3 text-start">{t('fuel_th_date')}</th>
              <th className="p-3 text-start">{t('fuel_th_odometer')}</th>
              <th className="p-3 text-start">{t('fuel_th_liters')}</th>
              <th className="p-3 text-start">{t('fuel_th_price_per_l')}</th>
              <th className="p-3 text-start">{t('fuel_th_total_cost')}</th>
              <th className="p-3 text-start">{t('fuel_th_consumption')}</th>
              <th className="p-3 text-start">{t('fuel_th_cost_per_km')}</th>
              <th className="p-3 text-start">{t('fuel_th_type')}</th>
              <th className="p-3 text-start">{t('fuel_th_notes')}</th>
              <th className="p-3 text-center">{t('fuel_th_actions')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800 text-slate-300">
            {fuelLogs.length === 0 ? (
              <tr>
                <td colSpan={10} className="p-6 text-center text-xs text-slate-500">
                  {t('fuel_empty_state')}
                </td>
              </tr>
            ) : (
              fuelLogs.map((log, idx) => (
                <tr key={idx} className="hover:bg-slate-900/50">
                  <td className="p-3 font-mono">{formatDate(log.fillDate, lang)}</td>
                  <td className="p-3 font-semibold text-amber-400 font-mono">
                    {fmtInt(log.odometer)} {t('unit_km')}
                  </td>
                  <td className="p-3 font-mono">
                    {fmtLiters(log.liters)} {t('unit_liter')}
                  </td>
                  <td className="p-3 font-mono">
                    {fmtMoney(log.pricePerLiter)} {t('unit_currency')}
                  </td>
                  <td className="p-3 font-bold font-mono">
                    {fmtMoney(log.totalCost)} {t('unit_currency')}
                  </td>
                  <td className="p-3">
                    {log.litersPer100Km ? (
                      <span className="bg-emerald-950/70 text-emerald-400 border border-emerald-800/60 px-2 py-0.5 rounded font-mono font-bold">
                        {fmtConsumption(log.litersPer100Km)} {t('unit_l_per_100km')}
                      </span>
                    ) : (
                      <span className="text-slate-500 text-xs">—</span>
                    )}
                  </td>
                  <td className="p-3">
                    {log.costPerKm ? (
                      <span className="bg-amber-950/60 text-amber-300 border border-amber-800/50 px-2 py-0.5 rounded font-mono font-bold">
                        {fmtMoney(log.costPerKm)} {t('unit_currency')}/{t('unit_km')}
                      </span>
                    ) : (
                      <span className="text-slate-500">—</span>
                    )}
                  </td>
                  <td className="p-3">
                    <span
                      className={`px-2 py-0.5 rounded text-xs ${
                        log.isFullTank ? 'bg-emerald-950 text-emerald-400' : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {log.isFullTank ? t('fuel_full_badge') : t('fuel_partial_badge')}
                    </span>
                  </td>
                  <td className="p-3 text-slate-400">{log.notes || '—'}</td>
                  <td className="p-3 text-center">
                    <div className="flex items-center justify-center gap-2">
                      <button
                        onClick={() => onOpenEditFuel(log)}
                        className="text-amber-400 hover:text-amber-300 p-1 rounded hover:bg-slate-800 transition"
                        title={t('btn_edit')}
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => onDeleteFuel(log.id)}
                        className="text-rose-400 hover:text-rose-300 p-1 rounded hover:bg-slate-800 transition"
                        title={t('btn_delete')}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
