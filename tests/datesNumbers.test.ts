import { describe, it, expect } from 'vitest';
import { daysBetween, relativeAge } from '@/services/dates';
import { fmtConsumption, fmtInt, fmtLiters, fmtMoney } from '@/services/numbers';

const NOW = new Date(2026, 11, 13);

describe('relative date age', () => {
  it('counts whole days from the local midnight', () => {
    expect(daysBetween('2026-12-13', NOW)).toBe(0);
    expect(daysBetween('2026-12-11', NOW)).toBe(2);
    expect(daysBetween('2026-11-20', NOW)).toBe(23);
  });

  it('speaks Arabic dual and plural forms correctly', () => {
    expect(relativeAge('2026-12-13', 'ar', NOW)).toBe('اليوم');
    expect(relativeAge('2026-12-12', 'ar', NOW)).toBe('منذ يوم');
    expect(relativeAge('2026-12-11', 'ar', NOW)).toBe('منذ يومين');
    expect(relativeAge('2026-12-08', 'ar', NOW)).toBe('منذ 5 أيام');
    expect(relativeAge('2026-11-20', 'ar', NOW)).toBe('منذ 23 يوماً');
  });

  it('falls back to English and Polish forms', () => {
    expect(relativeAge('2026-12-11', 'en', NOW)).toBe('2 days ago');
    expect(relativeAge('2026-12-12', 'en', NOW)).toBe('1 day ago');
    expect(relativeAge('2026-12-11', 'pl', NOW)).toBe('2 dni temu');
    expect(relativeAge('2026-12-12', 'pl', NOW)).toBe('wczoraj');
  });
});

describe('display rounding policy', () => {
  it('money keeps two decimals but drops trailing zeros', () => {
    expect(fmtMoney(830)).toBe('830');
    expect(fmtMoney(854.4)).toBe('854.4');
    expect(fmtMoney(184.394)).toBe('184.39');
    expect(fmtMoney(null)).toBe('0');
  });

  it('liters and consumption never show float noise', () => {
    expect(fmtLiters(37.303)).toBe('37.3');
    expect(fmtLiters(38.4)).toBe('38.4');
    expect(fmtConsumption(6.62)).toBe('6.62');
    expect(fmtConsumption(7.086)).toBe('7.09');
  });

  it('odometer readings stay grouped integers', () => {
    const s = fmtInt(222060);
    expect(s).toContain('222');
    expect(s).toContain('060');
    expect(s).not.toContain('.');
  });
});