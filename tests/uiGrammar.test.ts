import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

/**
 * S1/S2 contract: one row grammar (MetricRow) inside named sections
 * (SectionCard), a hero month card, a trends sparkline and a dismissible
 * banner. The repo has no DOM test environment, so this pins the source
 * shape; behaviour lives in tests/overviewSummary.test.ts and
 * tests/datesNumbers.test.ts.
 */
const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const OVERVIEW = read('src/components/tabs/OverviewTab.tsx');
const ROW = read('src/components/ui/MetricRow.tsx');
const CARD = read('src/components/ui/SectionCard.tsx');
const SPARK = read('src/components/ui/Sparkline.tsx');

describe('shared row and section grammar', () => {
  it('MetricRow is icon chip + small label + big tabular value + trailing slot', () => {
    expect(ROW).toMatch(/grid h-9 w-9 shrink-0 place-items-center rounded-xl/);
    expect(ROW).toMatch(/text-xs text-slate-400">\{label\}/);
    expect(ROW).toMatch(/text-lg font-bold font-mono tabular-nums/);
    expect(ROW).toMatch(/\{trailing \? <div className="shrink-0 text-end">\{trailing\}<\/div> : null\}/);
  });

  it('SectionCard is header (title + action) then body', () => {
    expect(CARD).toMatch(/<header className="mb-3 flex items-center justify-between gap-2">/);
    expect(CARD).toMatch(/\{action\}/);
  });

  it('the dashboard composes both primitives instead of bespoke cards', () => {
    expect(OVERVIEW).toMatch(/import \{ MetricRow \} from '@\/components\/ui\/MetricRow'/);
    expect(OVERVIEW).toMatch(/import \{ SectionCard \} from '@\/components\/ui\/SectionCard'/);
    expect(OVERVIEW).not.toMatch(/grid grid-cols-1 md:grid-cols-4 gap-4/);
    expect(OVERVIEW).toMatch(/<MetricRow/);
    expect(OVERVIEW).toMatch(/<SectionCard/);
  });
});

describe('dashboard hero, trends and banner', () => {
  it('hero answers this-month spend with last-price provenance', () => {
    expect(OVERVIEW).toMatch(/summarizeOverview\(fuelLogs, maintenanceLogs\)/);
    expect(OVERVIEW).toMatch(/t\('ov_hero_month_cost'\)/);
    expect(OVERVIEW).toMatch(/t\('ov_hero_last_price'\)/);
    expect(OVERVIEW).toMatch(/relativeAge\(summary\.lastFuelDate, lang\)/);
    expect(OVERVIEW).toMatch(/fmtMoney\(summary\.monthTotal\)/);
  });

  it('trends section renders the sparkline only with enough points', () => {
    expect(OVERVIEW).toMatch(/import \{ Sparkline \} from '@\/components\/ui\/Sparkline'/);
    expect(OVERVIEW).toMatch(/summary\.series\.length >= 2/);
    expect(SPARK).toMatch(/if \(series\.length < 2\) return null/);
    expect(SPARK).toMatch(/<polyline/);
    expect(SPARK).not.toMatch(/from 'recharts'|from 'chart\.js'/);
  });

  it('banner dismissal persists across sessions', () => {
    expect(OVERVIEW).toMatch(/carbook_ov_banner/);
    expect(OVERVIEW).toMatch(/t\('ov_banner_dismiss_aria'\)/);
    expect(OVERVIEW).toMatch(/typeof window !== 'undefined'/);
  });
});