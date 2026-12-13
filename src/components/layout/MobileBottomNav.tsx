import React from 'react';
import { Gauge, Fuel, Wrench, Sparkles, MoreHorizontal } from 'lucide-react';
import { useTranslation } from '@/i18n/context';

export interface MobileBottomNavProps {
  activeTab: string;
  onSelectTab: (tab: any) => void;
  onOpenDrawer: () => void;
}

/**
 * Four labeled destinations plus the drawer trigger. Short labels (the navtab_*
 * keys) exist so nothing wraps at 360 px; the long dictionary names stay in the
 * drawer and the sidebar. The active pill carries icon AND label (the plain label
 * below is dropped then), per the M3 navigation-bar pattern the owner asked for.
 */
const DESTINATIONS = [
  { tab: 'overview', icon: Gauge, labelKey: 'navtab_overview' },
  { tab: 'fuel', icon: Fuel, labelKey: 'navtab_fuel' },
  { tab: 'maintenance', icon: Wrench, labelKey: 'navtab_maintenance' },
  { tab: 'doctor', icon: Sparkles, labelKey: 'navtab_doctor' },
] as const;

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  activeTab,
  onSelectTab,
  onOpenDrawer,
}) => {
  const { t } = useTranslation();
  const longTailActive = !DESTINATIONS.some((d) => d.tab === activeTab);

  const item = ({
    key,
    icon: Icon,
    labelKey,
    onClick,
    active,
  }: {
    key: string;
    icon: React.ComponentType<{ className?: string }>;
    labelKey: string;
    onClick: () => void;
    active: boolean;
  }) => (
    <button
      key={key}
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className="flex min-h-[3.25rem] min-w-0 flex-1 flex-col items-center justify-center gap-0.5 py-1 active:scale-95 transition"
    >
      <span
        className={`flex h-8 max-w-full items-center justify-center gap-1 rounded-full px-1 transition-all ${
          active ? 'bg-amber-500/20 text-amber-400' : 'text-slate-400'
        }`}
      >
        <Icon className="w-4 h-4 shrink-0" />
        {active ? <span className="truncate text-xs font-bold">{t(labelKey)}</span> : null}
      </span>
      {active ? null : (
        <span className="w-full truncate text-center text-xs text-slate-400">{t(labelKey)}</span>
      )}
    </button>
  );

  return (
    <nav className="m3-bottom-nav md:hidden fixed bottom-0 inset-x-0 bg-slate-950/95 backdrop-blur-lg border-t border-slate-800 z-30 flex items-center justify-around px-1 pt-1.5 pb-[max(0.6rem,env(safe-area-inset-bottom))] shadow-2xl print:hidden">
      {DESTINATIONS.map((d) =>
        item({
          key: d.tab,
          icon: d.icon,
          labelKey: d.labelKey,
          onClick: () => onSelectTab(d.tab),
          active: activeTab === d.tab,
        }),
      )}
      {item({
        key: 'more',
        icon: MoreHorizontal,
        labelKey: 'navtab_more',
        onClick: onOpenDrawer,
        active: longTailActive,
      })}
    </nav>
  );
};
