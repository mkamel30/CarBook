# CarBook Deployment Guide

Self-hosting runbook for a single-owner CarBook instance. Written against the reference deployment on Oracle Cloud Infrastructure, but nothing here is OCI-specific.

> **Read §1 before touching a live instance.** The production database holds real, irreplaceable vehicle history. Every step below assumes it has been backed up first.

---

## 1. Before you start

**Back up the database.** This is not a precaution, it is the first step:

```bash
sudo systemctl stop carbook.service
sudo cp /var/lib/carbook/car_maintenance.db ~/carbook-backup-$(date +%F).db
sudo systemctl start carbook.service
```

If the instance is running, also take an application-level export from **Settings → Backup** (`GET /api/backup`). A file copy and an app export fail in different ways, and having both costs nothing.

**What you need:**

| Item | Notes |
| :--- | :--- |
| A Linux host | Ubuntu 24.04 LTS is what the reference deployment runs. |
| Node.js ≥ 18.18 | Reference host runs v20+. |
| A hostname that resolves to the host | A real domain, or an `sslip.io` name for testing. |
| Ports 80 and 443 open | On *both* the cloud firewall and the OS firewall — see §7. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Only for Google sign-in; the app boots and browses without it, but saving data on the web needs a session. |
| A generated `JWT_SECRET` | `openssl rand -base64 32`. **Required in production.** |

---

## 2. Environment reference

Next.js reads `.env`, then `.env.production` when `NODE_ENV=production`, then real environment variables — which win. The reference deployment splits them: secrets in the systemd unit, everything else in `/var/www/carbook/.env`.

| Variable | Required | Default | Purpose |
| :--- | :--- | :--- | :--- |
| `JWT_SECRET` | **Yes, in production** | dev-only fallback | Signs session and device tokens. `getJwtSecret()` **throws** under `NODE_ENV=production` if unset — and it throws at *request* time, so the app boots and renders fine, then every auth route answers `500`. Outside production it falls back to a fixed `carbook_jwt_dev_only_secret` string, which must never be what a live host relies on. Changing it invalidates all sessions. |
| `CARBOOK_SETTINGS_SECRET` | No | derived from `JWT_SECRET` | scrypt input for the AES-256-GCM box that seals a member's `ai_api_key` row at rest (`src/services/secretBox.ts`). Changing it makes already-sealed keys unreadable, which degrades to "no key configured" for that member — it does not log anyone out. |
| `CARBOOK_DB_PATH` | Recommended | `./car_maintenance.db` | Absolute path to the SQLite file. Set it to somewhere outside the checkout so a redeploy cannot touch live data. |
| `APP_ORIGIN` | Behind a proxy | inferred | Canonical public origin. Without it the post-login redirect is built from `x-forwarded-host`, and trusting a client-supplied host header is how open redirects happen. |
| `GOOGLE_CLIENT_ID` | For sign-in | — | OAuth client id. |
| `GOOGLE_CLIENT_SECRET` | For sign-in | — | OAuth client secret. |
| `GOOGLE_REDIRECT_URI` | For sign-in | inferred | Must match a registered Authorized redirect URI **byte for byte**, scheme and path included. |
| `SERVER_GEMINI_API_KEY` | No | — | Server-managed Google AI Studio key. `GEMINI_API_KEY` and `CARBOOK_GEMINI_API_KEY` are accepted aliases. |
| `SERVER_OPENROUTER_API_KEY` | No | — | Server-managed OpenRouter key. `OPENROUTER_API_KEY` and `CARBOOK_OPENROUTER_POOL_KEY` are accepted aliases. |
| `SERVER_NVIDIA_API_KEY` | No | — | NVIDIA NIM key (`nvapi-…`), an OpenAI-compatible endpoint. `NVIDIA_API_KEY` / `CARBOOK_NVIDIA_API_KEY` are aliases. |
| `SERVER_ZAI_API_KEY` | No | — | Z.AI (GLM) key. `ZAI_API_KEY` / `CARBOOK_ZAI_API_KEY` are aliases. |
| `SERVER_<PROVIDER>_MODELS` | No | measured defaults | Comma-separated model list per provider (`SERVER_GEMINI_MODELS`, `SERVER_NVIDIA_MODELS`, `SERVER_OPENROUTER_MODELS`, `SERVER_ZAI_MODELS`); first entry is dialled first. Use it when a provider rotates an id out. |
| `AI_POOL_MAX_TARGETS` | No | `6` | Cap on the failover pool below. Every target costs its own silence deadline, so more targets means a longer worst case. |
| `AI_GEMINI_MODEL` | No | `gemini-flash-lite-latest` | The Gemini id used outside the pool, when the alias rotates again. |
| `AI_TIMEOUT_MS` | No | `30000` | Per-request deadline for outgoing AI calls. |
| `AI_DOCTOR_TIMEOUT_MS` | No | `15000` | Deadline for one credential's attempt at the one-shot (JSON) doctor answer. |
| `AI_DOCTOR_FIRST_TEXT_MS` | No | `12000` | Streaming only: how long a model may stay silent before it is abandoned for the next one. Silence, not total time, is what made the doctor feel broken. |
| `AI_DOCTOR_STREAM_TOTAL_MS` | No | `45000` | Streaming only: hard ceiling on one streamed doctor answer. |
| `AI_DOCTOR_ATTEMPTS` | No | `3` | How many **credentials** one doctor question may dial. 3 is the smallest number that reaches a second vendor and still keeps a spare. |
| `AI_DOCTOR_BUDGET_MS` | No | `40000` | Wall-clock ceiling for the whole doctor turn, across every attempt. Each attempt is shortened by what the budget has left instead of adding its own full wait. |
| `AI_BATCH_PROVIDER_ATTEMPTS` | No | `2` | How many credentials a manual/schedule lookup may visit. Slower and not read live, so it visits fewer than the doctor. |
| `AI_BATCH_BUDGET_MS` | No | `25000` | The same ceiling for the batch lookups, checked between credentials. |
| `AI_DOCTOR_MAX_TOKENS` | No | `700` | Output cap for the doctor (both forms). Generation time is linear in output length, so the cap is the single biggest latency lever. |
| `CARBOOK_SERVER_URL` | **Android builds only** | the sslip.io default in `capacitor.config.ts` | Read at **build/`cap sync` time** by `capacitor.config.ts` to set the Capacitor WebView's `server.url` — it is baked into the APK, not looked up at runtime. Keep it in sync with the `server_url` string resource in `android/app/src/main/res/values/config.xml` that `MainActivity` uses for the auth deep link. |
| `CARBOOK_FUEL_PRICES_FILE` | No | bundled presets | Absolute path to an operator-owned JSON file that overrides the bundled fuel prices. See "Updating fuel prices without a release" below. |

