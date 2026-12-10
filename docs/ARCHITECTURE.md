# CarBook Architecture & Technical Specification

> **Version:** 2.1.0
> **Target:** Self-hosted web application with an offline-capable device client
> **Core principle:** Your data lives in one SQLite file you control. AI features are opt-in. Nothing phones home.

---

## 1. Why it is shaped this way

CarBook began as a single-user local tool: one Next.js process, one SQLite file, no accounts. It then grew two things the original design did not anticipate — a multi-account server deployment and a phone client that must work without a network.

Both additions were made without giving up the original property. There is still exactly one SQLite file, there is still no third-party backend service, and the AI providers are still strictly opt-in behind server-side endpoints. What changed is that rows now carry an owner, a version and a sync cursor.

Two consequences worth stating up front, because they explain several design choices below:

- **Offline is a data-shape problem, not a UI problem.** A client that can be offline for a week needs per-row versions, tombstones and a monotonic cursor. Half of the schema exists to serve that.
- **Tenancy came after the schema did.** So ownership is enforced in the application layer, and legacy rows with no owner are deliberately invisible rather than shared.

---

## 2. Layers

```
┌────────────────────────────────────────────────────────────────┐
│ Presentation        Next.js 15 App Router · React 19 · Tailwind │
│                     theme context (4) · i18n context (3 locales) │
└───────────────────────────────┬────────────────────────────────┘
                                │ fetch, JSON envelope
┌───────────────────────────────▼────────────────────────────────┐
│ API                 18 route files / 34 method handlers under    │
│                     src/app/api/                                 │
│                     auth · vehicles · fuel · maintenance ·        │
│                     schedules · reports · settings ·              │
│                     settings/fuel-prices · backup · sync ·        │
│                     ai/{lookup,manual,doctor}                     │
└───────────────────────────────┬────────────────────────────────┘
                                │ requireUser / requireOwnership
┌───────────────────────────────▼────────────────────────────────┐
│ Services            calculator · ai · aiOrchestrator ·            │
│                     automotiveDatabase · exportExcel · backup ·   │
│                     auth · authz · deviceAuth · rateLimit ·       │
│                     geoPricing · presets · notifications          │
└───────────────────────────────┬────────────────────────────────┘
                                │ Zod parse on every write —
                                │ including per-row sync pushes
┌───────────────────────────────▼────────────────────────────────┐
│ Domain              src/domain/schemas.ts — the single definition │
│                     of what a valid vehicle, fill, invoice or     │
│                     factory-spec record looks like                │
└───────────────────────────────┬────────────────────────────────┘
                                │
┌───────────────────────────────▼────────────────────────────────┐
│ Persistence         db.ts (connection + migrations) ·             │
│                     repository.ts (Drizzle reads) ·               │
│                     sync.ts (parameterised SQL, transactions)     │
│                     SQLite via @libsql/client                     │
└─────────────────────────────────────────────────────────────────┘
```

Alongside it, a second application:

```
mobile/               Vite + React 18 + WatermelonDB 0.28 + LokiJS
  src/device/           localStore.ts (dirty tracking, cursor, conflict rules)
                        session.ts (device id, token storage, refresh)
                        runtime.ts (retry loop: bounded attempts, explicit failure)
                        schema.ts · models.ts · database.ts · writer.ts
  src/offline/          fetchBridge.ts (answers the web UI's /api fetches from
                        WatermelonDB) · syncBoot.ts · mappers.ts · settingsStore.ts
  src/widget/           widgetModel.ts (renders the home-screen card as plain
                        JSON) · widgetSync.ts (pushes it to the native plugin)
  src/                  App.tsx (mounts the real web page), main.tsx
```

It is a separate project with its own `package.json`, `tsconfig.json` and Vitest config — but it does **not** duplicate the sync protocol. `mobile/src/device/localStore.ts` imports `src/sync/client.ts` from the parent repository by relative path, the newer `mobile/src/offline/` layer does the same through the `@sync/*` alias — which in `mobile/vite.config.ts` and `mobile/tsconfig.json` now resolves to the real shared directory `../src/sync` — and the shell mounts the **same** web UI through the `@app/*` alias rather than a copy (`mobile/src/App.tsx`). The two test trees are separate runs by design: the root `vitest.config.ts` includes exactly `src/**/*.test.ts` and `tests/**/*.test.ts`, and `mobile/` includes only its own `src/**/*.test.ts`. CI (`pnpm` with frozen lockfiles) runs both: `pnpm test` at the root, then `pnpm --prefix mobile test`. One contract, one implementation, two consumers.

---

