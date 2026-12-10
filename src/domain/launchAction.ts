/**
 * Launch actions: a request to open something specific, arriving through the
 * launch URL rather than through a tap inside the app.
 *
 * The home-screen widget's `+` is the only producer today: Android starts the
 * activity with `carbook://add-fuel`, and `MainActivity` reloads the bundled
 * shell as `https://localhost/?action=add-fuel`. The same page component runs in
 * the WebView and in the browser, so this is parsed here — nowhere else — and it
 * is deliberately tolerant: an unknown action is no action, not an error.
 */

export type LaunchAction = 'add_fuel';

const QUERY_KEY = 'action';

const ACTIONS: Record<string, LaunchAction> = {
  'add-fuel': 'add_fuel',
};

/** The action carried by a query string, or null when there is none or it is unknown. */
export function readLaunchAction(search: string | null | undefined): LaunchAction | null {
  if (!search) return null;
  const raw = search.replace(/^\?/, '').split('&').find((pair) => pair.startsWith(`${QUERY_KEY}=`));
  if (!raw) return null;
  let value = raw.slice(QUERY_KEY.length + 1);
  try {
    value = decodeURIComponent(value);
  } catch {
    return null;
  }
  return ACTIONS[value] ?? null;
}

/**
 * The action, once — and only if it was there.
 *
 * The parameter is stripped from the URL as it is consumed so a later reload, or
 * Android's Back, cannot reopen the modal on its own. Returns null off-browser.
 */
export function consumeLaunchAction(): LaunchAction | null {
  if (typeof window === 'undefined' || typeof history === 'undefined') return null;
  const action = readLaunchAction(window.location.search);
  if (!action) return null;
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete(QUERY_KEY);
    history.replaceState(history.state, '', url.toString());
  } catch {
    // A host that will not let us rewrite the URL still gets one modal open;
    // the worst case is that a reload asks again.
  }
  return action;
}
