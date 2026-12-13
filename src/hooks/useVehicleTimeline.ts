'use client';

import { useMemo } from 'react';
import { buildTimeline, fuelEntry, serviceEntry, type TimelineGroup } from '@/services/timeline';

/**
 * The vehicle's merged log stream as month groups. Each tab passes only its own
 * domain so it becomes a filtered view of one shared grammar; passing both
 * produces the full story.
 */
export function useVehicleTimeline(fuelLogs: any[], maintenanceLogs: any[]): TimelineGroup[] {
  return useMemo(
    () =>
      buildTimeline([
        ...(Array.isArray(fuelLogs) ? fuelLogs : []).map(fuelEntry),
        ...(Array.isArray(maintenanceLogs) ? maintenanceLogs : []).map(serviceEntry),
      ]),
    [fuelLogs, maintenanceLogs],
  );
}