## 3. Persistence

**SQLite through `@libsql/client`.** Chosen deliberately: it is a pure-JS/WSM client, so `pnpm install` needs no C++ toolchain on Windows, Linux or macOS. (`better-sqlite3` was removed from `package.json` on 2026-11-01 — it was never imported.)

**Two access styles, on purpose.**
- `repository.ts` uses Drizzle ORM for reads and simple writes (`eq`, `desc`, typed selects). It is the ergonomic path for the web UI.
- `sync.ts` uses raw parameterised SQL inside `client.batch(...)`. Cursor pulls, counter bumps and tombstone writes need exact control over ordering and atomicity, which an ORM abstraction would obscure.

**Migrations are idempotent DDL, not a migration tool.** `db.ts` runs `CREATE TABLE IF NOT EXISTS` for the full current schema, then a series of guarded `ALTER TABLE ... ADD COLUMN` statements for databases created before a column existed (each in a try/catch that ignores "duplicate column"), plus a few one-off rebuilds for structural changes — e.g. `app_settings` being rebuilt around the composite `(key, user_id)` primary key, or the specs cache gaining `owner_user_id`, each detected by inspecting `sqlite_master` so it runs exactly once. Legacy rows migrate into the global/default shape (`user_id = ''`) and stay readable as fallbacks. Rows that predate sync get a backfilled `seq` so a first `since = 0` pull receives the whole history. (`drizzle-kit` was removed from `devDependencies` on 2026-11-01; the DDL above *is* the migration story.) There is no down-migration and no migration history table; the file is the history.

**Tables:**

| Table | Purpose |
| :--- | :--- |
| `users` | Account rows. `id` is the Google `sub`, or `guest:<deviceId>` for an unregistered device. `is_guest` distinguishes them. |
| `vehicles` | The root owned entity. Carries `user_id`, cached `specs` JSON, and the four sync columns. |
| `fuel_logs` | Fill-ups. `is_full_tank` decides whether the row participates in consumption math. |
| `maintenance_logs` | Invoices. `parts_list` is a JSON array of itemised parts. |
| `maintenance_schedules` | Recurring service items with `interval_km` / `interval_months` and the last-done baseline. |
| `app_settings` | Key/value store, **keyed per user**: primary key `(key, user_id)`, with `user_id = ''` the global/legacy row that every user falls back to. Holds `ai_provider` (global by design), `ai_api_key` and `fuel_types` (per user). Values are plaintext at rest — `is_encrypted` records that honestly. Theme and language are *not* here; they live in the browser's `localStorage` (`src/theme/context.tsx`, `src/i18n/context.tsx`). |
| `global_vehicle_specs_cache` | Factory-spec cache keyed on `(make_normalized, model_normalized, year, owner_user_id)` with a `hit_count`. `owner_user_id = ''` rows are the official/seeded catalog visible to everyone; AI-derived rows are saved under the requesting user and returned only to them — owner-scoped, not a cross-user soup. |
| `sync_counter` | One row, `id = 1`. The source of every `seq` value. |
| `device_sessions` | One row per signed-in device. Stores only the SHA-256 of the refresh token. |
| `auth_codes` | One-time OAuth→device handoff codes. Primary key is SHA-256(code); the raw code is never stored. `exp` (10 min) and `used` (flipped atomically at redemption) make a captured URL die after one use or on expiry. |
| `revocations` | Deny-list of `jti` values for killed web sessions, with the revoked token's own `exp` and a `deny_from` second. Persisted so a restart cannot resurrect logged-out cookies; hydrated into an in-process cache at boot (`src/instrumentation.ts`) and GC'd opportunistically. A logout refuses at once (`deny_from = 0`); a session rotation schedules the refusal one minute ahead (`RENEW_GRACE_SECONDS`) so in-flight requests carrying the replaced credential still land. |

The database path is resolved as `explicit argument → CARBOOK_DB_PATH → ./car_maintenance.db`. That ordering is what lets a deployment keep data outside the checkout, and what lets the test suite run against throwaway files.

---

## 4. Ownership and tenancy

`vehicles.user_id` is the only direct ownership column. Fuel logs, maintenance logs and schedules inherit ownership through their vehicle, so a single ownership check on the vehicle covers the whole subtree.

Every handler follows the same two steps: resolve the caller with `requireUser`, then resolve the record with `requireOwnership`. The second step is what makes a foreign id indistinguishable from a missing one — both answer `404`. Answering `403` would confirm the record exists.

Table names that reach SQL come from `OWNED_TABLES`, an allowlist in `repository.ts`, never from the request body. Values are always bound parameters.

