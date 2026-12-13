# CarBook UI Reorganization Plan — executor handoff

- **Executor:** qwen 3.8 (or any coding agent). This document is the complete task specification.
- **Author / reviewer:** Qoder session of 2026-12-13, on behalf of the owner.
- **Baseline:** `main` @ `6287638` (v1.5.1). All file:line references below were verified against this baseline.
- **Status:** approved plan, NOT yet implemented. No slice has been started.
- **Scope:** reorganize existing surfaces for clarity and hierarchy. This is **not** a feature copy of Fuelio and **not** a visual rebrand.

Reference material: four Fuelio screenshots supplied by the owner (calculator tab, grouped drawer, home cards, month-grouped timeline). Session evidence screenshots of the current CarBook build are at `H:\tmp\shots\S2-dashboard.png`, `S2c-dashboard-bottom.png`, `S3-fueltab.png`, `S4-mainttab.png`, `S5-doctor.png`, `S6-reports.png`, `S7b-settings-mid.png`, `S7d-settings-end.png`, `S8-drawer.png` (local, not committed). Section 8 contains a seed recipe so the executor can regenerate equivalent evidence itself.

---

## 1. Verdict (why this plan exists)

Fuelio is not more professional in features or craft — it is more professional in **information hierarchy**. CarBook's Reports dossier (2×2 stat grid) and AI Doctor screens already use good grammar; the gap is concentrated in the dashboard, the two log lists, settings, and navigation.

Therefore: adopt Fuelio's *organizing principles*, not its feature set. Keep CarBook's differentiators: AI doctor, offline-first sync, home-screen widget, inspection dossier, Arabic-first RTL.

## 2. Principles extracted from the reference screenshots

1. **Section header → card → rows**, everywhere. Every row = icon chip + small label + one big value + unit/amount on the far side.
2. **Time is a first-class grouping:** month headers, timeline spine, odometer context per entry.
3. **One hero number per answer** (dark Result card); inputs grouped in a single card with explicit unit dropdowns.
4. **Navigation = 4 labeled destinations + a grouped drawer** with dividers for the long tail.
5. **Humanized dates** ("2 days ago") and per-section kebab menus instead of scattered buttons.

## 3. Measured defects in the current build (reproduced, not theorized)

Each item below was observed in a real headless-Chromium session, Arabic RTL, 412×915, with seeded data (Section 8).

1. **Dashboard stat waste.** Four full-width stat cards (~370 px) stack before any content; no this-month framing, no trend, no last-price provenance. Recent-entry rows are dense wrapped sentences with orphaned "(كم)" fragments. File: `src/components/tabs/OverviewTab.tsx`.
2. **Two log grammars for the same data.** Fuel and maintenance lists render differently; no month grouping anywhere; maintenance shows raw ISO `2026-12-11` (`src/components/tabs/MaintenanceTab.tsx:71` and `:172`) while fuel shows "١١ ديسمبر ٢٠٢٦"; next-due odometer never appears in a log row.
3. **Silent money loss #1 (maintenance).** Typing 1450 into "إجمالي قطع الغيار" + 350 labor displays total 1800, but save writes parts=0 / total=350: `maintenanceSavePayload` always overwrites `partsCost` with the parts-row sum (`src/hooks/formModel.ts:235` and `:245`). The parts field is editable exactly when the parts list is empty (`src/components/modals/MaintenanceLogModal.tsx:280`), i.e. precisely when its value is discarded.
4. **Silent money loss #2 (fuel).** Typing total 830 after 40 L rewrote liters to 37.303: editing total recomputes liters from total/price (`src/components/modals/FuelLogModal.tsx:145-147`); editing liters recomputes total (`:117-123`). No indication of which field is authoritative.
5. **Navigation cramp.** Bottom nav has 5 destinations with 2-line wrapped labels (`src/components/layout/MobileBottomNav.tsx`); the "menu" is only an account popover, so settings / schedules / language live as four unlabeled top-bar icons (`src/components/layout/MobileTopBar.tsx`).
6. **Settings sprawl.** Eight equal-weight cards over ~3.5 viewports (`src/components/tabs/SettingsTab.tsx`); theme descriptions are English strings inside an Arabic UI; the green AI status chip overlaps its own section title (see `S7d-settings-end.png`).
7. **FAB occlusion.** The floating action button covers content on every tab (it hid the "جاهز للطباعة" chip in Reports and a settings row label). File: `src/components/layout/MobileFab.tsx`.
8. **Floating sync chip.** The sync status chip floats over the first card's edge instead of being docked. File: `mobile/src/components/StatusChip.tsx`.

