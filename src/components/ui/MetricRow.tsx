import React from 'react';

/**
 * The single row grammar for every metric surface (dashboard stats, log rows,
 * calculator inputs): icon chip + small label + one big tabular value + a
 * trailing unit/amount slot. Surfaces compose this instead of hand-rolling
 * row markup, so hierarchy stays identical everywhere.
 */
export interface MetricRowProps {
  icon?: React.ReactNode;
  label: React.ReactNode;
  value?: React.ReactNode;
  sub?: React.ReactNode;
  trailing?: React.ReactNode;
  tone?: 'amber' | 'emerald' | 'slate' | 'rose';
  className?: string;
}

const TONE: Record<NonNullable<MetricRowProps['tone']>, string> = {
  amber: 'text-amber-400',
  emerald: 'text-emerald-400',
  slate: 'text-slate-100',
  rose: 'text-rose-300',
};

export const MetricRow: React.FC<MetricRowProps> = ({
  icon,
  label,
  value,
  sub,
  trailing,
  tone = 'slate',
  className = '',
}) => (
  <div className={`flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/70 p-3 ${className}`}>
    {icon ? (
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-amber-500/25 bg-amber-500/10 text-amber-400">
        {icon}
      </span>
    ) : null}
    <div className="min-w-0 flex-1">
      <div className="text-xs text-slate-400">{label}</div>
      {value != null ? (
        <div className={`text-lg font-bold font-mono tabular-nums ${TONE[tone]}`}>{value}</div>
      ) : null}
      {sub ? <div className="mt-0.5 text-xs text-slate-400">{sub}</div> : null}
    </div>
    {trailing ? <div className="shrink-0 text-end">{trailing}</div> : null}
  </div>
);