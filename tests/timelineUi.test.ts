import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

/**
 * S3 contract: Fuel and Maintenance tabs are filtered views of one shared
 * month-grouped Timeline. No DOM environment here, so this pins the source
 * shape; grouping/ordering behaviour is proven in tests/timeline.test.ts.
 */
const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const TIMELINE = read('src/components/ui/Timeline.tsx');
const FUEL = read('src/components/tabs/FuelTab.tsx');
const MAINT = read('src/components/tabs/MaintenanceTab.tsx');

describe('shared timeline component', () => {
  it('renders month headers and a start-side spine (right in RTL)', () => {
    expect(TIMELINE).toMatch(/formatMonth\(group\.entries\[0\]\?\.date, lang\)/);
    expect(TIMELINE).toMatch(/<ol className="relative space-y-3">/);
    expect(TIMELINE).toMatch(/absolute start-\[1\.1rem\]/);
    expect(TIMELINE).toMatch(/ps-11/);
  });

  it('shows odometer context, trailing cost, fuel chips and service chips', () => {
    expect(TIMELINE).toMatch(/kmSincePrev/);
    expect(TIMELINE).toMatch(/fmtMoney\(entry\.cost\)/);
    expect(TIMELINE).toMatch(/t\('fuel_full_badge'\)/);
    expect(TIMELINE).toMatch(/unit_l_per_100km/);
    expect(TIMELINE).toMatch(/t\('tl_next_due'/);
    expect(TIMELINE).toMatch(/partsList/);
  });
});

describe('log tabs are filtered views of the timeline', () => {
  it('FuelTab renders Timeline with fuel-only groups', () => {
    expect(FUEL).toMatch(/import \{ Timeline \} from '@\/components\/ui\/Timeline'/);
    expect(FUEL).toMatch(/useVehicleTimeline\(fuelLogs, \[\]\)/);
    expect(FUEL).toMatch(/<Timeline/);
    expect(FUEL).not.toMatch(/md:hidden space-y-3/);
  });

  it('MaintenanceTab renders Timeline with service-only groups', () => {
    expect(MAINT).toMatch(/import \{ Timeline \} from '@\/components\/ui\/Timeline'/);
    expect(MAINT).toMatch(/useVehicleTimeline\(\[\], maintenanceLogs\)/);
    expect(MAINT).toMatch(/<Timeline/);
    expect(MAINT).not.toMatch(/md:hidden space-y-3/);
  });

  it('the hook composes the pure builder over both domains', () => {
    const HOOK = read('src/hooks/useVehicleTimeline.ts');
    expect(HOOK).toMatch(/buildTimeline/);
    expect(HOOK).toMatch(/fuelEntry/);
    expect(HOOK).toMatch(/serviceEntry/);
  });
});