With no AI key the app does not degrade to nothing: it falls back to the preseeded automotive database, the official specs cache (AI-derived rows are scoped to their owner), and clearly-labelled heuristics.

### The AI credential pool and failover

No single free credential can carry the doctor. Measured on the reference server on 2026-12-09: OpenRouter's free tier answers 429 for the `google/gemma-4-*` slugs from that datacenter, `meta-llama/llama-3.3-70b-instruct:free` is 404, Gemini retired the id this code used to hardcode (`gemini-1.5-flash` → 404), and NVIDIA's `nemotron-3.5-lightning-30b-a3b` spends the entire token budget on `reasoning_content` and returns an empty answer. So the doctor dials a flat, ordered list of `(credential, model)` pairs and moves to the next one whenever the current one is silent, rejected, or says nothing (`resolveAiTargets()` in `src/services/ai.ts`, list built in `src/services/aiPool.ts`).

Order is by measured answer latency, not provider prestige: **gemini → nvidia → openrouter → zai**. Only providers whose key is present in the environment contribute targets. Two rules keep the pool honest:

- **A member's own key stays theirs.** A per-user `app_settings.ai_api_key` row is read for that user alone and is *not* joined by server credentials — otherwise the owner's quota would be spent answering on another user's behalf. A member with no row of their own is served by the environment pool (never by another account's key), and the legacy global row is consulted only as the last resort on a deployment that has no environment keys at all. The one exception inside tier 1: if a member's row holds a key the server already manages — which is how an owner's own pasted key usually looks — the pool is used instead, because that row is server config wearing a user row.
- **Keys are sealed at rest.** `ai_api_key` is the only setting that is a credential, so it is the only one encrypted: AES-256-GCM under `CARBOOK_SETTINGS_SECRET` (falling back to a scrypt of `JWT_SECRET`), written with `is_encrypted = 1` truthfully. Rows written before this are still readable and are re-sealed on the next resolve, so no migration has to touch live credentials. If `JWT_SECRET` itself is the source and it rotates, sealed rows read as "no key configured" — set `CARBOOK_SETTINGS_SECRET` explicitly to rotate sessions without losing keys.
- **The attempts a question dials span credentials.** `pickFailoverTargets()` (`src/services/aiPool.ts`) takes the first target of each *credential* in pool order instead of the first `n` targets. The pool is sorted by latency and one provider contributes several models, so a plain `slice(0, n)` spent every attempt on the fastest vendor: during the Google 503 measured on 2026-12-09, the doctor abandoned Gemini twice and answered from the rule engine while a healthy NVIDIA credential was never dialled. A credential is `provider + host + key slot`, so two models behind one Gemini key count once. The batch paths (manual, schedule) pass `allowSameCredentialPadding: false` — those two already rotate their own model list across their internal retries, so padding would dial one quota six times and bill a bring-your-own-key member double.
- **Nothing secret is logged.** Only `label` (`provider:model`, or `openrouter[2]:model` when one provider env carries several keys) reaches logs or the client's progress events; keys come from the environment and never appear in a bundle, a log line, or a prompt.