An anonymous caller receives an empty list, not the legacy rows. Records created before the account system exist with `user_id IS NULL` and are intentionally unreachable until they are assigned.

**Guest mode.** A device that never signed in is still a real `users` row: `id = guest:<deviceId>`, `is_guest = 1`. This is the single most useful decision in the auth design — guest data is scoped, readable, syncable and exportable with zero special cases anywhere in the codebase. Linking a guest to a real account reassigns its vehicles and logs in one transaction and re-stamps their `seq` from `sync_counter`, so the account's other devices pull the merged history on their next sync instead of silently missing it.

---

## 5. Sync protocol

Sync is a **cursor**, not a diff. Each of the four syncable tables carries:

| Column | Meaning |
| :--- | :--- |
| `rev` | Per-row version. Incremented on every accepted write. |
| `seq` | Global monotonic position, drawn from `sync_counter`. `NULL` means "never synced". |
| `deleted` | Tombstone. Rows are never physically removed once they have a `seq`. |
| `sync_ts` | Wall-clock of the last write. Breaks ties: highest wins. |
| `baseline_ts` | `maintenance_schedules` only: a second clock for the service-baseline columns. |

A device calls `POST /api/sync` with `{ deviceId, since, pushed }`. The server screens every pushed row before accepting it (full contract in [API.md §9](API.md)): per-row Zod validation built from the same domain schemas the REST layer uses — so *"Zod parse on every write"* genuinely covers pushes now — required-column checks, int/real coercion, ownership, and a **clock clamp** (a client timestamp more than 60 s ahead of the server is untrusted and pinned to server time, so a fast device cannot outrank the authoritative row). Refusals come back per row in `rejected[]` with machine-readable reasons (`missing_id`, `forbidden`, `no_parent`, `invalid_payload:<field>:<message>`); accepts come back per row in `applied[]` with kind `upsert` or `delete`. A row the server already tombstoned is **silently dropped** — a stale offline copy cannot resurrect a deletion. Accepted upserts and delete-tombstones each draw a fresh `seq` from one atomic counter reservation and are written in a single batch, then the server returns `{ serverSeq, pulled, rejected, applied }`: `pulled` holds every row with `seq > since` grouped by table, each with an `upsert` list and a `deleted` id list. The device applies the pull, advances its stored cursor to `serverSeq`, and — through the optional `remarkRejected()` hook in `src/sync/client.ts` — re-marks exactly the refused rows so they stay dirty and retry, instead of being acknowledged and lost.

**seq is stamped by every mutation, on every path.** REST writes (`createVehicle`/`updateVehicle`/`deleteVehicle`, fuel and maintenance add/update/delete, schedule baseline updates, `updateVehicleSpecs`), backup restores, and the guest→account link reassignment all reserve `seq` from the same counter, so a change made anywhere is observable to any device's pull cursor. Deletes are tombstones (`deleted = 1` + `rev + 1` + fresh `seq`) rather than `DELETE FROM` — hard deletes would leave the sequence and other devices would never learn about them. Deleting a vehicle tombstones its whole subtree with one reserved block.

**Mostly one clock per row, except where two writers share a row.** `maintenance_schedules` is edited by the items editor (interval, titles) *and* by every recorded service log (the `last_done_*` baseline). Row-level last-write-wins meant a stale whole-row copy from one device could erase the other's newer half. That table alone merges per **field group** — `config` on `sync_ts`, `baseline` on `baseline_ts` — declared once in `src/sync/fieldGroups.ts` and read by both the server merge and the device writer, so the two adapters cannot drift. Every other table, and every client that sends only `updatedAt`, keeps the row-level rule byte-for-byte.
**The invariant that took the most work.** A pushed row stays dirty until the server acknowledges it, so "is dirty" says nothing about "was sent". The device records the local revision it pushed and compares on apply:

- local revision **equals** the pushed revision → nothing changed in flight → safe to overwrite with the server's value. This is how a lost last-write-wins race converges back to the server's authoritative row.
- local revision **differs** → the user edited while the request was in flight → skip, keep dirty, re-push next round.

Getting this wrong in either direction is silent data loss: the first version of this rule skipped *all* dirty rows, which meant a device that lost a race never adopted the server value and diverged permanently. `mobile/src/device/localStore.test.ts` pins both directions.

Rows created before sync existed are backfilled with a `seq` on first startup, so a client's very first `since = 0` pull receives the entire history.

---

## 6. Device layer

`mobile/` is a separate Vite project, not a build target of the Next.js app. It runs WatermelonDB over a LokiJS adapter in tests and over SQLite on a device.

