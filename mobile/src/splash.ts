/**
 * The launch splash painted by mobile/index.html.
 *
 * The inline script in that file owns the artwork, the fade and the failsafe
 * timer — it must work even if this bundle never boots. This module is only the
 * app-side trigger: the splash is dismissed the moment the app has its first
 * data, so the user never sees a half-initialised shell behind it.
 */
import type { FetchHandler } from './offline/fetchBridge';

const SPLASH_ID = 'carbook-splash';

type HideFn = () => void;

/** Dismiss the splash. Safe to call repeatedly and on a host without one. */
export function hideSplash(): void {
  const inline =
    typeof window !== 'undefined'
      ? (window as unknown as { carbookHideSplash?: HideFn }).carbookHideSplash
      : undefined;
  if (typeof inline === 'function') {
    inline();
    return;
  }
  if (typeof document !== 'undefined') document.getElementById(SPLASH_ID)?.remove();
}

function isVehiclesRead(input: RequestInfo | URL): boolean {
  const url =
    typeof input === 'string' ? input : input instanceof URL ? input.pathname : (input as Request).url;
  return url.split('?')[0].endsWith('/api/vehicles');
}

/**
 * Wrap the fetch bridge so the first successful vehicle read dismisses the
 * splash. Vehicles are what the shared page loads first, so this is the point
 * where the UI behind the splash is actually populated.
 */
export function hideSplashOnFirstData(bridge: FetchHandler): FetchHandler {
  let hidden = false;
  return async (input, init) => {
    const res = await bridge(input, init);
    if (!hidden && res.ok && isVehiclesRead(input)) {
      hidden = true;
      hideSplash();
    }
    return res;
  };
}