## 4. Global rules (apply to EVERY slice)

1. **No new dependencies.** Charts are inline SVG; sheets/drawers reuse existing primitives.
2. **Shared-layer edits stay additive.** Do not rewrite or delete uninspected code; do not change middleware, CORS, auth, sync, or any security/ownership assertion.
3. **Keep the gate green:** `pnpm test` (774 tests at baseline), `pnpm typecheck` (`tsc --noEmit`), `pnpm lint` (`next lint`) must all exit 0 after every slice. Report exit codes.
4. **Tests per repo convention:** behavioural vitest for pure helpers (precedent `tests/decimalText.test.ts`); source-contract regex tests for UI shape (precedents `tests/fuelEntryModalLayout.test.ts`, `tests/settingsPriceEditing.test.ts`). The repo has **no jsdom / testing-library** — do not add one.
5. **Browser proof per slice:** headless Chrome, Arabic RTL, at **360 px and 412 px** widths, before/after screenshots. Any numeric field touched must be typed with the Arabic decimal separator `٫` (U+066B) and with Arabic-Indic digits, then reloaded to prove persistence (see `tests/decimalText.test.ts` and the decimal-text pattern in `src/services/decimalText.ts`).
6. **i18n:** every new UI string goes into **all three** locale dictionaries: `src/i18n/ar_cfg.ts`, `src/i18n/en_cfg.ts`, `src/i18n/pl_cfg.ts`. Arabic is the owner's UI language; no English prose may remain in Arabic surfaces.
7. **No commits, pushes, tags, or releases unless the owner explicitly asks.** Commit messages, if ever authorized, are English.
8. **Core Rule 7:** no slice is "complete" without concrete automated test evidence plus the browser screenshots. State applied / verified / pending separately; never let one check imply another.
9. **Bounded retries and explicit failure states** for anything async; do not mark a task complete on a theory.
10. **Do not copy Fuelio features:** no gas-station map, no Sygic/GPS integration, no Dropbox/Drive backup, no Pro tier, no Fuelio branding or asset reuse.

## 5. Slices (execute in this order)

### S0 — Trust fixes: money is never silently rewritten (do first; small)

- **Goal:** remove both silent money-loss defects; make derived fields visibly derived.
- **Files:** `src/hooks/formModel.ts`, `src/components/modals/FuelLogModal.tsx`, `src/components/modals/MaintenanceLogModal.tsx`, tests.
- **Changes:**
  - `maintenanceSavePayload`: when `partsList` is empty, honor the typed `partsCost` (mirror the existing honesty rule already documented for `deriveMaintenanceTotal` in `src/components/tabs/maintenanceTotals.ts`); when parts rows exist, their sum wins and the summary field stays readOnly.
  - FuelLogModal: at most one derived field at a time, marked derived (readOnly + hint text). Editing total must never rewrite typed liters; editing liters must never rewrite a typed total. Price remains the preset anchor and is shown as derived when computed.
- **Acceptance criteria:**
  - 40 L + 830 total saves as liters=40, total=830, with price displayed as derived 20.75.
  - 1450 parts + 350 labor with no parts rows saves partsCost=1450, totalCost=1800.
  - With parts rows present, the parts summary remains the row sum and readOnly.
