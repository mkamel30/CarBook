// The Tailwind pipeline entry for the shell: import the ROOT globals.css
// verbatim (it carries the @tailwind directives AND the theme custom
// properties the shared components depend on). Zero copy — the two surfaces
// can never drift. mobile/tailwind.config.cjs scans ../src + ./src for classes.
import '../../src/app/globals.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { getSharedDatabase } from './offline/db';
import { createSettingsStore } from './offline/settingsStore';
import { createFetchBridge, installFetchBridge } from './offline/fetchBridge';
import {
  createSyncBoot,
  makeWebSessionStore,
  makeWebDeviceIdStore,
  makeWebSinceStore,
} from './offline/syncBoot';
import {
  createBearerFetch,
  isBearerExpired,
  renewBearer,
  runAccountHandoff,
  scrubCredentialParams,
  shouldRenewBearer,
  type AccountBearer,
  type BearerStore,
} from './offline/authBridge';
import { SERVER_BASE_URL } from './offline/config';
import { hideSplashOnFirstData } from './splash';
import { createScheduleAlerter } from './offline/scheduleAlerts';
import { createNativePublisher, createWidgetSync } from './widget/widgetSync';
import { createBackHandler } from './offline/backButton';
import { requestPersistentStorage } from './offline/storageGuard';
import { createAutoBackup } from './offline/dataSafety';
import { closeTopOverlay } from '@app/components/ui/overlayStack';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';

// Account session bearer (the durable 7-day JWT redeemed from the OAuth
// handoff code). localStorage today; keystore migration is tracked in
// authBridge.ts (TODO #17 follow-up).
const BEARER_KEY = 'carbook_account_bearer';

function makeWebBearerStore(): BearerStore {
  const available = () => typeof localStorage !== 'undefined';
  return {
    async load() {
      if (!available()) return null;
      try {
        return JSON.parse(localStorage.getItem(BEARER_KEY) || 'null') as AccountBearer | null;
      } catch {
        return null;
      }
    },
    async save(bearer) {
      if (available()) localStorage.setItem(BEARER_KEY, JSON.stringify(bearer));
    },
    async clear() {
      if (available()) localStorage.removeItem(BEARER_KEY);
    },
  };
}

/** Single channel the status chip listens on for auth outcomes. */
function noteHandoff(detail: unknown): void {
  window.dispatchEvent(new CustomEvent('carbook:handoff', { detail }));
}

// Wire the offline seams BEFORE React mounts. The shared page's very first
// action is `fetch('/api/vehicles')` inside a mount effect, so window.fetch must
// already be bridged when rendering begins — hence a synchronous bootstrap here,
// not an effect.
//
// The real network transport is captured ONCE up front and wrapped with the
// account bearer: the bridge forwards auth/AI through it, and the sync runtime
// drives /api/sync through it. Calls that set their own Authorization (device
// session) are never overwritten by the bearer wrapper.
function bootstrap() {
  const originalFetch = window.fetch.bind(window);
  const db = getSharedDatabase();
  const settings = createSettingsStore();
  const bearerStore = makeWebBearerStore();
  const sessionStore = makeWebSessionStore();

  // Guest trial mode: with no account bearer the app still presents its device
  // session token, so server features like the vehicle "search & suggest"
  // lookup work for a signed-out user instead of surfacing a bogus
  // "session expired". The server accepts device JWTs (guest identities are
  // rate-limited per device like any user). A 401 on the fallback burns only
  // the account store — the device session must survive so offline sync can
  // refresh it. `lastUsedGuestFallback` lets the 401 note tell guests
  // "sign in to use this" rather than "your session ended".
  let lastUsedGuestFallback = false;
  const trialAwareBearerStore: BearerStore = {
    async load() {
      const account = await bearerStore.load();
      if (account && !isBearerExpired(account)) {
        lastUsedGuestFallback = false;
        return account;
      }
      const device = await sessionStore.load();
      if (device && device.expiresAt > Date.now()) {
        lastUsedGuestFallback = true;
        return {
          token: device.accessToken,
          userId: device.userId,
          email: '',
          name: '',
          picture: null,
          expiresAt: device.expiresAt,
        };
      }
      lastUsedGuestFallback = false;
      return account;
    },
    save: (bearer) => bearerStore.save(bearer),
    clear: () => bearerStore.clear(),
  };

  const networkFetch = createBearerFetch(originalFetch, {
    store: trialAwareBearerStore,
    serverBaseUrl: SERVER_BASE_URL,
    onUnauthorized: (reason) =>
      noteHandoff({ kind: 'unauthorized', reason, guest: lastUsedGuestFallback }),
  });

  const bridge = createFetchBridge({
    db,
    settings,
    serverBaseUrl: SERVER_BASE_URL,
    passthroughFetch: networkFetch,
  });
  installFetchBridge(hideSplashOnFirstData(bridge));

  const boot = createSyncBoot({
    db,
    sessionStore: makeWebSessionStore(),
    deviceIdStore: makeWebDeviceIdStore(),
    sinceStore: makeWebSinceStore(),
    baseUrl: SERVER_BASE_URL,
    fetchImpl: networkFetch,
  });
  return { boot, bearerStore, originalFetch, bridge };
}

