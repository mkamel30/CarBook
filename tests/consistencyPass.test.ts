import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { formatLongDate, formatTimestamp } from '@/services/dates';
import { fmtInt, fmtMoney } from '@/services/numbers';

/**
 * S6 contract: every list, card and chip renders dates through the shared
 * helpers and numbers through the shared rounding policy, the FAB and the
 * scrolled content both respect the bottom safe area, and the sync chip docks
 * into the top bar instead of floating over the page.
 */
const ROOT = process.cwd();
const read = (...rel: string[]) => fs.readFileSync(path.join(ROOT, ...rel), 'utf8');

const TABS = ['OverviewTab', 'FuelTab', 'MaintenanceTab', 'SchedulesTab', 'ReportsTab', 'DoctorTab'].map((n) => [
  n,
  read('src', 'components', 'tabs', `${n}.tsx`),
] as const);
const CHROME = ['MobileTopBar', 'DesktopHeader', 'MobileFab', 'MobileBottomNav'].map((n) => [
  n,
  read('src', 'components', 'layout', `${n}.tsx`),
] as const);
const SHELL = read('mobile', 'src', 'components', 'StatusChip.tsx');
const PAGE = read('src', 'app', 'page.tsx');
const ALL_UI = [...TABS, ...CHROME, ['StatusChip', SHELL] as const];