- **Tests:** extend the formModel behavioural tests; add a modal source-contract test pinning "no cross-field overwrite without a derived marker".
- **Evidence:** exit codes; before/after screenshots of both modals; typed-value persistence after reload.

### S1 — One row/card grammar

- **Goal:** a single visual grammar for every metric row and section card.
- **Files:** new `src/components/ui/MetricRow.tsx`, new `src/components/ui/SectionCard.tsx`; adopt in `src/components/tabs/OverviewTab.tsx`, `FuelTab.tsx`, `MaintenanceTab.tsx`, and the dashboard recent lists.
- **Changes:** primitive = icon chip + small label + one big `tabular-nums` value + unit/amount slot on the far side + optional kebab. SectionCard = header (title + optional kebab + optional "عرض الكل") + body. Reuse the grammar ReportsTab already uses for its 2×2 grid.
- **Acceptance criteria:** a contract test asserts all four surfaces import the same primitives; no surface keeps bespoke row markup for metrics.
- **Tests:** source-contract test (imports + absence of old row markup); visual screenshots at both widths.
- **Evidence:** before/after screenshots of dashboard, fuel list, maintenance list.

### S2 — Dashboard restructure

- **Goal:** answer "how is my car doing this month?" in the first viewport.
- **Files:** `src/components/tabs/OverviewTab.tsx`, new `src/components/ui/Sparkline.tsx`.
- **Changes:** hero summary card (this-month cost, last price + relative age "منذ يومين", average consumption + change vs previous fill); 2×2 stat grid via S1 primitives; then sections الوقود / التكاليف / الاتجاه / الأخير with headers and "عرض الكل"; inline-SVG sparkline from existing reports data (no chart library); one dismissible banner slot.
- **Acceptance criteria:** first viewport at 412×915 contains hero + stat grid; sparkline renders from real log data and hides gracefully with <2 points; banner dismissal persists.
- **Tests:** behavioural tests for the month/average/delta selectors (pure functions); source-contract test for section order; sparkline empty-data test.
- **Evidence:** screenshots top/mid/bottom at both widths, RTL.

### S3 — Timeline log

- **Goal:** one chronological story of the car, grouped by month.
- **Files:** new `src/components/ui/Timeline.tsx`, new hook `useVehicleTimeline` (place beside existing hooks in `src/hooks/`); `FuelTab.tsx` and `MaintenanceTab.tsx` become filtered views of it.
- **Changes:** month group headers; spine icon nodes (spine on the right in RTL); odometer context per entry; cost on the far side; service chips carrying the Arabic note and next-due odometer; fuel chips for full-tank and consumption.
- **Acceptance criteria:** month headers present for the seeded Oct/Nov/Dec data; next-due chip visible on the service row; RTL spine correct at 360 px; filtering by tab shows only that domain but identical grammar.
- **Tests:** behavioural tests for grouping/ordering (pure); source-contract test that both tabs render `Timeline`.
- **Evidence:** screenshots of both tabs with seeded data, both widths.

### S4 — Navigation IA

- **Goal:** 4 labeled destinations + a grouped drawer for the long tail.
- **Files:** `src/components/layout/MobileBottomNav.tsx`, `MobileTopBar.tsx`, new `src/components/layout/MobileDrawer.tsx`, tab registry in `src/app/page.tsx`.
- **Changes:** bottom nav = لوحة / تفويل / صيانة / الطبيب with an active pill that includes the label; long tail (تقرير الفحص، جدول الصيانة، الإعدادات، اللغة، النسخ الاحتياطي) moves into a drawer sheet with divider-separated groups; drawer registers through the existing LIFO overlay stack (`src/components/ui/overlayStack.ts`, `useOverlayRegistration.ts`) so Android hardware Back closes it; top bar keeps vehicle chip + docked sync status only.
- **Acceptance criteria:** no nav label wraps to a second line at 360 px; drawer groups render with dividers; Back closes drawer before anything else; no destination is unreachable.
- **Tests:** source-contract test for 4 destinations + drawer registration; overlay-stack behavioural test extended for the drawer.
- **Evidence:** screenshots of nav at 360 px, drawer open, and Back behaviour note.

