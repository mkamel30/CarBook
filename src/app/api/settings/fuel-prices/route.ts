import { NextRequest, NextResponse } from 'next/server';
import { detectCountryFromTimezone } from '@/services/geoPricing';
import { getFuelPreset, listFuelPresets } from '@/services/fuelPriceOverrides';
import { mobilePreflight, withMobileCors } from '@/services/mobileCors';
import { authErrorResponse, requireUser } from '@/services/authz';

async function GETHandler(req: NextRequest) {
  try {
    requireUser(req);
    const { searchParams } = new URL(req.url);
    const country = searchParams.get('country');
    const tz = searchParams.get('tz');

    let resolvedCountry = country;
    if (!resolvedCountry && tz) {
      resolvedCountry = detectCountryFromTimezone(tz);
    } else if (!resolvedCountry) {
      resolvedCountry = 'EG';
    }

    const preset = getFuelPreset(resolvedCountry);
    const supportedCountries = listFuelPresets();

    return NextResponse.json({
      success: true,
      data: {
        current: preset,
        supportedCountries,
      },
    });
  } catch (err: any) {
    const auth = authErrorResponse(err);
    if (auth) return auth;
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

// The installed app reads prices from Capacitor's `https://localhost`. Without
// the CORS tags (and an OPTIONS export, or Next answers the preflight itself
// with a bare 204) the WebView blocks the call, the offline bridge falls back to
// the bundle, and Settings shows "server unreachable" even to a signed-in user
// on a working connection.
export const GET = withMobileCors(GETHandler);
export const OPTIONS = mobilePreflight;