const shell = typeof window !== 'undefined' ? bootstrap() : null;

let bearerStoreClear: () => Promise<void> = async () => {};
if (typeof localStorage !== 'undefined') {
  bearerStoreClear = async () => localStorage.removeItem(BEARER_KEY);
}

if (shell) {
  // Login entry point for the shared UI. A main-frame navigation away from the
  // local https://localhost origin is handed to the external browser by
  // Capacitor (launchIntent), which is exactly what Google OAuth requires —
  // the WebView itself must never embed accounts.google.com.
  (window as unknown as { carbookShell?: unknown }).carbookShell = {
    openLogin: () => {
      // A missing server origin means the bundle was built without
      // VITE_CARBOOK_SERVER_URL (see release-apk.yml / mobile/.env). Do NOT
      // return silently: a button that "does nothing" is indistinguishable from
      // a broken browser handoff. Surface it through the same failed-handoff
      // channel the status chip already renders (rule 8 — explicit failure).
      if (!SERVER_BASE_URL) {
        noteHandoff({ kind: 'failed', stage: 'config', reason: 'no_server_configured' });
        return;
      }
      window.location.href = `${SERVER_BASE_URL.replace(/\/$/, '')}/api/auth/login?source=app`;
    },
    clearSession: () => {
      void bearerStoreClear();
    },
  };
}

