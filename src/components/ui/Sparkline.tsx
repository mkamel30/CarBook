import React from 'react';

/** Inline-SVG sparkline; no chart dependency. Renders nothing below 2 points. */
export const Sparkline: React.FC<{ series: { date: string; value: number }[]; className?: string }> = ({
  series,
  className = '',
}) => {
  if (series.length < 2) return null;
  const values = series.map((p) => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const w = 100;
  const h = 32;
  const points = series.map((p, i) => {
    const x = (i / (series.length - 1)) * w;
    const y = h - 4 - ((p.value - min) / span) * (h - 8);
    return { x, y };
  });
  const path = points.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');
  const lastPoint = points[points.length - 1];
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className={`h-12 w-full ${className}`} aria-hidden="true">
      <polyline points={path} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={lastPoint.x} cy={lastPoint.y} r="2" fill="currentColor" />
    </svg>
  );
};