### The doctor's latency budget

Free models are slow, and an unbounded wait makes the doctor feel broken even when it eventually answers. Three nested deadlines bound one streamed answer, all readable in `src/services/ai.ts` and all overridable from the environment file:

| Variable | Default | Bounds |
| --- | --- | --- |
| `AI_DOCTOR_FIRST_TEXT_MS` | 12000 | silence before the first fragment — a stuck provider is abandoned, not awaited |
| `AI_DOCTOR_STREAM_TOTAL_MS` | 45000 | one attempt, however much it writes |
| `AI_DOCTOR_BUDGET_MS` | 40000 | the **whole turn** across every credential |
| `AI_DOCTOR_ATTEMPTS` | 3 | how many credentials one question may dial |
| `AI_POOL_MAX_TARGETS` | 6 | pool size, so the worst case stays finite |
| `AI_BATCH_PROVIDER_ATTEMPTS` / `AI_BATCH_BUDGET_MS` | 2 / 25000 | the manual and schedule lookups, which are not read live |

The turn budget is what makes rotation affordable: each attempt is capped by `min(per-attempt ceiling, what is left of the turn)`, so three slow credentials cost the user 40 s total rather than 40 s each, and once the budget is spent the rule engine answers immediately instead of dialling again. Both budgets are checked *between* credentials — they cap how many vendors a lookup visits, they cannot interrupt a provider hanging inside its own retry loop, which stays bounded by `AI_TIMEOUT_MS`.

Two non-obvious request-shape facts are encoded in `src/services/ai.ts` and pinned by `tests/aiPool.test.ts`: the OpenRouter host needs `reasoning: { effort: 'none' }` or the free nemotron models stream reasoning instead of an answer, and that key **must not** be sent to NVIDIA (it rejects the request body). `GET /api/settings` reports `hasServerKey` / `isAiReady` from the pool, so a deployment that is configured purely by `SERVER_*_MODELS` + env keys still shows as ready.

`.env.example` in the repository root is the canonical annotated copy of the runtime variables in this table; `CARBOOK_SERVER_URL` is build-time only (§ Android) and deliberately absent from it.

### Updating fuel prices without a release

The country presets in `src/services/geoPricing.ts` are compiled into the app, and the Android shell is offline-first (no `server.url`), so a price change in the real world used to require a new APK. `CARBOOK_FUEL_PRICES_FILE` removes that: the server merges an operator-owned JSON file over the bundled presets, and every client that asks for prices gets the current numbers.

```json
{
  "EG": {
    "updatedAt": "2026-12-01",
    "source": "Egyptian Ministry of Petroleum",
    "fuelTypes": [
      { "id": "gasoline_92", "name": "بنزين 92", "price": 25.75 },
      { "id": "gasoline_95", "name": "بنزين 95", "price": 27.50 }
    ]
  }
}
```

- **Merged by fuel-type id, never replaced.** Types the file does not mention keep their bundled price, so a fuel log that used `diesel` still resolves a price. A new id is added.
- **A broken file cannot cost you prices.** Missing, unreadable, malformed JSON or a schema violation (non-positive price, no `updatedAt`, empty list) is logged once per change and the bundled presets are served.
- **No restart.** The file is re-read when its mtime moves; editing it is enough. There is no authenticated endpoint that writes it — prices are operator config, not user data.
- **The phone asks the server first.** Settings → fuel prices calls `GET /api/settings/fuel-prices`, and the offline shell forwards that route to the server before falling back to its own bundle. The UI states which one it got, and shows `updatedAt`/`source` when present.
- **One-time caveat.** An installed APK built before this behaviour answers the route locally and will keep showing its bundled prices until it is updated; the override reaches every build that contains the server-first bridge.

---

## 3. Install

The tool of record is **pnpm** (CI installs with `pnpm install --frozen-lockfile`; the npm lockfile was removed deliberately).

```bash
sudo mkdir -p /var/www/carbook /var/lib/carbook
sudo chown -R $USER:$USER /var/www/carbook /var/lib/carbook

git clone https://github.com/mkamel30/CarBook.git /var/www/carbook-src
cd /var/www/carbook-src
pnpm install
pnpm build
```

Build on the host, or build elsewhere and ship `.next`, `public`, `package.json`, `next.config.js` and `node_modules`. `next start` does not need `src/` at runtime — which is what makes the partial-artifact deploy in §5 work.

Move any existing database into place rather than letting the app create a fresh one:

```bash
sudo mv /var/www/carbook/car_maintenance.db /var/lib/carbook/car_maintenance.db
```

---

## 4. systemd unit

`/etc/systemd/system/carbook.service`:

