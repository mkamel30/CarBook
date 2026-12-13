import { describe, it, expect } from 'vitest';
import { summarizeOverview } from '@/services/overviewSummary';

const NOW = new Date(2026, 11, 13);
const fuel = [
  { fillDate: '2026-10-15', totalCost: 830, pricePerLiter: 20.75, litersPer100Km: 7.1 },
  { fillDate: '2026-11-20', totalCost: 934.5, pricePerLiter: 22.25, litersPer100Km: 7.54 },
  { fillDate: '2026-12-11', totalCost: 854.4, pricePerLiter: 22.25, litersPer100Km: 6.62 },
];
const maint = [{ serviceDate: '2026-12-11', totalCost: 1800 }];

describe('overview summary selectors', () => {
  it('sums only the current month for the hero card', () => {
    const s = summarizeOverview(fuel, maint, NOW);
    expect(s.monthFuelCost).toBe(854.4);
    expect(s.monthMaintCost).toBe(1800);
    expect(s.monthTotal).toBe(2654.4);
  });

  it('reports the last fill price and date as provenance', () => {
    const s = summarizeOverview(fuel, maint, NOW);
    expect(s.lastFuelPrice).toBe(22.25);
    expect(s.lastFuelDate).toBe('2026-12-11');
  });

  it('builds a chronological consumption series and the delta vs previous fill', () => {
    const s = summarizeOverview(fuel, maint, NOW);
    expect(s.series.map((p) => p.value)).toEqual([7.1, 7.54, 6.62]);
    expect(s.lastConsumption).toBe(6.62);
    expect(s.prevConsumption).toBe(7.54);
    expect(s.changePct).toBe(-12.2);
    expect(s.avgConsumption).toBe(7.09);
  });

  it('sorts unsorted input instead of trusting array order', () => {
    const s = summarizeOverview([fuel[2], fuel[0], fuel[1]], [], NOW);
    expect(s.lastFuelDate).toBe('2026-12-11');
    expect(s.series[0].date).toBe('2026-10-15');
  });

  it('degrades to nulls and an empty series with no logs', () => {
    const s = summarizeOverview([], [], NOW);
    expect(s.monthTotal).toBe(0);
    expect(s.lastFuelPrice).toBeNull();
    expect(s.lastFuelDate).toBeNull();
    expect(s.changePct).toBeNull();
    expect(s.series).toEqual([]);
  });

  it('ignores fills without a consumption figure in the trend series', () => {
    const s = summarizeOverview([{ fillDate: '2026-12-01', totalCost: 100, pricePerLiter: 20 }], [], NOW);
    expect(s.series).toEqual([]);
    expect(s.lastConsumption).toBeNull();
    expect(s.lastFuelPrice).toBe(20);
  });
});