### S5 — Settings IA

- **Goal:** any settings group reachable within two viewports.
- **Files:** `src/components/tabs/SettingsTab.tsx`, locale cfgs.
- **Changes:** group the eight cards into sections with a sticky section-index chip row (الحساب والبيانات / الوقود / التنبيهات / المظهر واللغة / AI والإصدار); fuel-type editor and theme picker become sheets; theme descriptions translated via i18n keys (all three locales); AI status chip becomes a static header element (fixes the observed overlap).
- **Acceptance criteria:** index chips scroll to their section; no English prose in the Arabic UI; chip never overlaps a title at any scroll position; first viewport shows index + first group.
- **Tests:** source-contract test for section grouping + chip positioning class; locale-completeness test for the new keys.
- **Evidence:** screenshots top/mid/end at both widths.

### S6 — Consistency pass

- **Goal:** one formatter, one rounding policy, no occlusion.
- **Files:** new `src/services/dates.ts`, new `src/services/numbers.ts`; all list/tab consumers; `src/components/layout/MobileFab.tsx`; `mobile/src/components/StatusChip.tsx`.
- **Changes:** single date helper (Arabic long form + relative "منذ يومين") used by every list, replacing raw ISO at `MaintenanceTab.tsx:71`/`:172`; single rounding policy (money 2 dp, liters 1–2 dp, consumption 1–2 dp) replacing 37.303-style noise; bottom safe-area padding on the scroll container so the FAB never occludes content; sync chip docked in the top bar.
- **Acceptance criteria:** contract tests pin formatter usage in every list; a geometry check proves the FAB rect intersects no interactive element rect at 360 px; no raw ISO dates remain in UI lists.
- **Tests:** behavioural tests for both helpers (including Arabic-Indic input and relative-date boundaries); source-contract tests for consumer usage.
- **Evidence:** screenshots proving FAB clearance and docked chip, both widths.

### S7 — OPTIONAL, owner-gated: trip-cost calculator

- **Goal:** a calculator screen with grouped input card + one hero Result card, prefilled from the owner's logs, with a "vs your average" delta. Our units (EGP, l/100km, km), our data.
- **Status:** do NOT start without an explicit owner yes. This is the only slice that adds a Fuelio-like capability; skip it for pure reorganization.
- **If approved:** new tab or drawer entry, pure calculation helpers with behavioural tests (including `٫` input via the existing `src/services/decimalText.ts` normaliser), hero result card via S1 primitives.

## 6. Ordering and delivery

Order: **S0 → S1 → S2 + S3 → S4 → S5 → S6**; S7 only on owner approval. Each slice is independently shippable.

Per-slice delivery report must contain: files changed; test/typecheck/lint exit codes; before/after counts where relevant; screenshots at 360 and 412 px RTL; negative confirmations (e.g. "no nav label wraps", "FAB intersects nothing"); what remains pending. Do not commit unless the owner asks.

## 7. Non-goals

- No backend/API changes (S0 is client-side payload honesty only).
- No auth, sync, CORS, or security assertion changes.
- No theme-default change: a calm light theme ("Light Minimal") already exists; making it default is an owner decision, not work.
- No redesign of Doctor/Reports grammar beyond adopting the S1 primitives.
- No Fuelio feature or asset copying (see Global rule 10).

## 8. Reproduction recipe (regenerate the evidence yourself)