```ini
[Unit]
Description=CarBook vehicle logbook
After=network.target

[Service]
Type=simple
User=ubuntu
WorkingDirectory=/var/www/carbook
ExecStart=/usr/bin/node /var/www/carbook/node_modules/next/dist/bin/next start -p 3070
Restart=always
RestartSec=5

Environment=NODE_ENV=production
Environment=PORT=3070
Environment=CARBOOK_DB_PATH=/var/lib/carbook/car_maintenance.db
Environment=APP_ORIGIN=https://carbook.example.com
Environment=GOOGLE_REDIRECT_URI=https://carbook.example.com/api/auth/callback/google
EnvironmentFile=-/var/www/carbook/.env

[Install]
WantedBy=multi-user.target
```

The `-` in `EnvironmentFile=-` means "do not fail if this file is absent".

### Feeding the AI credential pool

The pool is read from the process environment, so the file the unit already points at is the whole wiring — no drop-in, no unit edit:

```bash
sudo install -m 600 -o root -g root /dev/null /var/www/carbook/.env
sudo tee -a /var/www/carbook/.env > /dev/null <<'EOF'
CARBOOK_GEMINI_API_KEY=<AIza…>
CARBOOK_NVIDIA_API_KEY=<nvapi-…>
CARBOOK_OPENROUTER_POOL_KEY=<sk-or-v1-…>
CARBOOK_SETTINGS_SECRET=<openssl rand -base64 32>
EOF
sudo systemctl restart carbook.service
```

One variable may carry a comma-separated list of credentials for the same provider (`CARBOOK_OPENROUTER_POOL_KEY=k1,k2`), because free tiers rate-limit *per credential* — two OpenRouter keys give the doctor somewhere to go when one is throttled, which one key and five models do not. **Deploy the code that splits lists before putting a list in the environment file:** a pre-1.4.3 build treats `"k1,k2"` as one malformed key and loses that provider entirely.

`CARBOOK_SETTINGS_SECRET` is optional but should be set on the reference deployment. Without it, key sealing is derived from `JWT_SECRET`, so the day sessions rotate, every stored member key silently reads as "no key configured".

Verify with **names only** — `systemctl show -p Environment` and `cat`-ing the file both print secret values into shell history and into any log or transcript they reach:

```bash
PID=$(sudo systemctl show carbook.service -p MainPID --value)   # Next rewrites argv, so pgrep cannot find it
# /proc/PID/environ is mode 0400 root-owned: the redirect must run under sudo, not before it.
sudo sh -c "tr '\0' '\n' < /proc/$PID/environ" | cut -d= -f1 | grep -E 'CARBOOK_|SERVER_|AI_' | sort
```

`GET /api/settings` then reports `hasServerKey` / `isAiReady` as booleans, which is the client-visible proof that a pool exists without exposing it.

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now carbook.service
sudo systemctl status carbook.service --no-pager
```

The app listens on `127.0.0.1:3070` and is never exposed directly — nginx fronts it.

### Rotating a secret that reached a log

If a value ever appears where it should not — shell history, a CI annotation, a chat transcript — it is burned; rotate it, do not "be more careful" with it. `systemctl show -p Environment` is the usual way this happens: it prints every `Environment=`/`EnvironmentFile=` value in full, so read the process environment by **name** instead (`/proc/$PID/environ`, above).

Order matters, because the three rotations cost different things:

1. **`CARBOOK_SETTINGS_SECRET` first.** Do it while the number of sealed member rows is small (`SELECT COUNT(*) FROM app_settings WHERE key='ai_api_key' AND user_id <> ''`), because changing the derivation makes already-sealed keys read as "no key configured". It costs those members a trip back to Settings, and nothing else.
2. **`GOOGLE_CLIENT_SECRET` next.** Rotate in Google Cloud Console, update the Authorized redirect URI if the client is recreated, put the new value in the env file, restart. No user is logged out; sign-in is briefly broken between the two edits, so do them together.
3. **`JWT_SECRET` last.** This invalidates every session — web and every installed APK — and the only recovery is signing in again, so it is the one rotation that needs a heads-up to users. Never rotate it before step 1, or the sealed key rows go with it.

Back up the env file before editing (`cp -a` as root, `chmod 600` the copy) and remember the backup holds live credentials too: keep it root-only and delete it once the new value is verified.

---

## 5. nginx

`/etc/nginx/sites-available/carbook`:

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name carbook.example.com;

    client_max_body_size 50M;

    # Hashed, immutable build assets — cache for a year.
    location /_next/static/ {
        proxy_pass http://127.0.0.1:3070;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        add_header Cache-Control "public, max-age=31536000, immutable";
    }

    # Everything else — never cache, or a deploy will not reach the browser.
    location / {
        proxy_pass http://127.0.0.1:3070;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-Host $host;
        proxy_read_timeout 300s;
        add_header Cache-Control "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0" always;
    }
}
```

```bash
sudo ln -sf /etc/nginx/sites-available/carbook /etc/nginx/sites-enabled/carbook
sudo nginx -t && sudo systemctl reload nginx
```