Two WatermelonDB constraints shaped the schema:

- **`updated_at` is reserved.** WatermelonDB owns that column for its own sync, so business timestamps live in `created_at_iso` / `updated_at_iso` and map to the server's `created_at` / `updated_at` through an explicit key table.
- **Device-only columns.** `updated_at_sync` (the local revision), `_dirty` (`created` / `updated` / `deleted` / `''`) and `_deleted_at` exist only on the device and are never pushed.

Session handling: a stable device id, a refresh token in secure storage, and a 15-minute access token in memory. `POST /api/auth/device` registers or refreshes; the server stores only the SHA-256 of the refresh token, rotates it on every use, and treats a replayed token as theft — it revokes that device's sessions rather than quietly accepting the newer one. A token is bound to the device id that minted it, so presenting a phone's token from a desktop fails.

**Current state, plainly:** the sync contract, the device store and the guest/link flow are implemented and tested end to end in-process (`mobile/src/device/e2e.test.ts` drives a real `WMDBLocalStore` against the real sync server; `runtime.test.ts` and `offline/fetchBridge.test.ts` cover the retry loop and the fetch bridge). The OAuth → device handoff **exists**: the callback deep-links a one-time code, `android/…/MainActivity.java` parses `carbook://login?code=…` (with a legacy `?token=` fallback for old installs) and loads `/api/auth/token-login?code=…` in the WebView. An offline-APK program is in progress — the `mobile/` shell mounts the real web UI over the offline fetch bridge and sync runtime — but the shipped Capacitor config still points at the remote site (`server.url` with `webDir: 'out'` as fallback), so no bundled on-device build is being promised or distributed yet.

---

## 7. AI subsystem

Three capabilities, one gateway, one orchestrator.

**`services/ai.ts`** is the only module that talks to the network. It enforces HTTPS, rejects embedded credentials, blocks private and reserved address ranges, refuses to follow redirects, and applies a deadline to every request. Retries are bounded at three attempts with model rotation, and `NonRetryableAiError` exists so a permanent failure escapes the loop on the first try instead of burning quota three times.

**`services/aiOrchestrator.ts`** decides *whether* to call the network at all, using a four-tier key resolution: the caller's BYOK key (`ai_api_key` per-user row, falling back to the legacy global row) → `SERVER_GEMINI_API_KEY` / `GEMINI_API_KEY` → `SERVER_OPENROUTER_API_KEY` / `OPENROUTER_API_KEY` → none. With no key it does not fail; it falls back to local data.

**`services/automotiveDatabase.ts`** is that fallback: 9 preseeded make/model/year records with full factory specs and maintenance schedules, plus heuristic generators for anything not in the list. Lookup normalises case and spacing, matches on exact model (so `Corolla` never leaks its specs into `Corolla Cross`), and requires the year to fall inside the record's range. A miss produces a heuristic proposal, clearly labelled as such, rather than a confident wrong answer.

**The rule that governs all of it:** AI output is a *proposal*, validated against the Zod schema before it is stored, and stored in a cache the user can inspect — never treated as authority.

---

## 8. Calculation engine

`services/calculator.ts` holds the numbers.

Liters and total cost are bidirectional from price per liter, with no rounding on input — `40.584 L` is stored as `40.584 L`.

Consumption is derived **between consecutive full-tank fills only**:

```
distance   = odometer[n] - odometer[prev full tank]
L/100 km   = (liters / distance) * 100
km/L       = distance / liters
cost/km    = totalCost / distance
```

A partial top-up is stored but produces no consumption figure. Dividing a known liter amount by an unknown distance yields a number that looks precise and is not; showing it would be worse than showing nothing.

Editing or deleting a historical fill re-evaluates every fill after it, because each one's baseline moved.

Schedule status is classified as `ok`, `due_soon` (≤ 1,000 km or ≤ 14 days remaining) or `overdue`, against both a mileage interval and an elapsed-time interval. `PATCH /api/schedules` lets the user set the `last_done_odometer` / `last_done_date` baseline directly, because a car bought used has a service history the default presets know nothing about.

---

## 9. Internationalisation and theming