// Boot order: redeem the deep-link handoff FIRST (a code is single-use and the
// link step rewinds the sync cursor), then start the opportunistic sync loop.
// With no code and no stored bearer this resolves immediately, so the guest
// path never waits on the network.
async function startWithHandoff(): Promise<void> {
  if (!shell) return;
  const { boot, bearerStore, originalFetch, bridge } = shell;
  const sinceStore = makeWebSinceStore();
  const search = window.location.search;
  try {
    const outcome = await runAccountHandoff({
      search,
      baseUrl: SERVER_BASE_URL,
      bearerStore,
      sessionStore: makeWebSessionStore(),
      deviceIdStore: makeWebDeviceIdStore(),
      fetchImpl: originalFetch,
      onLinked: async () => {
        // The server just re-owned this device's guest rows: rewind the cursor
        // and re-pull so the claimed rows come back down onto the device.
        sinceStore.save(0);
        await boot.syncNow().catch(() => {});
      },
    });
    if (outcome.kind === 'failed') {
      // A refused RENEWAL means the stored login is genuinely over — the user
      // never attempted a sign-in this launch, so "session ended, sign in again"
      // is the honest note rather than "login failed: renew_rejected".
      if (outcome.reason === 'renew_rejected') {
        noteHandoff({ kind: 'unauthorized', reason: outcome.reason, guest: false });
      } else {
        noteHandoff(outcome);
      }
    } else if (outcome.kind === 'linked' || outcome.kind === 'restored') {
      // The mounted UI already asked /api/auth/me before the bearer existed;
      // tell it to ask again so the signed-in state appears without a reload.
      noteHandoff({ kind: 'signedin' });
    }
  } finally {
    // Never leave a redeemable code in the address bar: a reload would replay
    // a single-use code and surface a bogus "login failed". Only the credentials
    // are erased, and from the CURRENT query — a launch action (?action=add-fuel)
    // has to outlive this block, but the app may already have consumed it, and
    // rewriting the boot-time string would put it back.
    if (search) {
      window.history.replaceState(null, '', window.location.pathname + scrubCredentialParams(window.location.search) + window.location.hash);
    }
  }
  boot.start();

  // Sliding renewal on resume. An app parked in memory for days never re-runs the
  // boot handoff, and the durable JWT has an absolute `exp` — without this the
  // login dies mid-session while the user is signed in server-side. Same rule as
  // at boot: only an explicit 401/403 burns the credential, an offline resume keeps it.
  const renewOnResume = async () => {
    const stored = await bearerStore.load();
    if (!stored || isBearerExpired(stored) || !shouldRenewBearer(stored)) return;
    const outcome = await renewBearer({
      baseUrl: SERVER_BASE_URL,
      bearer: stored,
      fetchImpl: originalFetch,
    });
    if (outcome.kind === 'renewed') {
      await bearerStore.save(outcome.bearer);
    } else if (outcome.kind === 'rejected') {
      await bearerStore.clear();
      noteHandoff({ kind: 'unauthorized', reason: 'renew_rejected', guest: false });
    }
  };
  if (Capacitor.isNativePlatform()) {
    void CapacitorApp.addListener('resume', () => { void renewOnResume(); });
  }
  // Offline maintenance reminders: a periodic local sweep of the device's own
  // schedules through the bridge, delivered by the shared notifications service.
  // No new dependency and no server round-trip (see scheduleAlerts.ts for the
  // WebView Notification limitation).
  const alerter = createScheduleAlerter({
    onRun: (run) => {
      if (!run.notifications.supported) {
        console.warn('[carbook] device notifications unavailable in this WebView; reminders stay in-app', run);
      } else if (run.error) {
        console.error('[carbook] reminder sweep failed:', run.error);
      }
    },
  });
  alerter.start();

  // Home-screen card. The launcher's process cannot open this WebView's LokiJS
  // snapshot, so the shell pushes a rendered, fully localized document instead —
  // on every local write, when the language changes, and after a sync round
  // pulls a server edit. On web there is no widget, so nothing is scheduled.
  const widget = createWidgetSync({ bridge, publisher: createNativePublisher() });
  widget.start();
  let lastSeenSync = boot.getStatus().lastSyncedAt;
  boot.subscribe((s) => {
    if (s.lastSyncedAt === lastSeenSync) return;
    lastSeenSync = s.lastSyncedAt;
    void widget.refresh();
  });

  // §4 hardware Back: close the topmost overlay first, exit only when none is open.
  // The listener reads the shared overlay stack live, so registering it here (before
  // or after render) is fine; the stack is populated by each dialog/menu as it opens.
  createBackHandler({
    isNativePlatform: () => Capacitor.isNativePlatform(),
    addBackListener: (cb) => {
      const handle = CapacitorApp.addListener('backButton', cb);
      return () => { void handle.then((h) => h.remove()).catch(() => {}); };
    },
    exitApp: () => { void CapacitorApp.exitApp(); },
    closeTop: closeTopOverlay,
  });

  // A2 (1) persistent storage: every guest row lives only in this WebView's
  // localStorage snapshot, which the OS may evict under storage pressure. Ask
  // the browser to exempt this origin. Fire-and-forget and guarded (never
  // rejects); a declined grant is normal, not an error, and is only ever logged.
  void requestPersistentStorage({
    onOutcome: (o) => {
      if (o.error) console.warn('[carbook] persistent storage request failed:', o.error);
      else if (o.newlyGranted) console.info('[carbook] origin storage marked persistent (guest data protected)');
    },
  });

  // A2 (3) auto server-backup for a signed-in device: edge-triggered so the
  // server copy never lags a signed-in user's local edits once connectivity
  // returns. It REUSES the boot's single sync transport (boot.syncNow) rather
  // than opening a second upload path, and publishes the resulting advice on the
  // same status channel the chip/settings banner already render (no new UI
  // surface, no forked transport).
  const isSignedIn = async () => {
    const bearer = await bearerStore.load();
    return !!bearer && !isBearerExpired(bearer);
  };
  const autoBackup = createAutoBackup({
    isSignedIn,
    runBackup: () => boot.syncNow(),
    readPending: () => boot.pendingCount(),
    onAdvice: (a) => window.dispatchEvent(new CustomEvent('carbook:advice', { detail: a })),
    onError: (m) => console.warn('[carbook] auto server-backup run failed:', m),
  });
  autoBackup.start();
  // A fresh sign-in (or the boot handoff landing right after this) changes the
  // guest/signed-in verdict — re-evaluate so the banner flips without a reload.
  window.addEventListener('carbook:handoff', () => { void autoBackup.refresh(); });
}

if (shell) void startWithHandoff();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App boot={shell?.boot ?? null} />
  </StrictMode>,
);
