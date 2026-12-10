import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { COUNTRY_FUEL_PRESETS } from '@/services/geoPricing';
import {
  getFuelPreset,
  listFuelPresets,
  overrideFilePath,
  readPriceOverrides,
  resetPriceOverrideCache,
} from '@/services/fuelPriceOverrides';

/**
 * The bundled presets ship inside the APK, so a price change cannot reach an
 * installed phone without a release unless the deployment overrides them. These
 * tests pin the operator-file contract: valid file wins, anything broken falls
 * back to the bundled numbers rather than losing prices, and an override merges
 * by fuel-type id so existing fuel logs keep resolving a price.
 */
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'carbook-fuel-'));
const file = path.join(dir, 'fuel-prices.json');

function write(contents: unknown): void {
  fs.writeFileSync(file, typeof contents === 'string' ? contents : JSON.stringify(contents));
  resetPriceOverrideCache();
}

afterAll(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  delete process.env.CARBOOK_FUEL_PRICES_FILE;
  resetPriceOverrideCache();
});

describe('fuel price overrides', () => {
  it('serves the bundled presets when no override file is configured', () => {
    expect(overrideFilePath()).toBeUndefined();
    expect(readPriceOverrides()).toEqual({});
    expect(getFuelPreset('EG')).toEqual(COUNTRY_FUEL_PRESETS.EG);
    expect(getFuelPreset('EG').updatedAt).toBeUndefined();
    expect(listFuelPresets()).toHaveLength(Object.keys(COUNTRY_FUEL_PRESETS).length);
  });

  it('applies an operator override and carries its provenance', () => {
    process.env.CARBOOK_FUEL_PRICES_FILE = file;
    write({
      EG: {
        updatedAt: '2026-12-01',
        source: 'Egyptian Ministry of Petroleum',
        fuelTypes: [
          { id: 'gasoline_92', name: 'بنزين 92', price: 25.75 },
          { id: 'gasoline_95', name: 'بنزين 95', price: 27.5 },
        ],
      },
    });

    const eg = getFuelPreset('EG');
    expect(eg.updatedAt).toBe('2026-12-01');
    expect(eg.source).toBe('Egyptian Ministry of Petroleum');
    expect(eg.fuelTypes.find((t) => t.id === 'gasoline_92')?.price).toBe(25.75);
    expect(eg.fuelTypes.find((t) => t.id === 'gasoline_95')?.price).toBe(27.5);
    // Negative confirmation: fuel types the operator did not mention survive, so
    // an existing fuel log that used them still resolves a price.
    expect(eg.fuelTypes.find((t) => t.id === 'diesel')?.price).toBe(
      COUNTRY_FUEL_PRESETS.EG.fuelTypes.find((t) => t.id === 'diesel')?.price,
    );
    expect(eg.fuelTypes).toHaveLength(COUNTRY_FUEL_PRESETS.EG.fuelTypes.length);
    // A country the file does not mention is untouched.
    expect(getFuelPreset('SA')).toEqual(COUNTRY_FUEL_PRESETS.SA);
  });

  it('adds a fuel type the bundled preset does not have', () => {
    process.env.CARBOOK_FUEL_PRICES_FILE = file;
    write({
      EG: {
        updatedAt: '2026-12-01',
        fuelTypes: [{ id: 'gasoline_100', name: 'بنزين 100', price: 30 }],
      },
    });

    const eg = getFuelPreset('EG');
    expect(eg.fuelTypes.find((t) => t.id === 'gasoline_100')?.price).toBe(30);
    expect(eg.source).toBeUndefined();
  });

  it('ignores a malformed file instead of losing the bundled prices', () => {
    process.env.CARBOOK_FUEL_PRICES_FILE = file;
    write('{ this is not json');

    expect(readPriceOverrides()).toEqual({});
    expect(getFuelPreset('EG')).toEqual(COUNTRY_FUEL_PRESETS.EG);
  });

  it('rejects a file that fails the schema (bad price, missing date, empty list)', () => {
    process.env.CARBOOK_FUEL_PRICES_FILE = file;

    write({ EG: { updatedAt: '2026-12-01', fuelTypes: [{ id: 'diesel', name: 'سولار', price: -1 }] } });
    expect(getFuelPreset('EG')).toEqual(COUNTRY_FUEL_PRESETS.EG);

    write({ EG: { fuelTypes: [{ id: 'diesel', name: 'سولار', price: 20 }] } });
    expect(getFuelPreset('EG')).toEqual(COUNTRY_FUEL_PRESETS.EG);

    write({ EG: { updatedAt: '2026-12-01', fuelTypes: [] } });
    expect(getFuelPreset('EG')).toEqual(COUNTRY_FUEL_PRESETS.EG);
  });

  it('ignores a country code the app does not know', () => {
    process.env.CARBOOK_FUEL_PRICES_FILE = file;
    write({ ZZ: { updatedAt: '2026-12-01', fuelTypes: [{ id: 'diesel', name: 'Diesel', price: 1 }] } });

    expect(listFuelPresets().map((p) => p.countryCode)).not.toContain('ZZ');
    expect(getFuelPreset('ZZ').countryCode).toBe('EG');
  });

  it('picks up an edited file without a restart, and re-reads it only when it changes', () => {
    process.env.CARBOOK_FUEL_PRICES_FILE = file;
    write({ EG: { updatedAt: '2026-12-01', fuelTypes: [{ id: 'diesel', name: 'سولار', price: 21 }] } });
    // Pin the mtime to a whole second so the cache key is exact, then prime it.
    const pinnedSec = Math.floor(Date.now() / 1000);
    fs.utimesSync(file, pinnedSec, pinnedSec);
    resetPriceOverrideCache();
    expect(getFuelPreset('EG').fuelTypes.find((t) => t.id === 'diesel')?.price).toBe(21);

    // A rewrite that keeps the same mtime must not be re-read: the cache is keyed
    // on (path, mtime), which is what keeps this off the hot path of every request.
    fs.writeFileSync(
      file,
      JSON.stringify({ EG: { updatedAt: '2026-12-01', fuelTypes: [{ id: 'diesel', name: 'سولار', price: 99 }] } }),
    );
    fs.utimesSync(file, pinnedSec, pinnedSec);
    expect(getFuelPreset('EG').fuelTypes.find((t) => t.id === 'diesel')?.price).toBe(21);

    fs.utimesSync(file, pinnedSec + 5, pinnedSec + 5);
    expect(getFuelPreset('EG').fuelTypes.find((t) => t.id === 'diesel')?.price).toBe(99);
  });

  it('falls back to the bundled presets when the configured file does not exist', () => {
    process.env.CARBOOK_FUEL_PRICES_FILE = path.join(dir, 'missing.json');
    resetPriceOverrideCache();
    expect(getFuelPreset('EG')).toEqual(COUNTRY_FUEL_PRESETS.EG);
  });

  it('applies overrides to the country picker list too', () => {
    process.env.CARBOOK_FUEL_PRICES_FILE = file;
    write({
      SA: { updatedAt: '2026-11-15', fuelTypes: [{ id: 'gasoline_91', name: 'بنزين 91', price: 2.05 }] },
    });

    const sa = listFuelPresets().find((p) => p.countryCode === 'SA');
    expect(sa?.fuelTypes.find((t) => t.id === 'gasoline_91')?.price).toBe(2.05);
    expect(sa?.updatedAt).toBe('2026-11-15');
  });
});