**i18n.** Dictionaries are TypeScript modules in `src/i18n/` (`ar_cfg.ts`, `en_cfg.ts`, `pl_cfg.ts`) whose content is `.cfg` key-value text parsed at load by `src/i18n/parser.ts`. The parser is deliberately small: skip blank lines and lines starting with `#` or `;`, split on the **first** `=`, trim both halves, drop lines with no `=`. Values are taken literally — quoting is not stripped, so a value written as `"text"` keeps its quote characters. The `*_cfg.ts` modules are the **runtime source of truth**; `src/locales/*.cfg` are *generated mirrors* for translators — each carries a "GENERATED FILE — do not edit by hand" banner and is regenerated with `pnpm gen:locales` (`scripts/gen-locales.mjs` extracts the template literal). A parity test in `tests/i18n.test.ts` asserts the mirrors match the embedded dictionaries byte-for-byte, so drift fails CI. `SUPPORTED_LANGUAGES` in `config.ts` is the registry.

Lookup in `context.tsx` is `t(key, fallback?)`: current locale → English → Arabic → the caller's `fallback` argument → the literal key. A half-finished translation therefore still renders.

Arabic sets `dir = rtl` and the Cairo font. Layout uses CSS logical properties (`text-start`, `border-s`) rather than physical left/right, which is what makes the flip free.

One convention that is easy to get wrong: content branches on `lang !== 'ar'`, never on `lang === 'en'`. The second form silently serves English to every locale that is not English.

**Theming.** `src/theme/context.tsx` defines four themes — Material 3 Expressive (default), Glassmorphism, Light Minimal, Terminal — as CSS custom-property token blocks. Components consume tokens, so adding a theme touches no component file.

**Branding assets.** Two masters live at the repository root: `carbook_app_icon.jpeg` (the square mark) and `carbook_brand_logo.jpeg` (the horizontal lockup); both are the authoritative art and are never edited in place. Everything else is derived from them and is committed as the generated result:

| Surface | File | Notes |
| --- | --- | --- |
| Launcher / PWA mark | `public/logo.png` (512²), `public/icons/icon-192.png`, `icon-512.png`, `apple-touch-icon.png` | Referenced by `src/app/layout.tsx` and `public/manifest.webmanifest`. |
| Maskable PWA icon | `public/icons/icon-maskable-512.png` | The mark inset to 80 % over a blurred extension of its own background, so no flat seam survives the round mask. |
| Favicon | `public/favicon.ico` | Real ICO container: 16/32/48 PNG-encoded entries. |
| Wordmark on dark chrome | `public/logo-wordmark.png` | The lockup with its navy keyed to transparency (luminance ramp), used by the desktop sidebar, the first-run card, and `/app-login`. |
| Plate for light contexts | `public/logo-brand.png` | Opaque navy card, rounded — README letterheads and the printable dossier header, where a transparent wordmark would lose its white half. |
| Android launcher | `android/app/src/main/res/mipmap-{m,h,xh,xxh,xxxh}dpi/ic_launcher{,_round,_foreground}.png` | Legacy PNGs (minSdk 24) plus adaptive foregrounds at 108/162/216/324/432 px; `mipmap-anydpi-v26/*.xml` composites the foreground over `@color/ic_launcher_background`. |
| Splash | `android/app/src/main/res/values/styles.xml` | androidx core-splashscreen draws `@mipmap/ic_launcher` on `windowSplashScreenBackground`, which must equal `ic_launcher_background` (`#121d2f`) or the icon plate reads as a box. `capacitor.config.ts` `android.backgroundColor` matches it too. |
| Bundled shell copies | `mobile/public/logo.png`, `logo-wordmark.png`, `logo-brand.png` | The Capacitor WebView resolves `/…` against `mobile/dist`, so any asset used by shared components must exist there as well as in `public/`. |
| Home-screen widget | `mobile/src/widget/widgetModel.ts` · `widgetSync.ts`, `android/…/CarBookWidget.java` · `CarBookWidgetProvider.java` | The launcher process cannot read the WebView's LokiJS snapshot, so the shell renders a small JSON document — already localized, unit-formatted and status-evaluated — and pushes it through the plugin into SharedPreferences. The provider only lays text out and picks the urgency colour, which is why the card can never disagree with the app. A read that fails is reported, not published: the last snapshot stays on screen rather than being blanked by one bad round-trip. The card's `+` fires `carbook://add-fuel`; `MainActivity` reloads the bundled shell as `https://localhost/?action=add-fuel`, and `src/domain/launchAction.ts` reads it once at mount and opens the app's own fuel-entry form — the widget has no second write path. |

There is no SVG icon and no `drawable*/splash.png` any more: the old `public/icons/icon.svg` and the eleven unreferenced splash bitmaps were deleted with the switch, and nothing in `res/`, the manifest, or Gradle names them. Regeneration is a one-off Sharp pass over the two masters (resize → rounded/circle masks → luminance key → ICO assembly); Sharp is not a declared dependency, so re-generating needs `npx --yes sharp@0.35.5`-style ad-hoc tooling rather than a repo script.