Dev server: in `mobile/`, `npx vite --port 5199 --strictPort`. Browser: headless Chrome with `--headless=new --remote-debugging-port=9333 --lang=ar --accept-lang=ar --window-size=412,915`, then CDP `Emulation.setDeviceMetricsOverride` 412×915 @2 mobile (repeat at 360×780). The scroll container is `main.overflow-y-auto`, **not** `document.scrollingElement`. Type with real `Input.dispatchKeyEvent` events; click below-fold elements only after `scrollIntoView`.

Seed via the app UI (offline mode is fine; sync failures are expected and irrelevant):

1. Vehicle: name `شيفروليه ماليبو`, make `Chevrolet`, model `Malibu`, year `2019`, initial odometer `220923`.
2. Fuel entries (date / odometer / liters / total; preset price 22.25):
   - `2026-10-15` / `220923` / `40` / `830` — with the S0 bug present, liters silently becomes 37.303; after S0 it must stay 40.
   - `2026-11-20` / `221480` / `42` / `934.5`
   - `2026-12-11` / `222060` / `38.4` / `854.4`
3. Service: `2026-12-11` / `222060` / title `تغيير زيت المحرك وفلتر الزيت` / parts `1450` / labor `350` / workshop `مركز صيانة معتمد` / next-due odometer `227100` — with the S0 bug present, saved total is 350; after S0 it must be 1800.

Settings persist in localStorage (`carbook_offline_settings`); vehicles/logs persist in IndexedDB. A fresh Chrome profile loses IndexedDB — reseed if you restart the browser with a new `--user-data-dir`.

## 9. Open owner decisions (do not decide these yourself)

1. Approve or skip S7 (calculator).
2. Whether "Light Minimal" becomes the default theme.
3. Global pump-price mechanism and current Egyptian prices (separate open item; out of scope for this plan).

## 10. Execution checklist (owner-commissioned run, started 2026-12-13)

The owner asked on 2026-12-13 to execute this plan in-session, with a ticked task list, tests, and feedback. Ticks below are updated only with concrete evidence (test exit codes + browser screenshots). S7 remains untouched pending owner approval.

