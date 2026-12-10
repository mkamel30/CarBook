/**
 * Operator-maintained fuel prices.
 *
 * The presets in `geoPricing.ts` ship inside the app bundle, so on an
 * offline-first install a price change cannot reach a phone without a new
 * release. This module lets the deployment override them from a JSON file on the
 * server: the route answers with the merged preset, and every client that asks
 * for prices gets the current numbers.
 *
 * Server-only: it reads the filesystem, so nothing here may be imported by a
 * component or by the mobile shell. The file is operator-owned (SSH/env), which
 * is deliberate — no authenticated endpoint can change prices, so no user can.
 *
 * Overrides MERGE by fuel-type id rather than replacing the list: fuel logs
 * reference a type by id, so dropping an entry the operator did not mention
 * would strand the price lookup for every log that used it.
 */
import fs from 'node:fs';
import { z } from 'zod';
import { COUNTRY_FUEL_PRESETS, type CountryFuelPreset, type FuelTypeItem } from './geoPricing';

const fuelTypeSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  price: z.number().positive(),
});

const countryOverrideSchema = z.object({
  /** ISO date (or timestamp) the operator last verified these numbers. */
  updatedAt: z.string().min(4),
  /** Where the numbers came from, shown to the user as the provenance. */
  source: z.string().min(1).optional(),
  fuelTypes: z.array(fuelTypeSchema).min(1),
});

const fileSchema = z.record(z.string(), countryOverrideSchema);

export type CountryPriceOverride = z.infer<typeof countryOverrideSchema>;

let cache: { path: string; mtimeMs: number; overrides: Record<string, CountryPriceOverride> } | null = null;

/** The file the deployment pointed at, if any. Empty or unset means "bundled only". */
export function overrideFilePath(): string | undefined {
  const path = (process.env.CARBOOK_FUEL_PRICES_FILE || '').trim();
  return path.length > 0 ? path : undefined;
}

/**
 * Overrides keyed by country code, re-read only when the file's mtime moves. A
 * missing, unreadable or malformed file means "no overrides" — a deployment must
 * never lose its bundled prices because an operator mistyped JSON.
 */
export function readPriceOverrides(): Record<string, CountryPriceOverride> {
  const path = overrideFilePath();
  if (!path) return {};
  try {
    const stat = fs.statSync(path);
    if (cache && cache.path === path && cache.mtimeMs === stat.mtimeMs) return cache.overrides;
    const parsed = fileSchema.safeParse(JSON.parse(fs.readFileSync(path, 'utf8')));
    if (!parsed.success) {
      console.warn(`Fuel price override file ${path} is not valid; serving the bundled presets:`, parsed.error.issues[0]);
      cache = { path, mtimeMs: stat.mtimeMs, overrides: {} };
      return cache.overrides;
    }
    cache = { path, mtimeMs: stat.mtimeMs, overrides: parsed.data };
    return cache.overrides;
  } catch (err) {
    // A missing file is a normal configuration, not an error worth a warning.
    if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
      console.warn(`Fuel price override file ${path} could not be read; serving the bundled presets:`, err);
    }
    return {};
  }
}

function mergePreset(preset: CountryFuelPreset, override?: CountryPriceOverride): CountryFuelPreset {
  if (!override) return preset;
  const byId = new Map<string, FuelTypeItem>(preset.fuelTypes.map((t) => [t.id, t]));
  for (const type of override.fuelTypes) byId.set(type.id, type);
  return {
    ...preset,
    fuelTypes: Array.from(byId.values()),
    updatedAt: override.updatedAt,
    ...(override.source ? { source: override.source } : {}),
  };
}

/** The bundled preset for a country with the operator's prices applied, if any. */
export function getFuelPreset(countryCode: string): CountryFuelPreset {
  const upper = (countryCode || 'EG').toUpperCase();
  // An unknown code resolves to the default country, so it must read that
  // country's prices — never the override written under the unknown code.
  const code = COUNTRY_FUEL_PRESETS[upper] ? upper : 'EG';
  return mergePreset(COUNTRY_FUEL_PRESETS[code], readPriceOverrides()[code]);
}

/** Every supported country, with overrides applied, for the picker. */
export function listFuelPresets(): CountryFuelPreset[] {
  const overrides = readPriceOverrides();
  return Object.values(COUNTRY_FUEL_PRESETS).map((preset) => mergePreset(preset, overrides[preset.countryCode]));
}

/** Test seam: forget the cached read so a rewritten file is picked up immediately. */
export function resetPriceOverrideCache(): void {
  cache = null;
}