---

## 10. Security model

What is enforced, and the limits of each control.

**Authorization.** `requireUser` / `requireOwnership` / `authErrorResponse` in `services/authz.ts`, applied in every data route. `tests/apiAuth.test.ts` (10 tests) pins the contract from both sides: anonymous writes are rejected on every mutating route, cross-tenant writes to fuel logs, maintenance logs and schedules answer `404`, the real owner can read/write/delete their own records, a session cookie and a bearer token authenticate identically, an unknown id is reported exactly like a foreign one, and an anonymous caller gets an empty vehicle list rather than the unassigned legacy rows. `tests/routeCoverage.test.ts` (15 tests) exercises the remaining route-level contracts (sync POST validation/clamp, backup, reports tenancy, fuel-prices presets, callback cookie flags) directly through the handlers.

**Sessions.** A custom HS256 JWT (`services/auth.ts`). The browser gets a **7-day** `httpOnly` `carbook_session` cookie — shrunk from 30 days so a stolen cookie's blast radius is a quarter of what it was; the OAuth login re-mints it on each sign-in, which behaves like a sliding renewal. Every newly minted token carries a random `jti`, and logout **revokes it server-side** via `revocations` (persisted, rehydrated at boot, bounded in size and retention). Tokens minted before that change still verify until their own `exp` and cannot be revoked (nothing identifies them) — the accepted cost of the transition window. The device gets a 15-minute bearer. `JWT_SECRET` must be stable across restarts or every session drops at once; it is required in production and the OAuth handoff requires the network by design.

**OAuth → device handoff.** Browser sign-in for the app mints a **single-use 10-minute authorization code**, never a durable token in a URL: only SHA-256(code) is stored (`auth_codes`), redemption is atomic (`used = 0` guard with change-count check), and unknown/spent/expired codes answer an indistinguishable `401`. The callback's CSRF gate (nonce mirrored in state and a callback-scoped httpOnly cookie, compared constant-time) is enforced for app and web alike. Legacy installed APKs still forward an old `?token=<30-day JWT>`; that dual-read is removed no earlier than 2026-12-01, which is why deploys must take server-before-APK order ([DEPLOYMENT.md §11](DEPLOYMENT.md)).

**Session durability (why a login survives).** The web session JWT is absolute — 7 days from the moment the OAuth login minted it, and nothing could extend it — so an app opened daily still hit a sign-in prompt on day 8. `/api/auth/renew` rotates a live credential into a fresh one, which keeps the *security* lifetime bounded (a stolen token is still good for at most 7 days, and dies on logout) while making the *practical* lifetime "7 days since last open". The client side is deliberately conservative about when it asks and what it believes: `mobile/src/offline/authBridge.ts` renews at boot only inside the last 3 days of the stored `exp`, and again on `resume` for an app parked in memory, and it drops the stored bearer **only** on an explicit `401`/`403`. An unreachable server, a timeout or a malformed answer keeps the session — a network blip must never look like a logout, which is exactly how the old "logged in user is always logged out" report behaved once any single call failed.

**Rate limiting.** In-route sliding-window throttles (`services/rateLimit.ts`), deliberately *not* global middleware: `login` and `token-login` 10/min per IP, `auth/renew` 6/min per IP (every accepted renewal writes a revocation row, so a renew loop must not be able to grow the table), `auth/device` 20/min per IP, `ai/*` 10/min per user per endpoint. 429 responses carry `Retry-After`; state is a bounded in-process Map (single-process deployment assumption). The IP is the first `X-Forwarded-For` hop — advisory abuse throttle only, never an authorization signal.

**Device tokens.** SHA-256 at rest, rotation on use, reuse detection, device binding. Rotated rows are kept with `revoked_at` set rather than deleted — a replayed token has to remain distinguishable from a token never seen before, or the theft signal is lost.

**SSRF.** Outgoing AI calls require plain HTTPS, reject userinfo in the URL, and reject loopback, RFC 1918, CGNAT, link-local, IPv6 local/multicast/v4-mapped and cloud-metadata ranges in every `inet_aton` spelling (dotted quad, decimal, octal, hex, abbreviated). Redirects are not followed, because following one replays the bearer key to the redirect target. *Known limit:* this validates URL text. A hostname that resolves to a private address — DNS rebinding — needs resolve-then-dial at a layer that can hold a socket, and this one cannot. `tests/aiSecurity.test.ts` (12 tests) pins the guard, the transport hardening and the retry classification.