Two headers matter more than they look:

- **`X-Forwarded-Proto`** — without it the app cannot tell it is behind TLS, and the production session cookie is `secure`, so it is never sent and every request looks anonymous.
- **`X-Forwarded-Host`** — without it the inferred redirect URI points at `127.0.0.1:3070`. Setting `APP_ORIGIN` and `GOOGLE_REDIRECT_URI` explicitly removes the inference entirely, which is the better fix.

No extra nginx work is needed for the streamed AI-doctor answer (`POST /api/ai/doctor` with `Accept: text/event-stream`): the route itself sends `X-Accel-Buffering: no`, which is what stops this `location /` from buffering the stream, and `proxy_read_timeout 300s` already exceeds the 45 s `AI_DOCTOR_STREAM_TOTAL_MS` ceiling. Do not add `proxy_buffering off` globally — it would also buffer-bypass every ordinary response.

---

## 6. HTTPS

The production session cookie is `secure`. Without TLS, sign-in cannot work at all — this is not a nice-to-have.

```bash
sudo apt-get install -y certbot python3-certbot-nginx
sudo certbot --nginx -d carbook.example.com --non-interactive --agree-tos \
  -m you@example.com --redirect
```

`--redirect` rewrites the vhost to add a 443 server block and a permanent 80 → 443 redirect. Certbot renews via its own systemd timer; confirm with `sudo certbot renew --dry-run`.

An `sslip.io` name (`carbook.203.0.113.7.sslip.io`) is a real DNS name pointing at your IP, and Let's Encrypt issues for it — useful before you have a domain. It is not a substitute for one in the long run: the name embeds the IP, so changing the host changes the URL, the certificate, and every registered redirect URI.

---

## 7. Two firewalls, not one

This is the single most common reason a fresh OCI instance appears dead.

Oracle computes have **two** independent packet filters, and both must allow the port:

1. **OCI Security List / NSG** — in the console, under *Networking → Virtual Cloud Networks → Security Lists*. Add an ingress rule for TCP 80 and TCP 443 from `0.0.0.0/0`.
2. **OS firewall inside the image** — Oracle's Ubuntu images ship with `iptables` rules that drop everything except SSH. Adding the OCI rule alone changes nothing.

```bash
sudo iptables -L INPUT -n --line-numbers | head -20

sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80  -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT

sudo netfilter-persistent save
```

The rule position matters — it has to land before the blanket `REJECT`. Check the line numbers first and adjust.

Do **not** open 3070. The app should be reachable only through nginx.

---

## 8. Google OAuth setup

In the Google Cloud Console, on the OAuth 2.0 client:

- **Authorized JavaScript origins:** `https://carbook.example.com`
- **Authorized redirect URI:** `https://carbook.example.com/api/auth/callback/google`

Then set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_REDIRECT_URI` on the host and restart the service.

**A trap worth naming.** The redirect URI Google compares against is the one the app *sends*, not the one you think it sends. If `GOOGLE_REDIRECT_URI` is unset the app infers it from request headers, and a mismatch produces `redirect_uri_mismatch` with no obvious cause. Set it explicitly.

With placeholder credentials left in place Google answers `401 invalid_client`. Browsing the app works without an account; on the web, saving data requires signing in (the phone app registers a guest device identity instead). Note that sign-in and the AI features require network by design — they are the two things the offline story does not remove.

---

## 9. Verifying a deployment

Run these in order; each one isolates a different layer.

```bash
# 1. Process is up
sudo systemctl is-active carbook.service

# 2. App answers locally (bypasses nginx and both firewalls)
curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3070/

# 3. nginx proxies correctly
curl -sS -o /dev/null -w '%{http_code}\n' https://carbook.example.com/

# 4. TLS certificate is valid and not expiring
echo | openssl s_client -servername carbook.example.com -connect carbook.example.com:443 2>/dev/null \
  | openssl x509 -noout -dates

# 5. Auth layer actually works — this is the one that catches a missing JWT_SECRET
curl -sS https://carbook.example.com/api/auth/me
#    expect: {"authenticated":false,"user":null}
#    a 500 here means JWT_SECRET is not reaching the process

# 6. The database is the one you meant
sqlite3 "$CARBOOK_DB_PATH" 'SELECT COUNT(*) FROM vehicles;'

# 7. The build you deployed is the build that is running
#    An unauthenticated probe of /api/ai/doctor answers 401 JSON in BOTH the old and the
#    new build, so it cannot tell you which code is live. The compiled route can:
grep -rl 'text/event-stream' /var/www/carbook/.next/server/app/api/ai/doctor/ 2>/dev/null | wc -l
#    0 (or no match) = the deployed build still has no streaming form.
PID=$(sudo systemctl show carbook.service -p MainPID --value)
#    /proc/PID/environ is mode 0400 root-owned, so the redirect has to run under sudo.
sudo sh -c "tr '\0' '\n' < /proc/$PID/environ" | cut -d= -f1 | grep -cE '^(SERVER|CARBOOK)_(GEMINI|NVIDIA|OPENROUTER|ZAI)_|CARBOOK_OPENROUTER_POOL_KEY'
#    0 = the pool has no credentials, so the doctor runs on the legacy DB row alone.

