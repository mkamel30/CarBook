import React from 'react';
import { ChevronDown } from 'lucide-react';
import { useTranslation } from '@/i18n/context';
import { Menu, MenuItem } from '@/components/ui/Menu';
import { fmtInt } from '@/services/numbers';

export interface MobileTopBarProps {
  vehicles: any[];
  selectedVehicle: any | null;
  onSelectVehicle: (v: any | null) => void;
}

const vehicleLine = (v: any) => `${v.name} • ${v.licensePlate || `${v.make} ${v.model}`}`;

/**
 * S4: the top bar carries vehicle identity only. Language, settings, alerts and
 * the account moved to the grouped drawer (MobileDrawer); the sync status docks
 * here in S6. Keeping this row to one job is what stops the title/chip overlap
 * the owner measured.
 */
export const MobileTopBar: React.FC<MobileTopBarProps> = ({
  vehicles,
  selectedVehicle,
  onSelectVehicle,
}) => {
  const { t } = useTranslation();

  return (
    <header className="md:hidden sticky top-0 z-30 bg-slate-950/95 backdrop-blur-md border-b border-slate-800 px-3.5 pt-[max(0.625rem,env(safe-area-inset-top))] pb-2.5 flex items-center gap-2 shrink-0">
      <div className="w-8 h-8 rounded-xl overflow-hidden bg-slate-900 flex items-center justify-center shrink-0">
        <img src="/logo.png" alt="CarBook" className="w-8 h-8 object-cover" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <h1 className="font-bold text-xs tracking-wide">CarBook</h1>
          {selectedVehicle && (
            <span className="text-xs bg-amber-500/15 text-amber-400 font-mono font-bold px-1.5 py-0.5 rounded">
              {fmtInt(selectedVehicle.currentOdometer)} {t('unit_km')}
            </span>
          )}
        </div>

        {vehicles.length > 1 ? (
          <Menu
            triggerLabel={t('vehicle_actions_aria')}
            ariaLabel={t('nav_current_vehicle')}
            title={t('nav_current_vehicle')}
            align="start"
            containerClassName="min-w-0 max-w-full"
            triggerClassName="flex items-center gap-1 max-w-full min-w-0 px-1.5 py-0.5 -mx-1 rounded-lg border border-slate-800 bg-slate-900/70 text-xs text-slate-300 font-medium active:scale-95 transition"
            triggerContent={
              <>
                <span className="min-w-0 truncate">
                  {selectedVehicle ? vehicleLine(selectedVehicle) : t('app_select_prompt')}
                </span>
                <ChevronDown className="w-3 h-3 text-amber-400 shrink-0" />
              </>
            }
          >
            {vehicles.map((v) => (
              <MenuItem key={v.id} selected={v.id === selectedVehicle?.id} onClick={() => onSelectVehicle(v)}>
                {vehicleLine(v)}
              </MenuItem>
            ))}
          </Menu>
        ) : selectedVehicle ? (
          <span className="text-xs text-slate-300 font-medium truncate block">
            {vehicleLine(selectedVehicle)}
          </span>
        ) : (
          <span className="text-xs text-slate-400">{t('app_select_prompt')}</span>
        )}
      </div>
      {/* Mount point that the mobile sync chip portals into; stays empty on web. */}
      <span id="carbook-topbar-status" className="shrink-0 grid place-items-center" aria-live="polite" />
    </header>
  );
};