**Secrets.** BYOK AI keys live in `app_settings` **per user** (one user's key is invisible to another — pinned by `tests/settingsPerUser.test.ts`), server-managed keys in the environment. Neither is ever bundled into client JavaScript and `/api/settings` returns only a masked form. `app_settings` values are plaintext-at-rest; the docs and the `is_encrypted` column say so honestly — no encryption is claimed that the code does not do.

**Excel export.** `services/exportExcel.ts` writes through SheetJS `json_to_sheet`, which emits strings as `t="str"` cells with no `<f>` element — nothing in the output is executable by a spreadsheet. `tests/export.test.ts` asserts that property directly rather than adding quote-prefix escaping that would corrupt legitimate values. There is no CSV export path in the application.

**No telemetry.** No analytics, no tracking pixels, no third-party call other than the AI provider you configure.

---

## 11. Test map

**201 tests across 24 files** in the server workspace *at time of writing* (measured by running `pnpm test`: 20 suites under `tests/` plus **31 colocated `src/` tests in 4 suites** — the CI scope now covers both trees). The `mobile/` workspace runs separately; its device suites were 36 passing + 2 skipped across 4 files when this was counted, and the count is growing while the offline-APK program (WP1) lands in parallel — trust the CI badge, not a snapshot. Both trees run in CI with `pnpm install --frozen-lockfile`.

| File | Covers |
| :--- | :--- |
| `tests/baseline.test.ts` (1) | Harness sanity — one assertion that the runner works. |
| `tests/storage.test.ts` (10) | Zod rejection of invalid domain data, vehicle creation, ACID fuel and maintenance writes that advance the odometer, settings persistence, schedule baseline updates, and owner resolution refusing unknown or unassigned rows. |
| `tests/calculator.test.ts` (7) / `tests/calculatorEdges.test.ts` (13) | Consumption between two full tanks, omission for partial fills while keeping the chain intact, alert classification; edge cases on the same engine. |
| `tests/i18n.test.ts` (19) | `.cfg` parser: comments and blank lines, values containing `=`, loading the Polish dictionary, **ar/en/pl key parity, and the `src/locales/*.cfg` mirrors matching the embedded dictionaries exactly**. |
| `tests/auth.test.ts` (6) | JWT sign/verify, rejection of tampered tokens, tenant isolation, the legacy-claim gate from both sides, and nothing exposed to an anonymous visitor. |
| `tests/authHandoff.test.ts` (17) | The OAuth state-nonce CSRF gate (missing/forged/mismatched state), the one-time `?code=` deep-link handoff (single-use, expiry, no code leak on failure), the legacy `?token=` dual-read window, and constant-time `exp` enforcement. |
| `tests/sessionLifecycle.test.ts` (13) | 7-day mint with `jti`, logout revocation surviving a simulated restart, junk cookies creating no revocation rows, jti-less legacy tokens verifying but unrevocable, and the sliding-window limiter (429 + `Retry-After`, bounded keys, login route wiring). |
| `tests/apiAuth.test.ts` (10) | The route-level authorization contract — see §10. |
| `tests/routeCoverage.test.ts` (15) | Route-level contracts previously untested: sync POST (auth, per-row rejection with siblings applying, future-clock clamp, tombstone after `DELETE /api/fuel`), backup GET shape, reports tenancy, `GET /api/settings/fuel-prices` exact EG presets, callback cookie flags. |
| `tests/syncCorrectness.test.ts` (9) | seq stamped by REST mutations and propagated without restart; delete cascades as per-child tombstones; fuel/maintenance deletes propagate and are not resurrected; the client `remarkRejected` re-marks exactly refused rows; per-row push validation, int/real coercion, future-clock clamp. |
| `tests/settingsPerUser.test.ts` (5) | `ai_api_key` invisible across users and no fake encryption claim; `ai_provider` stays global; EG geoPreset fallback (never stale hardcoded prices); per-user `fuel_types` with legacy global fallback; AI-derived spec-cache rows scoped to their owner. |
| `tests/aiOrchestrator.test.ts` (4) | Keyless operation: preseeded specs served and cached in SQLite, heuristic specs for unknown models, schedule caching, and doctor advice. |
| `tests/aiRefusal.test.ts` (3) | Refusal paths: a schema-failing schedule proposal means bounded retries, **zero invalid writes**, and an explicit heuristic fallback; a non-retryable provider failure escapes after one attempt; config resolution stays provider-correct with no network call. |
| `tests/aiSecurity.test.ts` (12) | SSRF guard across every address spelling, redirect refusal, timeouts, and retry classification. |
| `tests/vehicleSpecs.test.ts` (6) | Exact-match lookup, case and space normalisation, no prefix inheritance, inclusive year ranges, blank inputs, heuristic fallback. |
| `tests/geoPricing.test.ts` (5) | Country presets, timezone detection, and supported-country listing. |
| `tests/export.test.ts` (9) | Workbook and sheet structure for the dossier, maintenance and fuel exports in both languages, legacy parts formats, column auto-fit, and cell typing. |
| `tests/maintenanceTotals.test.ts` (4) | Parts/labor/total summation rules used by the maintenance tab. |
| `tests/notifications.test.ts` (2) | Notification support detection, and the urgent-schedule filter that prevents repeat alerts. |
| `src/persistence/sync.test.ts` (16) | Server contract: push and pull, device-to-device propagation, a vehicle and its logs in one request, foreign-child rejection, last-write-wins in both directions, tombstones, cursor advance, and the per-field-group merge on `maintenance_schedules` (stale config cannot erase a newer baseline and vice versa, wholly-stale pushes drop silently, pre-group clients still stamp both). |
| `src/sync/fieldGroups.test.ts` (20) | The group declaration itself: every column grouped exactly once, attribution of a written column set, stamp inheritance for old clients, and which groups a push is allowed to write. |
| `src/services/backup.test.ts` (7) | Tenant-scoped export, merge restore (recreates deleted rows, never overwrites a newer local edit), replace restore, refusal to land rows under a foreign vehicle, rejection of a non-CarBook file, and restored rows becoming visible through the sync cursor. |
| `src/services/deviceAuth.test.ts` (8) | Guest registration, malformed device id rejection, refresh rotation, reuse detection revoking every session, two devices signed in at once, cross-device token rejection, and guest→account linking including its idempotent and refusal cases. |
| `src/sync/client.test.ts` (6) | `syncOnce` ordering: apply pulled rows before advancing the cursor, do not advance if applying throws, surface HTTP and `success:false` failures, send a bearer token when given one, re-mark refused rows through the optional `remarkRejected` hook. |

`mobile/` (its own `pnpm test`): `device/localStore.test.ts` (in-flight edit and delete survival, LWW convergence when a push loses, cursor persistence), `device/session.test.ts` (register/refresh/reuse/link lifecycle), `device/runtime.test.ts` (bounded retry loop with explicit failure), `device/e2e.test.ts` (device ⇄ server sync end to end, tenant isolation), `offline/fetchBridge.test.ts` (the offline API bridge answers the web UI's fetches from WatermelonDB).

`pnpm run typecheck` runs `tsc --noEmit` in strict mode across the whole tree; `mobile/` has its own. Both are clean, and so is lint — and CI now **enforces** it: `pnpm lint` (`next lint` over ESLint pinned at `eslint@8.57.1` + `eslint-config-next@15.5.28`, the exact pair matching the installed Next 15.5.28) is a blocking step, so new **errors** fail the pipeline. Pre-existing stylistic findings (`no-explicit-any` etc.) are downgraded to **warnings** — 237 at time of writing, measured with `pnpm lint | grep -c "Warning:"` — under a ratchet policy: the number may only shrink, never grow.

---

## 12. Known gaps

Stated here so nobody has to rediscover them:

- **The Capacitor shell still loads the remote site** (`server.url` in `capacitor.config.ts`), so the offline device layer does not yet run from a bundled build. An offline-APK program (shell mounting the web UI over `mobile/src/offline/`'s fetch bridge) is in progress; no on-device build is being promised while it lands.
- **`better-sqlite3` and `drizzle-kit` were removed** (2026-11-01 cleanup: declared, imported nowhere; gates re-run green after the removal).
- **DNS rebinding** is not defended against, as noted in §10.
- **The legacy `?token=` dual-read window** in `/api/auth/token-login` still accepts pre-T6 30-day JWTs (unrevocable, no `jti`) until its documented removal date, no earlier than 2026-12-01.
- **237 lint warnings** — stylistic findings (`no-explicit-any` and friends) grandfathered as warnings under the §11 ratchet; the pipeline only blocks on errors.
- **Revocation and rate-limit state are per-process.** Correct for the supported single-Node-server deployment (the app ships exactly one); a hypothetical multi-worker deploy would need shared state for both.

*Closed since the previous revision of this document:* vehicle edit/delete now exist as `PUT`/`DELETE /api/vehicles` and in the web UI; the OAuth → device one-time-code handoff is implemented (`auth_codes`, `MainActivity`, `token-login`); `LICENSE` exists (MIT); the `mobile/` `@sync` alias now resolves to the real shared directory.
