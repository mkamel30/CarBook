import React from 'react';
import { Fuel, X } from 'lucide-react';
import { useTranslation } from '@/i18n/context';
import { Modal } from '@/components/ui/Modal';

export interface FuelLogModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingFuelId: string | null;
  fuelForm: {
    fillDate: string;
    odometer: number;
    liters: number;
    pricePerLiter: number;
    totalCost: number;
    isFullTank: boolean;
    notes: string;
  };
  setFuelForm: React.Dispatch<React.SetStateAction<any>>;
  selectedFuelType: string;
  setSelectedFuelType: (typeId: string) => void;
  settings: any;
  onSaveFuel: (e: React.FormEvent) => void;
  /** Lower bound for a brand new record: the odometer cannot run backwards. */
  minOdometer?: number;
  /** Blocks a second submit while the first is still in flight. */
  saving?: boolean;
}

export const FuelLogModal: React.FC<FuelLogModalProps> = ({
  isOpen,
  onClose,
  editingFuelId,
  fuelForm,
  setFuelForm,
  selectedFuelType,
  setSelectedFuelType,
  settings,
  onSaveFuel, saving, minOdometer,
}) => {
  const { t } = useTranslation();

  if (!isOpen) return null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      position="center"
      panelClassName="max-w-md"
      ariaLabel={editingFuelId ? t('modal_fuel_edit_title') : t('modal_fuel_new_title')}
    >
      <div className="flex items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-300">
            <Fuel className="h-4 w-4" />
          </span>
          <h3 className="truncate text-sm font-bold text-slate-100">
            {editingFuelId ? t('modal_fuel_edit_title') : t('modal_fuel_new_title')}
          </h3>
        </div>
        {/* -1 keeps the dialog's open-focus on the odometer (the first real field)
            and keeps Tab inside the values being typed. */}
        <button
          tabIndex={-1}
          onClick={onClose}
          aria-label={t('btn_cancel')}
          className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-800/60 hover:text-slate-100"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <form onSubmit={onSaveFuel} className="space-y-3">
        {/* Pump-first: the odometer is the only number that must be caught from
            the dashboard, so it gets the full width, the largest type and the
            initial focus + numeric keypad. */}
        <div className="rounded-2xl border border-amber-500/40 bg-gradient-to-b from-amber-500/10 to-amber-500/5 p-3 space-y-1.5 focus-within:border-amber-500">
          <div className="flex items-baseline justify-between gap-2">
            <label htmlFor="fuel-odometer" className="text-xs font-bold text-amber-300">
              {t('fuel_th_odometer')} ({t('unit_km')})
            </label>
            {minOdometer ? (
              <span className="rounded-full border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 text-[10px] font-mono text-amber-200">
                {t('fuel_hint_prev_reading', { odo: minOdometer })}
              </span>
            ) : null}
          </div>
          <input
            id="fuel-odometer"
            required
            type="number"
            inputMode="numeric"
            min={minOdometer ?? 0}
            className="w-full bg-transparent border-0 px-0 py-1 text-3xl font-bold font-mono tabular-nums text-slate-50 outline-none"
            value={fuelForm.odometer || ''}
            onChange={(e) => setFuelForm({ ...fuelForm, odometer: Number(e.target.value) })}
          />
        </div>

        {/* The two numbers the pump actually gives you. */}
        <div className="grid grid-cols-2 gap-2">
          <div className="flex flex-col rounded-xl border border-amber-500/30 bg-amber-500/[0.045] p-3 focus-within:border-amber-500">
            <label htmlFor="fuel-liters" className="mb-1 block min-h-8 text-xs leading-4 text-slate-300">
              {t('modal_fuel_liters_label')}
            </label>
            <input
              id="fuel-liters"
              required
              type="number"
              inputMode="decimal"
              step="any"
              min="0"
              placeholder="40.5"
              className="mt-auto w-full bg-transparent border-0 px-0 py-1 text-2xl font-bold font-mono tabular-nums text-slate-50 outline-none"
              value={fuelForm.liters || ''}
              onChange={(e) => {
                const val = e.target.value;
                const liters = val === '' ? 0 : Number(val);
                const price = fuelForm.pricePerLiter;
                const totalCost =
                  price > 0 && liters > 0 ? Number((liters * price).toFixed(2)) : fuelForm.totalCost;
                setFuelForm({ ...fuelForm, liters, totalCost });
              }}
            />
          </div>
          <div className="flex flex-col rounded-xl border border-slate-700 bg-slate-900/70 p-3 focus-within:border-amber-500">
            <label htmlFor="fuel-total" className="mb-1 block min-h-8 text-xs leading-4 text-slate-300">
              {t('modal_fuel_total_label')}
            </label>
            <input
              id="fuel-total"
              required
              type="number"
              inputMode="decimal"
              step="any"
              min="0"
              placeholder="600"
              className="mt-auto w-full bg-transparent border-0 px-0 py-1 text-2xl font-bold font-mono tabular-nums text-slate-50 outline-none"
              value={fuelForm.totalCost || ''}
              onChange={(e) => {
                const val = e.target.value;
                const totalCost = val === '' ? 0 : Number(val);
                const price = fuelForm.pricePerLiter;
                const liters =
                  price > 0 && totalCost > 0 ? Number((totalCost / price).toFixed(3)) : fuelForm.liters;
                setFuelForm({ ...fuelForm, totalCost, liters });
              }}
            />
          </div>
        </div>

        <div className="flex min-h-12 items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/70 px-3 focus-within:border-amber-500">
          <label htmlFor="fuel-price" className="text-xs text-slate-300">
            {t('modal_fuel_price_label')}
          </label>
          <input
            id="fuel-price"
            required
            type="number"
            inputMode="decimal"
            step="any"
            min="0"
            placeholder="15.00"
            className="w-28 bg-transparent border-0 px-0 py-0 text-right text-lg font-bold font-mono tabular-nums text-slate-50 outline-none"
            value={fuelForm.pricePerLiter || ''}
            onChange={(e) => {
              const val = e.target.value;
              const price = val === '' ? 0 : Number(val);
              let newTotal = fuelForm.totalCost;
              if (price > 0 && fuelForm.liters > 0) {
                newTotal = Number((fuelForm.liters * price).toFixed(2));
              }
              setFuelForm({ ...fuelForm, pricePerLiter: price, totalCost: newTotal });
            }}
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col">
            <label htmlFor="fuel-date" className="mb-1 block text-xs text-slate-300">{t('fuel_th_date')}</label>
            <input
              id="fuel-date"
              required
              type="date"
              className="h-11 w-full bg-slate-900 border border-slate-700 rounded-xl px-2 py-0 text-xs text-slate-200 outline-none focus:border-amber-500"
              value={fuelForm.fillDate}
              onChange={(e) => setFuelForm({ ...fuelForm, fillDate: e.target.value })}
            />
          </div>
          {/* Fuel Type Dropdown Selector */}
          {settings.fuelTypes && settings.fuelTypes.length > 0 ? (
            <div className="flex flex-col">
              <label htmlFor="fuel-type" className="mb-1 block text-xs text-slate-300">{t('modal_fuel_type_label')}</label>
              <select
                id="fuel-type"
                className="h-11 w-full bg-slate-900 border border-slate-700 rounded-xl px-2 py-0 text-xs text-slate-200 outline-none focus:border-amber-500"
                value={selectedFuelType}
                onChange={(e) => {
                  const typeId = e.target.value;
                  setSelectedFuelType(typeId);
                  const matched = settings.fuelTypes?.find((ft: any) => ft.id === typeId);
                  if (matched) {
                    const price = matched.price;
                    const totalCost =
                      fuelForm.liters > 0 ? Number((fuelForm.liters * price).toFixed(2)) : fuelForm.totalCost;
                    setFuelForm({
                      ...fuelForm,
                      pricePerLiter: price,
                      totalCost,
                      notes: matched.name,
                    });
                  }
                }}
              >
                <option value="custom" disabled={Boolean(selectedFuelType && selectedFuelType !== 'custom')}>
                  {t('fuel_select_grade')}
                </option>
                {settings.fuelTypes.map((ft: any) => (
                  <option key={ft.id} value={ft.id}>
                    {ft.name} — ({ft.price} {t('unit_currency')}/{t('unit_liter')})
                  </option>
                ))}
                <option value="custom">
                  {t('fuel_custom_price')}
                </option>
              </select>
            </div>
          ) : null}
        </div>

        <label htmlFor="fullTank" className="flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/70 px-3">
          <input
            id="fullTank"
            type="checkbox"
            checked={fuelForm.isFullTank}
            onChange={(e) => setFuelForm({ ...fuelForm, isFullTank: e.target.checked })}
            className="h-4 w-4 accent-amber-500"
          />
          <span className="text-xs text-slate-300">{t('modal_fuel_full_tank_checkbox')}</span>
        </label>

        <div className="flex flex-col">
          <label htmlFor="fuel-notes" className="mb-1 block text-xs text-slate-300">{t('modal_fuel_notes_label')}</label>
          <input
            id="fuel-notes"
            type="text"
            placeholder={t('ph_station_note')}
            className="h-11 w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-0 text-xs text-slate-200 outline-none focus:border-amber-500"
            value={fuelForm.notes}
            onChange={(e) => setFuelForm({ ...fuelForm, notes: e.target.value })}
          />
        </div>

        <div className="pt-1 space-y-2">
          <button
            type="submit"
            disabled={saving}
            className="w-full bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold px-4 py-3 rounded-xl text-sm transition disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {editingFuelId ? t('modal_fuel_btn_update') : t('modal_fuel_btn_save')}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="w-full py-1 text-xs text-slate-400 hover:text-slate-200"
          >
            {t('btn_cancel')}
          </button>
        </div>
      </form>
    </Modal>
  );
};
