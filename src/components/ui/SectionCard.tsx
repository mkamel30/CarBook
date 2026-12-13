import React from 'react';

/**
 * Section header → card → rows: the grouping primitive every tab uses so a
 * screen reads as named sections instead of a flat pile of equal-weight cards.
 */
export interface SectionCardProps {
  icon?: React.ReactNode;
  title: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}

export const SectionCard: React.FC<SectionCardProps> = ({
  icon,
  title,
  action,
  children,
  className = '',
  bodyClassName = '',
}) => (
  <section className={`rounded-2xl border border-slate-800 bg-slate-950 p-4 ${className}`}>
    <header className="mb-3 flex items-center justify-between gap-2">
      <h3 className="flex items-center gap-2 text-xs font-semibold text-slate-200">
        {icon}
        {title}
      </h3>
      {action}
    </header>
    <div className={bodyClassName}>{children}</div>
  </section>
);