# 8. Which build is actually deployed (the release channel the APK reads)
curl -sS https://carbook.example.com/api/app-version | head -c 300
#    right after a release this can still report the PREVIOUS version for up to 5 minutes:
#    the route caches GitHub's latest release in-process. A stale value is not a failed deploy.
```

Step 5 is the one people skip and regret. A missing `JWT_SECRET` does not stop the service, does not show in the logs at boot, and does not break any page — it breaks sign-in, silently, once someone tries it.

Then, in a browser: sign in, add a vehicle, log a fill, confirm the schedule badges evaluate, download a backup, and restore it into a merge to confirm the round trip.

---

## 10. Backups

Three layers, because they protect against different things.

**Application export** — Settings → Backup, or `GET /api/backup`. Produces a versioned JSON document of the account's vehicles, schedules, maintenance logs and fuel logs. Restores default to `merge`, which re-adds missing records and never overwrites existing ones, so restoring over live data is safe by default. It does **not** include `app_settings` — fuel prices, theme, language and any user AI key are not in the file. Treat it as a data-portability format, not as a backup of the instance.

**File copy** — the database is a single file:

```bash
sudo sqlite3 /var/lib/carbook/car_maintenance.db ".backup '/var/backups/carbook/carbook-$(date +%F).db'"
```

Use the `.backup` command, not `cp`, on a live database — `cp` of a file being written can produce a torn copy.

**Off-host** — a backup on the same machine is not a backup. `scp` it somewhere else, or point a restic/borg repository at it.

A `cron` entry for the file copy, plus a weekly off-host push, is enough for a single-owner instance. Continuous replication (Litestream against object storage) is the upgrade path if the history becomes something you cannot afford to lose a day of.

---

## 11. Redeploying

A push to `main` runs `.github/workflows/deploy.yml`: frozen-lockfile install of both workspaces, typecheck, lint, `pnpm test` (server *and* colocated `src/` suites) + `pnpm --prefix mobile test`, production build, then scp-and-restart of `/var/www/carbook` with a post-restart check of `127.0.0.1:3070` and the public HTTPS origin. The manual path below is the equivalent, for hosts not wired to the pipeline:

```bash
cd /var/www/carbook-src
git pull
pnpm install
pnpm build
```

Then ship `.next`, `public`, `package.json` and `next.config.js` to `/var/www/carbook`, remove the old build first, and restart:

```bash
rm -rf /var/www/carbook/.next
# copy the new artifacts
sudo systemctl restart carbook.service
```

`rm -rf .next` before extracting is not optional tidiness — a stale route cache serves old handlers under new URLs, and the symptom is a fix that "did not take".

Migrations run automatically at startup and are additive, so an existing database needs no manual step. Because of that, the artifact bundle must never contain a `car_maintenance.db`: shipping one overwrites live history. `CARBOOK_DB_PATH` pointing outside the checkout makes the mistake impossible rather than merely unlikely.

**Deploy order: server before APK.** The mobile OAuth handoff now redeems single-use codes at `/api/auth/token-login?code=…`, but the endpoint keeps a dual-read branch accepting the old `?token=<30-day JWT>` form for already-installed APKs (removal no earlier than **2026-12-01**, see `src/app/api/auth/token-login/route.ts`). That window is what lets an old phone log in against a new server — the reverse (new APK against an old server) has **no** fallback: the old server has never heard of `?code=` and the sign-in just fails. So: deploy the server first, ship a rebuilt APK only after it is live, and never roll the server back past the handoff commit while new APKs are in users' hands.

**Renewal is additive, so it survives a rollback in both directions.** `POST /api/auth/renew` (§1, API.md) is only ever called by a rebuilt APK; an older server answers `404`, and the bridge classifies that as *unavailable* rather than *rejected*, so it keeps the stored session and behaves exactly as the previous release did — the login simply cannot be extended. The `revocations` table gains a `deny_from` column through the usual startup `ALTER TABLE … ADD COLUMN`, and rows written before the migration keep `deny_from = 0`, which is already the correct meaning for a logout. Rolling the server back is equally safe: the older code never reads or writes that column.

**App Links make the return-to-app automatic — and add a second order constraint.** The Google callback 302s the browser to `https://<server>/app-login?code=…`, a verified Android App Link (`public/.well-known/assetlinks.json` + the `autoVerify` intent-filter in `AndroidManifest.xml`): Android hands that URL straight to `MainActivity`, so the browser never renders a return page (Chrome blocks custom-scheme launches without a tap, which is why the old `carbook://` auto-redirect stalled in the browser). Android verifies the domain **at install time** against the live host, so: deploy the server first so `assetlinks.json` is reachable, then install or reinstall the APK. An install that predates the deploy fails verification and degrades gracefully — `/app-login` renders in the browser as a tap-to-open page; reinstalling (or Settings → Open by default → Verify links) re-runs verification. When a release keystore starts signing APKs, add its SHA-256 fingerprint to `assetlinks.json` next to the debug one.