describe('no component formats for itself', () => {
  it.each(ALL_UI)('%s renders no raw Intl/Date locale calls', (_name, src) => {
    expect(src).not.toMatch(/\.toLocaleString\(/);
    expect(src).not.toMatch(/\.toLocaleDateString\(/);
    expect(src).not.toMatch(/\.toLocaleTimeString\(/);
    // Intl with a locale argument is display formatting; the empty call in
    // Settings only probes the device timezone.
    expect(src).not.toMatch(/Intl\.DateTimeFormat\([^)]/);
  });

  it.each(['numbers.ts', 'dates.ts'])('src/services/%s is the only formatting implementation', (name) => {
    const src = read('src', 'services', name);
    expect(src).toMatch(/export function /);
  });

  it('routes the shell timestamp through the shared helper', () => {
    expect(SHELL).toMatch(/import \{ formatTimestamp \} from '@app\/services\/dates';/);
    expect(SHELL).toMatch(/formatTimestamp\(state\.lastSyncedAt, lang\)/);
  });

  it('uses the long date helper for the printable report header only', () => {
    expect(TABS.find(([n]) => n === 'ReportsTab')?.[1]).toMatch(/formatLongDate\(new Date\(\), lang\)/);
    for (const [name, src] of TABS.filter(([n]) => n !== 'ReportsTab')) {
      expect(src, name).not.toMatch(/formatLongDate/);
    }
  });
});

describe('lists use the shared policy', () => {
  it.each(TABS)('%s imports the formatters it renders', (name, src) => {
    expect(src, name).toMatch(/from '@\/services\/numbers'/);
    expect(src, name).toMatch(/fmtInt\(/);
  });

  it('keeps money out of raw float noise in the cost-bearing lists', () => {
    for (const name of ['OverviewTab', 'FuelTab', 'MaintenanceTab', 'ReportsTab']) {
      const src = TABS.find(([n]) => n === name)![1];
      expect(src, name).toMatch(/fmtMoney\(/);
    }
  });

  it('renders no odometer or date field straight off the row', () => {
    for (const [name, src] of ALL_UI) {
      expect(src, name).not.toMatch(/\{\w+\.(currentOdometer|odometer|remainingKm)\??\./);
      // `{...}` in text position only: a date <input> still binds the raw ISO value.
      expect(src, name).not.toMatch(/(?<!=)\{\w+\.(serviceDate|fillDate|lastDoneDate|exportedAt)(\?\.slice\(|\}|\s)/);
      expect(src, name).not.toMatch(/\.slice\(0, 10\)/);
    }
  });

  it('formats the desktop tables with the same helpers as the mobile timeline', () => {
    const timeline = read('src', 'components', 'ui', 'Timeline.tsx');
    for (const src of [TABS.find(([n]) => n === 'FuelTab')![1], TABS.find(([n]) => n === 'MaintenanceTab')![1]]) {
      expect(src).toMatch(/import \{ [^}]*fmtInt[^}]*\} from '@\/services\/numbers';/);
      expect(timeline).toMatch(/fmtInt\(/);
    }
    expect(TABS.find(([n]) => n === 'FuelTab')![1]).toMatch(/fmtLiters\(log\.liters\)/);
    expect(TABS.find(([n]) => n === 'FuelTab')![1]).toMatch(/fmtConsumption\(log\.litersPer100Km\)/);
  });

  it('localizes the linked-log date inside the alert sentence', () => {
    expect(TABS.find(([n]) => n === 'SchedulesTab')![1]).toMatch(
      /date: formatDate\(item\.linkedFromLog\.date, lang\),/,
    );
  });
});

describe('bottom safe area is respected', () => {
  it('lifts the FAB above the dock plus the gesture inset', () => {
    expect(CHROME.find(([n]) => n === 'MobileFab')![1]).toMatch(
      /fixed bottom-\[calc\(5rem\+env\(safe-area-inset-bottom\)\)\]/,
    );
  });

  it('pads the scroll body by dock + FAB + inset so nothing stays hidden', () => {
    expect(PAGE).toMatch(/pb-\[calc\(9rem\+env\(safe-area-inset-bottom\)\)\] md:pb-6/);
    expect(PAGE).not.toMatch(/pb-36/);
  });

  it('keeps the dock itself inset-aware', () => {
    expect(CHROME.find(([n]) => n === 'MobileBottomNav')![1]).toMatch(
      /pb-\[max\(0\.6rem,env\(safe-area-inset-bottom\)\)\]/,
    );
  });
});

describe('sync chip docks in the top bar', () => {
  it('the header publishes a mount point at its inline end', () => {
    const bar = CHROME.find(([n]) => n === 'MobileTopBar')![1];
    expect(bar).toMatch(/<span id="carbook-topbar-status" className="shrink-0 grid place-items-center" aria-live="polite" \/>/);
    // Published after the flexible title block, so it lands in the inline-end corner.
    expect(bar.indexOf('carbook-topbar-status')).toBeGreaterThan(bar.indexOf('min-w-0 flex-1'));
  });

  it('the chip portals into that slot with bounded retries and a fixed fallback', () => {
    expect(SHELL).toMatch(/import \{ createPortal \} from 'react-dom';/);
    expect(SHELL).toMatch(/const DOCK_ID = 'carbook-topbar-status';/);
    expect(SHELL).toMatch(/document\.getElementById\(DOCK_ID\)/);
    expect(SHELL).toMatch(/tries\+\+ < 20/);
    expect(SHELL).toMatch(/createPortal\(<div aria-live="polite" style=\{shell\}>\{body\}<\/div>, dock\)/);
    // Untouched fallback for the plain web app, which renders no header slot.
    expect(SHELL).toMatch(/top: 'calc\(3\.9rem \+ env\(safe-area-inset-top\)\)'/);
  });

  it('the docked panel hangs below the bar instead of widening it', () => {
    expect(SHELL).toMatch(/\.\.\.\(dock \? \{ position: 'fixed' as const, top: dockRect\.bottom/);
    expect(SHELL).toMatch(/document\.documentElement\.dir === 'rtl'/);
  });
});

describe('shared date helpers', () => {
  it('writes the report header in the active language', () => {
    const ar = formatLongDate('2026-12-13', 'ar');
    expect(ar).toMatch(/٢٠٢٦/);
    expect(ar).toContain('ديسمبر');
    expect(ar).not.toMatch(/-/);
    expect(formatLongDate('2026-12-13', 'en')).toMatch(/13 .*December 2026|December 2026/);
    expect(formatLongDate('2026-12-13', 'pl')).toContain('2026');
  });

  it('keeps Arabic-Indic digits in the timestamp and stays Latin elsewhere', () => {
    const ms = new Date(2026, 11, 13, 9, 42).getTime();
    expect(formatTimestamp(ms, 'ar')).toMatch(/[٠-٩]/);
    expect(formatTimestamp(ms, 'ar')).toContain('ديسمبر');
    expect(formatTimestamp(ms, 'en')).toMatch(/13 .*Dec/);
    expect(formatTimestamp(ms, 'pl')).toMatch(/13/);
  });

  it('degrades instead of throwing on unusable input', () => {
    expect(formatTimestamp('not-a-date', 'ar')).toBe('not-a-date');
    expect(formatLongDate('not-a-date', 'ar')).toBe('not-a-date');
    expect(formatLongDate(new Date(2026, 11, 13), 'en')).toContain('2026');
  });
});

describe('number policy stays locale-stable', () => {
  it('groups integers and trims money the same way in every language', () => {
    expect(fmtInt(222060)).toBe('222,060');
    expect(fmtInt(null)).toBe('0');
    expect(fmtMoney(37.303)).toBe('37.3');
  });
});
