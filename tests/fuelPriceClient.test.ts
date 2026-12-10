import { describe, it, expect, vi } from 'vitest';
import { COUNTRY_FUEL_PRESETS } from '@/services/geoPricing';
import { loadFuelPreset } from '@/services/fuelPriceClient';

/**
 * The old "refresh" never left the device yet reported success. These tests pin
 * the two things the UI now depends on: the server's answer is preferred, and
 * `live` is false for every path that did not actually reach the server —
 * including the offline shell's 200 that is answered from its own bundle.
 */
const serverBody = {
  success: true,
  data: {
    current: {
      countryCode: 'EG',
      nameEn: 'Egypt',
      nameAr: 'مصر',
      currency: 'EGP',
      currencySymbol: 'ج.م',
      flag: '🇪🇬',
      updatedAt: '2026-12-01',
      source: 'operator file',
      fuelTypes: [
        { id: 'gasoline_92', name: 'بنزين 92', price: 25.75 },
        { id: 'diesel', name: 'سولار', price: 22 },
      ],
    },
    supportedCountries: [],
  },
};

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

describe('loadFuelPreset', () => {
  it('asks the server for the requested country and returns its prices as live', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(serverBody));
    const result = await loadFuelPreset('EG', fetchImpl as unknown as typeof fetch);

    expect(fetchImpl).toHaveBeenCalledWith('/api/settings/fuel-prices?country=EG', expect.any(Object));
    expect(result.live).toBe(true);
    expect(result.preset.updatedAt).toBe('2026-12-01');
    expect(result.preset.source).toBe('operator file');
    expect(result.preset.fuelTypes).toEqual([
      { id: 'gasoline_92', name: 'بنزين 92', price: 25.75 },
      { id: 'diesel', name: 'سولار', price: 22 },
    ]);
    // Country chrome still comes from the bundled preset when the server omits it.
    expect(result.preset.currencySymbol).toBe('ج.م');
  });

  it('reports the offline shell’s bundled answer as not live', async () => {
    const bundled = {
      success: true,
      data: { current: COUNTRY_FUEL_PRESETS.EG, supportedCountries: [] },
    };
    const fetchImpl = vi.fn(async () =>
      jsonResponse(bundled, 200, { 'X-CarBook-Fuel-Source': 'bundled' }),
    );

    const result = await loadFuelPreset('EG', fetchImpl as unknown as typeof fetch);
    expect(result.live).toBe(false);
    expect(result.preset.fuelTypes).toHaveLength(COUNTRY_FUEL_PRESETS.EG.fuelTypes.length);
  });

  it('falls back to the bundled preset for a non-ok answer', async () => {
    for (const status of [401, 403, 500, 503]) {
      const fetchImpl = vi.fn(async () => jsonResponse({ success: false, error: 'no' }, status));
      const result = await loadFuelPreset('EG', fetchImpl as unknown as typeof fetch);
      expect(result.live).toBe(false);
      expect(result.preset).toEqual(COUNTRY_FUEL_PRESETS.EG);
    }
  });

  it('falls back when the server answers with an unusable body', async () => {
    const bodies = [
      { success: true, data: {} },
      { success: true, data: { current: { fuelTypes: [] } } },
      { success: true, data: { current: { fuelTypes: [{ id: 'x', name: 'X', price: 'free' }] } } },
      { success: false, error: 'boom' },
    ];
    for (const body of bodies) {
      const fetchImpl = vi.fn(async () => jsonResponse(body));
      const result = await loadFuelPreset('EG', fetchImpl as unknown as typeof fetch);
      expect(result.live).toBe(false);
      expect(result.preset).toEqual(COUNTRY_FUEL_PRESETS.EG);
    }
  });

  it('falls back when the request throws or is not JSON at all', async () => {
    const throwing = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    expect((await loadFuelPreset('EG', throwing as unknown as typeof fetch)).live).toBe(false);

    const notJson = vi.fn(async () => new Response('<html>502</html>', { status: 200 }));
    const result = await loadFuelPreset('SA', notJson as unknown as typeof fetch);
    expect(result.live).toBe(false);
    expect(result.preset).toEqual(COUNTRY_FUEL_PRESETS.SA);
  });

  it('resolves unknown countries to the bundled default rather than failing', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ success: false, error: 'x' }, 500));
    const result = await loadFuelPreset('ZZ', fetchImpl as unknown as typeof fetch);
    expect(result.preset.countryCode).toBe('EG');
  });
});