- [x] S0a — maintenance: typed parts total honored when no parts rows (`formModel.ts`) — browser: 1450+350 saves "الإجمالي الكلي: 1800 ج.م (1450 قطع + 350 مصنعية)"
- [x] S0b — fuel: last-two-edits authority model, derived field marked, no silent cross-rewrite (`fuelEntryMath.ts` + `FuelLogModal.tsx`); three money fields converted to the Arabic-decimal text pattern
- [x] S0c — S0 tests green + browser proof: 65 files / 791 tests exit 0, tsc 0, lint 0; typed 40 L then 830 → liters stays 40, price shows derived 20.75 with "محسوب تلقائياً" chip; `٣٨٫٤`/`٨٥٤٫٤` → 38.4/854.4 and persist after reload (`T0-fuel-derived.png`, `T0-fuel-list.png`, `T0-maint-form.png`, `T0-maint-list.png`)
- [x] S1 — `MetricRow` / `SectionCard` primitives created and adopted by the dashboard (hero rows, metrics/alerts/trends/recent sections). Deviation: Fuel/Maintenance tab adoption of the row grammar lands together with S3 `Timeline` (the timeline rows reuse `MetricRow`), so the log tabs are not rewritten twice. Contract tests `tests/uiGrammar.test.ts` (MetricRow/SectionCard shape, Overview imports, old 4-col grid removed).
- [x] S2 — dashboard hero (month spend + last-price provenance + relative age), metrics `SectionCard`, alerts `SectionCard`, trends `SectionCard` with inline-SVG `Sparkline` (no chart dep, null below 2 points), dismissible banner persisted in localStorage (`carbook_ov_banner`). Helpers `overviewSummary`/`dates`/`numbers`; 9 new i18n keys ×3 locales; tests `overviewSummary` (6) + `datesNumbers` (7) + grammar (6). Browser proof RTL 412+360 px: hero 2629.92 ج.م, last price 22.25 with "١٣ ديسمبر ٢٠٢٦ · اليوم", avg 8.21 with +5.2% delta, sparkline polyline `0.00,28.00 100.00,4.00` tinted rose-300 on a worsening trend, banner gone after reload (`T1-dashboard-top/mid/trends/360.png`, `T2-dashboard-top/trends/trends-360.png`).
- [x] S3 — month-grouped `Timeline` (`src/components/ui/Timeline.tsx` + pure `src/services/timeline.ts` + `useVehicleTimeline` hook); Fuel/Maintenance mobile feeds are now filtered views of it (desktop tables untouched). Month headers, logical-`start` spine (right in RTL), odometer context (+Δkm since the next older reading, null when not forward), trailing cost, fuel chips (consumption / liters@price / full-tank), service chips (next-due odometer / parts / parts+labor breakdown / workshop+notes). Tests: `tests/timeline.test.ts` (9 behavioural: grouping, same-date tiebreak, unsorted input, forward-only Δ, null odometer, filtered views, empty) + `tests/timelineUi.test.ts` (5 source-contract). Browser proof RTL 412+360 px: headers ديسمبر/نوفمبر/أكتوبر ٢٠٢٦, spine x=377/412 (right), next-due "القادمة عند 227,100 كم", breakdown "1450 قطع + 350 مصنعية" (`T3-fuel-412.png`, `T3-fuel-412-bottom.png`, `T3-maint-412.png`, `T3-fuel-360.png`, `T3-maint-360.png`). Gate: 70 files / 823 tests exit 0, tsc 0, lint 0.
- [x] S4 — 4-destination bottom nav + grouped drawer via overlay stack. `MobileBottomNav.tsx` = overview/fuel/maintenance/doctor + a fifth drawer trigger (active when a long-tail tab is open); `MobileTopBar.tsx` reduced to logo + odometer chip + vehicle switcher (its dead props removed from the interface and the `page.tsx` call site); new `MobileDrawer.tsx` bottom sheet with three divider-separated groups (التنقل / التفضيلات / الحساب) carrying تقرير الفحص، كتالوج المواصفات، جدول الصيانة (urgent badge)، الإعدادات، النسخ الاحتياطي، اللغة، الحساب — language and account reuse the shared `Menu`/`MenuItem` primitive (`drop="up"`) so every surface keeps one pattern; drawer registers through `useOverlayRegistration`. Tests: `tests/navigationIa.test.ts` (9: exactly four destinations, drawer mount/wiring, group order, short-label width budget), `src/components/ui/overlayStack.test.ts` (drawer-over-FAB unwind), `tests/headerMenuLanguage.test.ts` migrated to the new architecture (mobile language/account chrome now asserted against the drawer, plus a negative test that the top bar keeps none of it) — 91 tests. 11 `navtab_*`/`drawer_*` keys ×3 locales. Browser proof (real app module instance, not a copy): overlay depth 0 → FAB 1 → drawer 2; one `closeTopOverlay()` press closed the drawer only (FAB menu survived), second press closed the FAB, third returned false → Back exits. Nav metrics at 360 px in ar/en/pl: 5 slots, `scrollWidth-clientWidth = 0`, every label 1 line, active pill never clipped (deviation: labels shortened to لوحة / تفويل / صيانة / طبيب / المزيد and pill padding reduced to `px-1 gap-1`, because "لوحة التحكم" and "التفويل" clipped inside the 70 px slot at the plan's original wording; pinned by the label-length test). Screenshots: `T4-nav-360-overview/fuel/doctor/more-active/en/pl.png`, `T4-drawer-360.png`, `T4-drawer-412.png`, `T4-drawer-lang-360.png` (panel top 373 / bottom 584 inside the 780 px viewport), `T4-back-1-press-360.png`, `T4-shell-412.png`. Gate: 71 files / 865 tests exit 0, tsc 0, lint 0. Follow-up for S6: the sync dot still floats in the left gutter using clearance computed from the removed top-bar buttons, and the odometer chip renders `220,923` Latin digits in the Arabic UI.
- [x] S5 — settings sections + index chips + sheets + translated theme descriptions + chip overlap fix. `SettingsTab.tsx` now renders five sections from one `SETTINGS_GROUPS` table (الحساب والبيانات → account + backup, الوقود → fuel pricing, التنبيهات → notifications, المظهر واللغة → language + theme, الذكاء الاصطناعي والإصدار → AI + version); the cards were reordered to match, each section gets an icon heading with a hairline and a `scroll-mt-[7.5rem]` anchor, and a sticky chip row above them jumps by anchor id. Fuel-type rows and the four-option theme grid moved into `Modal` sheets (both join the overlay stack, so Back/Escape closes them); the fuel card keeps country pick + auto-detect and states `{n} نوع مُعد`, the theme card states the current swatches + description. Theme descriptions come from `theme_<code>_desc` keys (14 new keys ×3 locales) — the English registry strings are no longer rendered. AI header: `animate-pulse` removed, row wraps, chip `shrink-0`; the notifications header got the same wrap-safe row because its long Arabic title was being squeezed into three lines by the status chip. Tests: `tests/settingsIa.test.ts` (25: group table order, sticky class + jump, heading/card DOM order, sheet wiring, decimal-field pattern kept, no `th.description`, placeholder parity, key completeness ×3 locales) + `doctorLanguage` fixture gained `n`. Browser proof RTL 360+412 px: 5 chips, chip row pins at `top 68 == header bottom 68` while scrolled (0 px hidden), 3 of 5 visible with sideways scroll; fuel sheet opens with 10 inputs / 5 `inputMode="decimal"` price fields and closes on Escape; theme sheet shows all four themes with Arabic descriptions; heading/chip intersection scan returns `[]` at every scroll position (`T5-settings-{360,412}-{top,fuel,mid,end}.png`, `T5-fuel-sheet-{360,412}.png`, `T5-theme-sheet-{360,412}.png`). Gate: 72 files / 889 tests exit 0, tsc 0, lint 0. Known transient: the floating sync dot still sits in the left gutter over the sticky chip row until S6 docks it.
- [x] S6 — shared date/number helpers, FAB safe-area, docked sync chip. `src/services/dates.ts` gained `formatLongDate` (report cover: السبت/الأحد + long month) and `formatTimestamp` (day + short month + wall time); `src/services/numbers.ts` stays the only rounding policy. Every UI display format now goes through them: `OverviewTab` (odometer, both cost totals, the three alert km variants, recent fuel/service rows, liters, price/L, consumption), `FuelTab` + `MaintenanceTab` desktop tables (odometer, liters, price/L, total, parts/labor, part cost, service date), `SchedulesTab` (confirm message, header chip, interval, last-done odometer, remaining-km phrases, linked-log date inside the sentence), `ReportsTab` (cover date, odometer, maintenance total sum, table odometer/part/total cells), `DoctorTab`, `MobileTopBar`, `DesktopHeader`, and the mobile `StatusChip`. Raw output removed: `MaintenanceTab.tsx` desktop `{log.serviceDate}` → `formatDate`, `SettingsTab` backup preview `exportedAt.slice(0, 10)` → `formatDate`, `StatusChip`'s private `Intl.DateTimeFormat(lang, …)` + `toLocaleString()` fallback → `formatTimestamp` (it was also bypassing `localeFor`, so Arabic rendered as bare `ar`), `ReportsTab`'s inline `toLocaleDateString(localeFor(lang))` → `formatLongDate`. Occlusion: FAB moved to `bottom-[calc(5rem+env(safe-area-inset-bottom))]` and the scroll body from `pb-36` to `pb-[calc(9rem+env(safe-area-inset-bottom))]`, so the dock inset lifts the content with it. Docking: `MobileTopBar` publishes `<span id="carbook-topbar-status">` as its last header child; `StatusChip` portals its dot+panel into it with bounded retries (20 × 50 ms) and keeps the old fixed gutter position as the web fallback; the docked panel is `position: fixed` anchored under the header (`header.bottom + 8`) with an RTL-aware inline-end offset. Tests: `tests/consistencyPass.test.ts` (35: no `toLocale*`/locale-arg `Intl` in any tab, chrome or shell component; formatter imports pinned per list; text-position raw-date scan with a `value={}` carve-out for date inputs; safe-area strings; dock slot + portal + fallback contracts; helper behaviour for ar/en/pl, Arabic-Indic digits, and unparseable input). Gate: **73 files / 925 tests exit 0**, `tsc --noEmit` 0 (web) and 0 (mobile), `next lint` 0 errors. Browser proof (dev shell, RTL Arabic, 360 + 412 px): header height unchanged at 68 px with the dot at `[14,18,44,49]` inside it, `overlapsOdo: false`, and `overlapsNav: false` on the settings sticky chip row (the S4/S5 follow-up is gone); open panel `[14,76,334,250]` → below the header, fully in view; FAB `[20,644,76,700]` intersects **0** interactive elements on overview and settings at both widths, and the last in-flow control clears it by 151/108 px (overview) and 33 px (settings end); scans for `\d+\.\d{3,}` and `\d{4}-\d{2}-\d{2}` return `[]` on overview, fuel, settings and the desktop maintenance/fuel/report tables, which render `١١ ديسمبر ٢٠٢٦`, `220,923 كم`, `1450 ج.م (قطع) + 350`, `854.4`, `8.42 لتر/100كم` (`T6-shell-{360,412}.png`, `T6-panel-{360,412}.png`, `T6-settings-{360,412}.png`, `T6-fab-bottom-{360,412}.png`, `T6-fuel-{360,412}.png`, `T6-desktop-*.png`). Deviations: `fmtInt` deliberately keeps Latin grouping digits (`220,923`) — dates render Arabic-Indic, and switching every numeral in the app is an owner visual call, not a formatter bug (pinned by `datesNumbers.test.ts`); `env(safe-area-inset-bottom)` measures 0 in headless emulation, so only the non-inset part of the clearance is browser-provable here. Follow-up (not S6): the sync failure panel interpolates the internal English message from `mobile/src/device/runtime.ts:34` into the Arabic `sync_failed` string.
- [x] Gate — run after every slice, all exit 0: S0 65 files/791 tests → S1+S2 68/809 → S3 70/823 → S4 71/865 → S5 72/889 → **S6 73/925** (baseline before the plan was 63/774). Final 2026-12-13 run: `pnpm test` exit 0, `pnpm typecheck` exit 0, `pnpm lint` exit 0 (warnings only, all pre-existing `no-explicit-any`), plus the shell project: `mobile` `vitest run` 18 files/211 tests exit 0, `mobile` `tsc --noEmit` exit 0, `vite build` exit 0. 360 + 412 px RTL Arabic screenshots captured for S1–S6 under `H:/tmp/shots/` (`T1-*` row grammar, `T2-*` dashboard, `T3-*` timeline, `T4-*` nav/drawer/back-stack, `T5-*` settings/sheets, `T6-*` consistency), plus 1280 px desktop-table proof in S6.
- [x] R — v1.5.1 release verification (owed from previous batch): CI runs 48546658268 + 48546636064 completed/success; live `/api/app-version` = 1.5.1/10501; live OPTIONS fuel-prices carries `access-control-allow-origin: https://localhost` (before: bare 204, no ACAO); Release v1.5.1 assets live; downloaded APK sha256 = published `33dce685…ba61`, badging versionCode 10501 / versionName 1.5.1, signer CN=CarBook Release, shipped SettingsTab chunk contains the Arabic-decimal normaliser. Handover: `H:\tmp\CarBook-v1.5.1.apk`.