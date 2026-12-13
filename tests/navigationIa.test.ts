import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { DICTIONARIES } from '@/i18n/config';

/**
 * S4 contract: the mobile bar carries exactly four labeled destinations plus a
 * drawer trigger, the long tail lives in a grouped sheet registered on the LIFO
 * overlay stack, and the top bar is vehicle identity only. No DOM environment,
 * so this pins the source shape; the stack ordering is proven behaviourally in
 * src/components/ui/overlayStack.test.ts.
 */
const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const NAV = read('src/components/layout/MobileBottomNav.tsx');
const DRAWER = read('src/components/layout/MobileDrawer.tsx');
const TOPBAR = read('src/components/layout/MobileTopBar.tsx');
const PAGE = read('src/app/page.tsx');

describe('bottom nav: four destinations + more', () => {
  it('registers exactly the four primary tabs and the drawer trigger', () => {
    const tabs = [...NAV.matchAll(/\{ tab: '([a-z]+)'/g)].map((m) => m[1]);
    expect(tabs).toEqual(['overview', 'fuel', 'maintenance', 'doctor']);
    expect(NAV).toMatch(/onOpenDrawer/);
    expect(NAV).toMatch(/navtab_more/);
  });

  it('uses short navtab labels and an active pill that includes the label', () => {
    expect(NAV).toMatch(/navtab_overview/);
    expect(NAV).toMatch(/navtab_fuel/);
    expect(NAV).toMatch(/navtab_maintenance/);
    expect(NAV).toMatch(/navtab_doctor/);
    expect(NAV).toMatch(/\{active \? <span className="truncate text-xs font-bold">\{t\(labelKey\)\}<\/span> : null\}/);
    expect(NAV).toMatch(/aria-current=\{active \? 'page' : undefined\}/);
  });
});

describe('grouped drawer sheet', () => {
  it('joins the LIFO overlay stack so Back closes it first', () => {
    expect(DRAWER).toMatch(/import \{ useOverlayRegistration \} from '@\/components\/ui\/useOverlayRegistration'/);
    expect(DRAWER).toMatch(/useOverlayRegistration\(open, onClose\)/);
  });

  it('renders divider-separated groups for navigation, preferences and account', () => {
    expect(DRAWER).toMatch(/t\('drawer_group_navigation'\)/);
    expect(DRAWER).toMatch(/t\('drawer_group_preferences'\)/);
    expect(DRAWER).toMatch(/t\('drawer_group_account'\)/);
    expect(DRAWER).toMatch(/border-b border-slate-800/);
    expect(DRAWER).toMatch(/row\('report'/);
    expect(DRAWER).toMatch(/row\('manual'/);
    expect(DRAWER).toMatch(/row\('alerts'/);
    expect(DRAWER).toMatch(/row\('settings'/);
    expect(DRAWER).toMatch(/t\('drawer_backup'\)/);
  });

  it('keeps language switching and the account pair reachable', () => {
    expect(DRAWER).toMatch(/setLang\(l\.code\)/);
    expect(DRAWER).toMatch(/t\('btn_login_google'\)/);
    expect(DRAWER).toMatch(/t\('set_sign_out'\)/);
    expect(DRAWER).toMatch(/aria-label=\{t\('drawer_close_aria'\)\}/);
  });
});

describe('top bar reduced to vehicle identity', () => {
  it('no longer hosts language, settings, alerts or the account menu', () => {
    expect(TOPBAR).not.toMatch(/Globe/);
    expect(TOPBAR).not.toMatch(/Bell/);
    expect(TOPBAR).not.toMatch(/Settings/);
    expect(TOPBAR).not.toMatch(/LogOut/);
    expect(TOPBAR).toMatch(/selectedVehicle\.currentOdometer/);
    expect(TOPBAR).toMatch(/nav_current_vehicle/);
  });
});

describe('workbench wiring', () => {
  it('mounts the drawer and opens it from the nav', () => {
    expect(PAGE).toMatch(/import \{ MobileDrawer \} from '@\/components\/layout\/MobileDrawer'/);
    expect(PAGE).toMatch(/const \[showDrawer, setShowDrawer\] = useState\(false\)/);
    expect(PAGE).toMatch(/onOpenDrawer=\{\(\) => setShowDrawer\(true\)\}/);
    expect(PAGE).toMatch(/<MobileDrawer/);
  });
});

describe('five slots must fit a 360px bar without wrapping', () => {
  const NAV_KEYS = ['navtab_overview', 'navtab_fuel', 'navtab_maintenance', 'navtab_doctor', 'navtab_more'];

  it('keeps every Arabic nav label one short word (browser-measured clip threshold)', () => {
    for (const key of NAV_KEYS) {
      const value = DICTIONARIES.ar[key];
      expect(value, key).toBeTruthy();
      expect(value.includes(' '), `${key}="${value}" must stay one word`).toBe(false);
      expect([...value].length, `${key}="${value}" is too wide for a 70px slot`).toBeLessThanOrEqual(6);
    }
  });

  it('keeps the icon and the active label on one tight pill row', () => {
    expect(NAV).toMatch(/items-center justify-center gap-1 rounded-full px-1/);
    expect(NAV).toMatch(/<Icon className="w-4 h-4 shrink-0" \/>/);
  });
});
