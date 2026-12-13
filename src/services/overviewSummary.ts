/**
 * Pure selectors for the dashboard hero + trends card. Kept here (not in the
 * tab) so the month framing, last-fill provenance and consumption delta are
 * unit-testable without a DOM.
 */
export interface OverviewSummary {
  monthFuelCost: number;
  monthMaintCost: number;
  monthTotal: number;
  lastFuelPrice: number | null;
  lastFuelDate: string | null;
  lastConsumption: number | null;
  avgConsumption: number | null;
  prevConsumption: number | null;
  changePct: number | null;
  series: { date: string; value: number }[];
}

export function summarizeOverview(
  fuelLogs: any[],
  maintenanceLogs: any[],
  now: Date = new Date(),
): OverviewSummary {
  const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const inMonth = (iso: string | undefined) => Boolean(iso && iso.slice(0, 7) === monthKey);

  const monthFuelCost = fuelLogs.filter((f) => inMonth(f.fillDate)).reduce((s, f) => s + (Number(f.totalCost) || 0), 0);
  const monthMaintCost = maintenanceLogs.filter((m) => inMonth(m.serviceDate)).reduce((s, m) => s + (Number(m.totalCost) || 0), 0);

  const sorted = [...fuelLogs].sort((a, b) => String(a.fillDate).localeCompare(String(b.fillDate)));
  const last = sorted[sorted.length - 1] ?? null;
  const withConsumption = sorted.filter((f) => Number(f.litersPer100Km) > 0);
  const series = withConsumption.map((f) => ({ date: f.fillDate, value: Number(f.litersPer100Km) }));
  const lastConsumption = series.length ? series[series.length - 1].value : null;
  const prevConsumption = series.length > 1 ? series[series.length - 2].value : null;
  const avgConsumption = series.length
    ? Number((series.reduce((s, p) => s + p.value, 0) / series.length).toFixed(2))
    : null;
  const changePct =
    lastConsumption !== null && prevConsumption !== null && prevConsumption > 0
      ? Number((((lastConsumption - prevConsumption) / prevConsumption) * 100).toFixed(1))
      : null;

  return {
    monthFuelCost,
    monthMaintCost,
    monthTotal: monthFuelCost + monthMaintCost,
    lastFuelPrice: last ? Number(last.pricePerLiter) || null : null,
    lastFuelDate: last ? last.fillDate : null,
    lastConsumption,
    avgConsumption,
    prevConsumption,
    changePct,
    series,
  };
}