---

## 12. Notes from the reference deployment

This guide was written against a live Oracle Cloud instance running Ubuntu 24.04 behind nginx. Host addresses, credentials and account identifiers are deliberately kept out of the repository — the operator's deploy scripts live outside the checkout and are untracked, because they embed host IPs, key paths and email addresses.

Four things that instance taught, generalised:

- **A deploy script that preserves the database is not the same as one that cannot destroy it.** Excluding the DB file from the artifact bundle relies on the exclusion staying correct through every edit. `CARBOOK_DB_PATH` pointing outside the checkout removes the reliance.
- **Fixes in the repository are not fixes on the host.** The gap between "committed and tested" and "running in production" is where most of the confusion lives. Record which commit the host is on, and verify behaviour against the host rather than against the source tree.
- **An unclaimed legacy database looks exactly like an empty one.** Rows written before the account system have `user_id IS NULL` and are invisible to every authenticated caller. The claim step is what assigns them; until it runs, the owner sees nothing and reasonably concludes the data is gone. It is not.
- **Cloud SSH access is a separate problem from deployment.** Confirm the authorized key is on the machine you are working from *before* starting, or the whole session stalls at `Permission denied (publickey)` with nothing to show for it. Where a cloud shell is involved, check its cryptographic policy — FIPS-mode shells reject ed25519 and require `ssh-keygen -t rsa -b 4096`.

---

## 13. Android build and release signing

The APK is a Capacitor shell that now **bundles the offline client** (`webDir: 'mobile/dist'`; the remote `server.url` was removed on 2026-11-01 — the app runs fully offline against WatermelonDB and syncs to the server when connected; the stale `out/` placeholder is deleted). Build: `pnpm --prefix mobile build` then `pnpm android:sync` (`cap sync android`), Gradle via `pnpm android:apk:debug` / `pnpm android:apk:release`. Two places must agree on the server origin: the `server_url` string resource in `android/app/src/main/res/values/config.xml` (used by `MainActivity` for the App Link `/app-login?code=…` handling and the legacy `carbook://login?token=` fallback) and `VITE_CARBOOK_SERVER_URL` in `mobile/.env` (baked into the bundle at build time for pass-through auth/AI calls; see `mobile/.env.example`).

**The keystore is owner-held.** It is not in the repository and never will be — signing keys committed to Git are signing keys burned. The owner generates it once, outside the checkout, and keeps it (and its passwords) in a password manager:

```bash
keytool -genkeypair -v -storetype PKCS12 \
  -keystore carbook-release.keystore -alias carbook \
  -keyalg RSA -keysize 2048 -validity 10000
```

Then copy `android/keystore.properties.example` to `android/keystore.properties` (git-ignored; it contains only `storeFile`, `storePassword`, `keyAlias`, `keyPassword`) and fill in the real values. `android/app/build.gradle` loads it when present and signs `release` with it; **when it is absent, release builds fall back to the debug signing config** — fine for local verification, useless for distribution. Never commit `keystore.properties` or the `.jks`/`.keystore` file itself.

```bash
pnpm android:sync
pnpm android:apk:release        # gradlew assembleRelease — signed if keystore.properties exists
```

**Offline-first is shipped, not aspirational.** The shell bundles the static client (`webDir: 'mobile/dist'`, no `server.url` — see `capacitor.config.ts`), boots from local assets, and reads/writes WatermelonDB through the offline fetch bridge, syncing to the server when a connection exists. Google sign-in and the AI features are the two things that still require network by design.

## 14. Releasing APK updates (self-hosted update channel)

The app checks `GET /api/app-version` and offers to download a newer APK straight to the device (API.md §"App version"). The APK itself is produced by a GitHub Actions workflow — the owner never builds or uploads it by hand.

**Release flow.** Bump the version in the two places that must agree, tag, push:

1. `version` in root `package.json` (single source of truth — `android/app/build.gradle` parses it for `versionName`/`versionCode`).
2. `CURRENT_CLIENT_VERSION` in `src/services/version.ts` (what the installed bundle compares against).
3. Commit, then `git tag v<version>` (tag must equal `v` + the package version) and `git push origin v<version>`.

`.github/workflows/release-apk.yml` runs on `v*` tags (and `workflow_dispatch`), installs both workspaces, runs typecheck + `pnpm test` + `pnpm --prefix mobile test`, builds the mobile bundle, `cap sync android`, then `assembleRelease`. It fails fast if the tag does not match `package.json`'s version. The APK is uploaded as a release asset named `CarBook-v<VERSION>.apk` (with a `sha256` checksum). `/api/app-version` reads the latest release, so the next time a device checks, it sees the new version and the download URL — no manual step.

