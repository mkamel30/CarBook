/**
 * Client half of the fuel-price lookup.
 *
 * The bundled presets are the offline floor; the server's answer (which may
 * carry operator-maintained prices, see `fuelPriceOverrides.ts`) is preferred
 * whenever it can be reached. `live` tells the UI which of the two it got, so it
 * can say so instead of claiming an update it never received.
 */
import { getFuelPresetsByCountry, type CountryFuelPreset, type FuelTypeItem } from './geoPricing';

export interface FuelPresetResult {
  preset: CountryFuelPreset;
  /** True when the numbers came from the server rather than from this build. */
  live: boolean;
}

const REQUEST_TIMEOUT_MS = 10_000;

function isFuelTypeList(value: unknown): value is FuelTypeItem[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(
      (t: any) => typeof t?.id === 'string' && typeof t?.name === 'string' && Number.isFinite(Number(t?.price)),
    )
  );
}

/**
 * Ask the server for a country's prices; fall back to the bundled preset when it
 * cannot answer (offline, guest without a session, server error, malformed body).
 */
export async function loadFuelPreset(
  countryCode: string,
  fetchImpl: typeof fetch = fetch,
): Promise<FuelPresetResult> {
  const bundled = getFuelPresetsByCountry(countryCode);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetchImpl(`/api/settings/fuel-prices?country=${encodeURIComponent(countryCode)}`, {
      signal: controller.signal,
    });
    if (!res.ok) return { preset: bundled, live: false };
    // The offline shell answers this route from its own bundle when the server
    // cannot be reached; that answer is a 200, so the provenance header is what
    // keeps the UI from claiming a server update it never received.
    const fromBundle = res.headers?.get?.('x-carbook-fuel-source') === 'bundled';
    const body = await res.json();
    const current = body?.success ? body?.data?.current : undefined;
    const types: unknown = current?.fuelTypes;
    if (!isFuelTypeList(types)) return { preset: bundled, live: false };
    const preset: CountryFuelPreset = {
      ...bundled,
      ...current,
      fuelTypes: types.map((t) => ({ id: t.id, name: t.name, price: Number(t.price) })),
    };
    return { preset, live: !fromBundle };
  } catch {
    return { preset: bundled, live: false };
  } finally {
    clearTimeout(timer);
  }
}