**On-device install path (Android).** Tapping *Download* no longer throws the user at the browser. The app-local Capacitor plugin `android/app/src/main/java/com/mkamel/carbook/ApkUpdater.java` (registered in `MainActivity.onCreate` before the bridge is built) owns the whole chain:

1. `DownloadManager` fetches the APK into `getExternalFilesDir(null)/updates/` and posts its own progress + completion notification, so a killed app still leaves a tappable download.
2. The plugin polls the download (500 ms, 15-minute deadline), streams the finished file through SHA-256 off the main thread and compares it with the `sha256` from `/api/app-version`. A mismatch deletes the file and stops — there is deliberately no browser fallback there, because the browser would re-download the bytes just refused.
3. On a match it hands the file to the package installer as a `content://` URI through `FileProvider` (`res/xml/file_paths.xml` → `<external-files-path name="apk_updates" path="updates/"/>`; a `file://` URI throws `FileUriExposedException`). `REQUEST_INSTALL_PACKAGES` is declared in the manifest; the user always confirms in the system dialog — silent install is a system-app privilege.

The JS side (`src/services/apkUpdater.ts` + `src/hooks/useApkInstaller.ts`) keeps every decision — outcome classification, progress labels, the handoff rule — outside the native layer so it runs under vitest; the plugin object is injected. When the device has not been granted "install unknown apps", the banner and Settings show an *Allow installs* button that opens `ACTION_MANAGE_UNKNOWN_APP_SOURCES` for the app. Any other transport failure, and every non-Android platform, still falls back to `Browser.open(apkUrl)`.

**GitHub Secrets (set once, in the repo web UI → Settings → Secrets and variables → Actions):**

| Secret | Value |
| :--- | :--- |
| `ANDROID_KEYSTORE_B64` | `base64 -w0 android/carbook-release.keystore` |
| `KEYSTORE_PASSWORD` | the keystore password (storePassword = keyPassword) |

The workflow decodes the base64 into the keystore and writes `keystore.properties` on the runner; neither secret is ever committed. **Keystore safety is all-or-nothing:** the keystore is the identity of the app. If it (or its password) is lost, future releases cannot be installed over existing ones — Android only upgrades an app when the new APK is signed by the *same* key. Keep the local copy and `CarBook-release-secrets.txt` somewhere backed up, and never paste the password into a chat log that gets committed.

**One-time debug→release migration.** Everything installed so far was signed with the *debug* key; the first release APK is signed with the *release* key. Android treats the two signatures as different apps, so the release APK will **not** install over the debug one — the debug build must be uninstalled first, which discards its local (WatermelonDB) data. This happens exactly once, at the first release install; every later release upgrades in place. Do it on a device whose data has already been synced to the server (or exported via Settings → Backup), and restore/merge afterwards.

---

## 15. Roadmap

Ordered by what unblocks what. Items marked ✅ were verified against the code, not against intentions.

1. **Scheduled backups.** A `cron` entry plus an off-host destination.
2. **Cut the first release APK** (§14) with the owner's keystore and verify it on a device end to end — the sync protocol, per-row refusals and the fetch bridge are all tested in-process, and the offline bundle is built; the on-device verification (install over debug, data survives the merge) is what is missing.
3. **Verify the one-time-code handoff against the live host** end to end on a real phone (the flow is unit- and route-tested in-process; the dual-read `?token=` window stays until 2026-12-01 at the earliest to cover installed older APKs meanwhile).
4. ~~Remove the unused `better-sqlite3` dependency~~ **done 2026-11-01** (with `drizzle-kit`; full gates re-run).

Closed since the previous revision of this guide:

- ✅ **HTTPS on the reference host** — Let's Encrypt against the `sslip.io` name; the `secure` session cookie and the OAuth handoff depend on it. Any new self-host must still do this first.
- ✅ **Database moved out of the checkout** — `/var/lib/carbook` via `CARBOOK_DB_PATH` in the systemd unit (§4).
- ✅ **Legacy rows claimed** — `findOrCreateUser` reassigns `user_id IS NULL` / `'default'` vehicles to the designated owner account on login (`src/persistence/repository.ts`); verify the signing-in email matches before assuming it ran.
- ✅ **OAuth → device handoff** — single-use 10-minute codes, deep link `carbook://login?code=`, redemption at `/api/auth/token-login` (§11, API.md §1).
- ✅ **Vehicle edit and delete** — `PUT`/`DELETE /api/vehicles` (tombstones with cascade) and a web-UI affordance.
- ✅ **`LICENSE` file** — MIT, `Copyright (c) 2026 Mostafa Kamel`.
- ✅ **`@sync` alias in `mobile/`** — now resolves to the real shared `src/sync/` directory.
