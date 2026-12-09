import { z } from 'zod';
import type { AiTarget } from './aiPool';
import { OPENAI_COMPATIBLE_ENDPOINTS, credentialOf } from './aiPool';
import { AiAnswerLang, DEFAULT_AI_LANG, DOCTOR_FRAMING } from './aiLang';

export const aiProposalItemSchema = z.object({
  itemCode: z.string(),
  titleAr: z.string(),
  titleEn: z.string(),
  intervalKm: z.number().positive(),
  intervalMonths: z.number().positive().optional().nullable(),
});

export const aiLookupResponseSchema = z.object({
  recommendedOil: z.string(),
  maintenanceItems: z.array(aiProposalItemSchema),
  confidenceNotes: z.string().optional(),
});

export type AILookupResponse = z.infer<typeof aiLookupResponseSchema>;

/**
 * A receipt or dashboard photo, reduced to the fields the fuel-log form needs.
 * Every value is optional except `confidence`: a photo may be a receipt (no
 * odometer), a dashboard odometer shot (no liters), or a hand-written note. The
 * route feeds this straight back to the client, which never persists a value
 * the user has not reviewed (Core Rule #3).
 */
export const receiptExtractionSchema = z.object({
  /** Fill date, ISO `YYYY-MM-DD`, or null when the image does not show one. */
  date: z.string().nullable().optional(),
  liters: z.number().nonnegative().nullable().optional(),
  pricePerLiter: z.number().nonnegative().nullable().optional(),
  total: z.number().nonnegative().nullable().optional(),
  odometer: z.number().nonnegative().nullable().optional(),
  /** Model-reported certainty, 0..1. */
  confidence: z.number().min(0).max(1),
});

export type ReceiptExtraction = z.infer<typeof receiptExtractionSchema>;

export interface AILookupConfig {
  apiKey?: string;
  provider: 'gemini' | 'openrouter';
  customEndpoint?: string;
  model?: string;
  /**
   * Ordered alternates the caller may fall over to when this credential's own
   * answer fails. Only ever populated for server-managed configs: a user who
   * pasted their own key gets their key and nobody else's quota (Core Rule #5).
   */
  pool?: AiTarget[];
  /** Set only when `pool` holds server-owned credentials this caller may spend. */
  allowPoolFallback?: boolean;
}

/**
 * Arabic-first, English-overlaid OEM spec record.
 *
 * The plain fields are the values of record and follow the app's existing
 * `*Ar`/`*En` pair convention (see schedule `titleAr`/`titleEn`): Arabic-first,
 * because CarBook is an Arabic product. Each one carries an optional `*En` twin
 * with the same facts written for an English/Polish workshop, which is what the
 * Manual and Report tabs show when the UI language is not Arabic.
 *
 * They are optional because spec rows cached before this existed — and the
 * preseeded/heuristic engines for a car nobody has translated — carry Arabic
 * only; readers fall back to the main value rather than showing a blank.
 */
export const vehicleManualSpecsSchema = z.object({
  engineOilViscosity: z.string(),
  engineOilCapacityLiters: z.string(),
  transmissionFluidType: z.string(),
  coolantType: z.string(),
  brakeFluidType: z.string(),
  tirePressurePsiFront: z.string(),
  tirePressurePsiRear: z.string(),
  fuelTankCapacityLiters: z.string(),
  recommendedFuelOctane: z.string(),
  sparkPlugType: z.string(),
  batterySpec: z.string(),
  generalNotesAr: z.string(),
  generalNotesEn: z.string().optional(),
  engineOilViscosityEn: z.string().optional(),
  engineOilCapacityLitersEn: z.string().optional(),
  transmissionFluidTypeEn: z.string().optional(),
  coolantTypeEn: z.string().optional(),
  brakeFluidTypeEn: z.string().optional(),
  fuelTankCapacityLitersEn: z.string().optional(),
  recommendedFuelOctaneEn: z.string().optional(),
  sparkPlugTypeEn: z.string().optional(),
  batterySpecEn: z.string().optional(),
});

export type VehicleManualSpecs = z.infer<typeof vehicleManualSpecsSchema>;

/**
 * Free-tier OpenRouter models, chosen per job rather than per accident.
 *
 * The doctor is interactive, so it gets the highest-throughput free models:
 * Nemotron 3.5 Lightning is 3B-active-of-30B and Gemma 4 26B is 3.8B-active
 * MoE, both several times quicker to first token than a 550B dense/55B-active
 * model. Manual and schedule lookups run once per vehicle and are cached, so
 * they keep the heavyweight list. Receipt extraction must see the image, so it
 * is restricted to the vision-capable entries — the text-only Nemotron models
 * silently drop an `image_url` part.
 *
 * Verified against https://openrouter.ai/api/v1/models on 2026-12-09: every id
 * below exists and prices prompt/completion at 0.
 */
/**
 * OpenRouter's own fast list. Re-checked on the production server on 2026-12-09:
 * both `google/gemma-4-*` slugs answer 429 "Provider returned error" from that
 * datacenter (3 of 3 tries) and `meta-llama/llama-3.3-70b-instruct:free` is 404
 * "unavailable for free", so cross-provider failover — not a longer list here —
 * is what carries the doctor when lightning is throttled.
 */
export const DOCTOR_MODELS = [
  'nvidia/nemotron-3.5-lightning:free',
  'nvidia/nemotron-3-ultra-550b-a55b:free',
];

export const VISION_MODELS = ['google/gemma-4-31b-it:free', 'google/gemma-4-26b-a4b-it:free'];

export const OPENROUTER_MODELS = [
  'nvidia/nemotron-3-ultra-550b-a55b:free',
  'nvidia/nemotron-3.5-lightning:free',
  'google/gemma-4-31b-it:free',
  'google/gemma-4-26b-a4b-it:free',
];

const MAX_AI_ATTEMPTS = 3;
const AI_TIMEOUT_MS = Number(process.env.AI_TIMEOUT_MS) || 30_000;

/**
 * The interactive budget. A doctor answer that arrives late is worse than the
 * rule-based engine that arrives now, so the streaming path gets one short
 * deadline per model instead of the batch path's three long ones.
 */
const DOCTOR_TIMEOUT_MS = Number(process.env.AI_DOCTOR_TIMEOUT_MS) || 15_000;

/**
 * How many credentials one doctor question may dial. Three is the smallest number that
 * reaches a second vendor *and* keeps a spare, which is the point of the pool: two was
 * enough for the old single-provider list, but with the pool ordered by latency both
 * slots landed on one credential, so a Google outage meant "no answer" while NVIDIA and
 * OpenRouter were never dialled. `pickFailoverTargets` spreads them across credentials and
 * `DOCTOR_BUDGET_MS` stops the extra attempt from stacking into a long wait.
 */
export const DOCTOR_ATTEMPTS = Number(process.env.AI_DOCTOR_ATTEMPTS) || 3;

/**
 * One wall-clock ceiling for the whole doctor turn, across every attempt. The per-attempt
 * deadlines bound a single provider; without this, three attempts of a 45 s stream could
 * ask the user to wait two and a quarter minutes for an answer the rule engine has had
 * since second one.
 */
export const DOCTOR_BUDGET_MS = Number(process.env.AI_DOCTOR_BUDGET_MS) || 40_000;

/**
 * Batch-path (manual / schedule lookup) equivalent of the doctor's credential spread.
 * Each of these calls already retries three times inside one provider, so the batch path
 * gets fewer credentials and a tighter clock than the doctor: two vendors, then the
 * heuristic engine the caller falls back to.
 */
export const BATCH_ATTEMPTS = Number(process.env.AI_BATCH_PROVIDER_ATTEMPTS) || 2;
export const BATCH_BUDGET_MS = Number(process.env.AI_BATCH_BUDGET_MS) || 25_000;
/** Keeps free-tier replies to roughly a page: generation time is linear in it. */
export const DOCTOR_MAX_TOKENS = Number(process.env.AI_DOCTOR_MAX_TOKENS) || 700;

/**
 * Streaming budgets. `DOCTOR_STREAM_TOTAL_MS` is the hard ceiling on one streamed
 * answer; `DOCTOR_FIRST_TEXT_MS` is how long a model may stay silent before the
 * orchestrator abandons it for the next one. Silence is the failure mode that
 * made the old one-shot call feel broken, so the deadline is on the first
 * characters, not on the whole reply.
 */
export const DOCTOR_STREAM_TOTAL_MS = Number(process.env.AI_DOCTOR_STREAM_TOTAL_MS) || 45_000;
export const DOCTOR_FIRST_TEXT_MS = Number(process.env.AI_DOCTOR_FIRST_TEXT_MS) || 12_000;

/**
 * The flat, ordered list of `(credential, model)` pairs the doctor may dial.
 *
 * Server-managed configs lead with the measured-fastest pool and keep their own
 * model list behind it, because one credential cannot be trusted to answer: on the
 * production box OpenRouter's free tier 429s the gemma slugs and Gemini has rotated
 * model ids out. A user's own key is deliberately left alone — falling over to a
 * server credential after exhausting the key *they* supplied would bill the owner
 * for their requests.
 */
export function resolveAiTargets(config: AILookupConfig): AiTarget[] {
  if (!config.apiKey) return config.pool ? config.pool.slice() : [];
  // Model ids are provider-specific: the OpenRouter slugs below are not valid Gemini
  // model names, so a Gemini config rotates over its own pair instead.
  const models = config.model
    ? [config.model]
    : config.provider === 'gemini'
      ? GEMINI_FALLBACK_MODELS
      : DOCTOR_MODELS;
  const own: AiTarget[] = models.map((model) => ({
    label: `${config.provider}:${model}`,
    provider: config.provider,
    apiKey: config.apiKey!,
    model,
    ...(config.customEndpoint ? { customEndpoint: config.customEndpoint } : {}),
  }));
  if (!config.allowPoolFallback) return dedupeTargets(own);
  return dedupeTargets([...(config.pool || []), ...own]);
}

function dedupeTargets(targets: AiTarget[]): AiTarget[] {
  const seen = new Set<string>();
  const out: AiTarget[] = [];
  for (const target of targets) {
    // The pool states the OpenRouter URL explicitly while a config's own list leaves
    // it implicit; both dial the same host, so they must collapse to one attempt.
    // Credential identity is part of the key because two keys from one vendor are two
    // quotas: collapsing `openrouter[1]` and `openrouter[2]` on the same model id would
    // quietly drop the second key, which is the whole reason it is configured.
    const key = `${credentialOf(target)}|${target.model}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(target);
  }
  return out;
}

/** One attempt's config: same shape as the caller's, dialed at a specific pair. */
export function configForTarget(config: AILookupConfig, target: AiTarget): AILookupConfig {
  return {
    ...config,
    provider: target.provider,
    apiKey: target.apiKey,
    model: target.model,
    customEndpoint: target.customEndpoint,
    pool: undefined,
  };
}

/**
 * A failure that will repeat identically on every retry (bad credentials,
 * rejected URL, provider redirect). Throwing this escapes the retry loop so the
 * caller keeps its heuristic fallback instead of burning quota three times.
 * Malformed responses stay retryable because the loop rotates models.
 */
export class NonRetryableAiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NonRetryableAiError';
  }
}

const BLOCKED_HOST_SUFFIXES = ['.local', '.internal', '.home.arpa', '.lan'];

const BLOCKED_IPV4: Array<[string, number]> = [
  ['0.0.0.0', 8],        // "this" network, includes 0.0.0.0
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],    // CGNAT, includes Alibaba metadata 100.100.100.200
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],   // link-local, includes cloud metadata
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],      // multicast
  ['240.0.0.0', 4],      // reserved, includes 255.255.255.255
];

const BLOCKED_IPV4_VALUES = BLOCKED_IPV4.map(([base, bits]) => [ipToInt(base)!, bits] as const);

function ipToInt(dotted: string): number | null {
  const parts = dotted.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const n = Number(p);
    if (n > 255) return null;
    value = value * 256 + n;
  }
  return value;
}

/**
 * Parse every inet_aton spelling of an IPv4 literal: dotted-quad plus the
 * decimal, octal (leading 0), hex (0x) and abbreviated 1-3 component forms,
 * where the last component absorbs the remaining bytes.
 */
function parseIpv4Literal(host: string): number | null {
  if (!/^[0-9a-fx.]+$/i.test(host) || !/[0-9]/.test(host)) return null;
  const parts = host.split('.');
  if (parts.length < 1 || parts.length > 4 || parts.some((p) => p === '')) return null;

  const octets: number[] = [];
  for (const p of parts) {
    let n: number;
    if (/^0x[0-9a-f]+$/i.test(p)) n = parseInt(p.slice(2), 16);
    else if (/^0[0-7]+$/.test(p)) n = parseInt(p, 8);
    else if (/^\d+$/.test(p)) n = parseInt(p, 10);
    else return null; // alphabetic hostname, not an address literal
    if (!Number.isFinite(n) || n < 0) return null;
    octets.push(n);
  }

  const last = octets[octets.length - 1];
  if (octets.slice(0, -1).some((o) => o > 255)) return null;
  if (last > Math.pow(2, 8 * (4 - (octets.length - 1))) - 1) return null;

  let value = last;
  for (let i = 0; i < octets.length - 1; i++) {
    value += octets[i] * Math.pow(2, 8 * (3 - i));
  }
  return value;
}

function isBlockedIpv6(raw: string): boolean {
  const h = raw.toLowerCase();
  const embedded = h.match(/(?:^|:)(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (embedded) return isBlockedAddress(embedded[1]);
  if (h === '::' || h === '::1') return true;
  if (/^(fe8|fc|fd|ff|::f)/.test(h)) return true; // link-local, ULA, multicast, v4-mapped-ish
  return false;
}

function isBlockedAddress(host: string): boolean {
  const h = host.toLowerCase().replace(/\.+$/, '');
  if (h === '' || h === 'localhost' || h.endsWith('.localhost')) return true;
  if (BLOCKED_HOST_SUFFIXES.some((s) => h.endsWith(s))) return true;
  if (h === '[::]' || h === '::') return true;

  if (h.startsWith('[')) {
    const inner = h.slice(1, -1);
    if (!/^[0-9a-f:.]+$/i.test(inner)) return false;
    if (!inner.includes('.')) return isBlockedIpv6(inner);
    const int = ipToInt(inner);
    if (int !== null) return BLOCKED_IPV4_VALUES.some(([base, bits]) => matchesCidr(int, base, bits));
    return isBlockedIpv6(inner);
  }

  if (h.includes(':')) return isBlockedIpv6(h);

  const int = parseIpv4Literal(h);
  if (int !== null) {
    return BLOCKED_IPV4_VALUES.some(([base, bits]) => matchesCidr(int, base, bits));
  }
  return false;
}

function matchesCidr(value: number, base: number, bits: number): boolean {
  const shift = 32 - bits;
  return Math.floor(value / Math.pow(2, shift)) === Math.floor(base / Math.pow(2, shift));
}

/**
 * Reject anything that is not a public HTTPS origin before the provider key and
 * the user's maintenance history leave the process. Note this validates the URL
 * text only: a hostname that resolves to a private address (DNS rebinding) needs
 * resolve-then-dial, which this layer does not do.
 */
export function assertSafeEndpoint(endpoint: string): URL {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new NonRetryableAiError('Invalid AI endpoint URL');
  }
  if (url.protocol !== 'https:') {
    throw new NonRetryableAiError('Insecure protocol rejected; HTTPS required');
  }
  if (url.username || url.password) {
    throw new NonRetryableAiError('Credentials embedded in the AI endpoint are rejected');
  }
  if (isBlockedAddress(url.hostname)) {
    throw new NonRetryableAiError('Loopback/internal network access rejected');
  }
  return url;
}

/**
 * Google retired the model ids this file used to hardcode: `gemini-1.5-flash` and
 * `gemini-2.0-flash` both answer 404 NOT_FOUND to the v1beta API, and
 * `gemini-2.5-flash-lite` is 404 "no longer available" too. Verified against the
 * live v1beta/models list on the production server on 2026-12-09, where
 * `gemini-flash-lite-latest` and `gemini-2.5-flash` are the ids that return 200.
 * `AI_GEMINI_MODEL` overrides it when Google rotates the alias again.
 */
export const GEMINI_MODEL = process.env.AI_GEMINI_MODEL || 'gemini-flash-lite-latest';
export const GEMINI_FALLBACK_MODELS = ['gemini-flash-lite-latest', 'gemini-2.5-flash'];
/** Image-capable Gemini ids, for the receipt/odometer path on a Google credential. */
export const GEMINI_VISION_MODELS = ['gemini-2.5-flash'];

function geminiModel(config: AILookupConfig): string {
  return config.model || GEMINI_MODEL;
}

function geminiUrl(config: AILookupConfig, method: string, query: string): string {
  const base = config.customEndpoint?.replace(/:generateContent.*$/, '') ||
    'https://generativelanguage.googleapis.com/v1beta/models';
  return `${base}/${geminiModel(config)}:${method}${query}`;
}

function resolveEndpoint(config: AILookupConfig): string {
  if (config.provider === 'openrouter') {
    return config.customEndpoint || 'https://openrouter.ai/api/v1/chat/completions';
  }
  // The key travels in the query string here because that is the v1beta form this
  // service has always used; assertSafeEndpoint rejects URL-embedded credentials
  // for custom endpoints, so pooled keys stay out of logged URLs.
  return geminiUrl(config, 'generateContent', `?key=${encodeURIComponent(config.apiKey!)}`);
}

/**
 * Gemini's SSE form of the same call. `alt=sse` is what makes the response a
 * `data:` stream instead of one JSON body produced at the end.
 */
function resolveStreamEndpoint(config: AILookupConfig): string {
  if (config.provider === 'openrouter') return resolveEndpoint(config);
  return geminiUrl(config, 'streamGenerateContent', `?alt=sse&key=${encodeURIComponent(config.apiKey!)}`);
}

/** POST with a deadline, and never follow a redirect — that would replay the bearer key to another host. */
async function postToProvider(
  endpoint: string,
  headers: Record<string, string>,
  body: string,
  fetchFn: typeof fetch,
  timeoutMs: number = AI_TIMEOUT_MS,
  signal?: AbortSignal,
): Promise<Response> {
  const res = await fetchFn(endpoint, {
    method: 'POST',
    headers,
    body,
    redirect: 'manual',
    // The caller's controller is what makes a streamed answer cancellable
    // mid-body; the deadline alone only caps the total.
    signal: signal ? AbortSignal.any([AbortSignal.timeout(timeoutMs), signal]) : AbortSignal.timeout(timeoutMs),
  });

  if (res.status >= 300 && res.status < 400) {
    throw new NonRetryableAiError(`AI provider redirected (${res.status}); not followed`);
  }
  if (!res.ok) {
    const message = `AI Provider HTTP ${res.status}`;
    // 4xx (except rate limit) is a stable verdict about this request, not a blip.
    if (res.status >= 400 && res.status < 500 && res.status !== 429) {
      throw new NonRetryableAiError(message);
    }
    throw new Error(message);
  }
  return res;
}

/**
 * True for the OpenRouter API itself (not the other OpenAI-compatible hosts in the
 * pool, which reject the `reasoning` request key).
 */
function isOpenRouterHost(config: AILookupConfig): boolean {
  return (
    config.provider === 'openrouter' &&
    (!config.customEndpoint || config.customEndpoint.startsWith(OPENAI_COMPATIBLE_ENDPOINTS.openrouter))
  );
}

/**
 * OpenRouter attributes traffic from these two headers. The referer used to be the
 * hardcoded dev-server origin, which told OpenRouter that production traffic came from
 * someone's laptop; `APP_ORIGIN` is the same canonical origin the login redirect trusts.
 * Anything that is not a bare https URL is dropped rather than forwarded, so a
 * credential-bearing or internal hostname never reaches a third party.
 */
function attributionReferer(): string {
  const raw = (process.env.APP_ORIGIN || '').trim();
  try {
    const url = new URL(raw);
    if (url.protocol === 'https:' && !url.username && !url.password && !url.pathname.replace(/\/$/, '')) {
      return url.origin;
    }
  } catch {
    // Not a URL at all: fall through to the project page.
  }
  return 'https://github.com/mkamel30/CarBook';
}

function authHeaders(config: AILookupConfig): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (config.provider === 'openrouter') {
    headers['Authorization'] = `Bearer ${config.apiKey}`;
    headers['HTTP-Referer'] = attributionReferer();
    headers['X-Title'] = 'CarBook';
  }
  return headers;
}

/**
 * Runs `task`, rotating to the next model on a retryable failure. The API key is
 * checked up front so a missing key costs one attempt, not three.
 *
 * `models`/`attempts` default to the batch budget; interactive callers pass the
 * fast list and a smaller budget so a slow free model cannot dominate the wait.
 */
/**
 * A rotation list is only usable if it belongs to the provider being dialed. The pool
 * can hand a Gemini credential to a batch call (`lookupFullVehicleManual`, specs) whose
 * default list is OpenRouter slugs, and every one of those ids is 404 on the Google API —
 * so the list is swapped for Gemini's own ids here rather than at each call site.
 * Image requests state their own list at the call site instead of inferring it, because
 * a text-only model silently answers from the prompt alone and reports a plausible
 * number for a receipt it never read.
 */
export function modelsForProvider(config: AILookupConfig, models: string[]): string[] {
  if (config.provider !== 'gemini') return models;
  if (models.some((m) => m.startsWith('gemini-'))) return models;
  if (config.model) return [config.model];
  return GEMINI_FALLBACK_MODELS;
}

async function withAiRetries<T>(
  label: string,
  config: AILookupConfig,
  task: (model: string) => Promise<T>,
  models: string[] = OPENROUTER_MODELS,
  attempts: number = MAX_AI_ATTEMPTS,
): Promise<T> {
  if (!config.apiKey) throw new NonRetryableAiError('API key is not configured');
  const list = modelsForProvider(config, models);
  let lastError: any = null;

  for (let attempt = 0; attempt < attempts; attempt++) {
    const rotatingModel = list[attempt % list.length];
    try {
      return await task(config.model || rotatingModel);
    } catch (err: any) {
      if (err instanceof NonRetryableAiError) throw err;
      lastError = err;
      if (attempt < attempts - 1) {
        await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
      }
    }
  }

  throw new Error(`${label} failed after ${attempts} attempts: ${lastError?.message || 'Unknown error'}`);
}

/**
 * Fetch full verified vehicle OEM specs manual via AI
 */
export async function lookupFullVehicleManual(
  make: string,
  model: string,
  year: number,
  config: AILookupConfig,
  fetchFn = fetch,
  engineCc?: string | null
): Promise<VehicleManualSpecs> {
  // The manual result is cached GLOBALLY per make/model/year and shared by
  // every user and language, so it must stay language-neutral: the schema is
  // bilingual (each Arabic-first value plus its `*En` twin) and the UI picks one
  // side at render time. Threading a request language through here would bake
  // the first caller's language into everyone else's cache row.
  const prompt = `You are a certified master automotive engineer with access to official OEM factory service manuals.
For a ${year} ${make} ${model}${engineCc ? ` (Engine / Motor CC: ${engineCc})` : ''}, provide exact factory technical specifications and fluid capacities.

Respond with ONLY valid JSON with no markdown and no backticks:
{
  "engineOilViscosity": "0W-20 Full Synthetic (API SP / ILSAC GF-6) أو 5W-30",
  "engineOilViscosityEn": "same facts written for an English-speaking workshop",
  "engineOilCapacityLiters": "4.2 لتر مع الفلتر (3.9 لتر بدون فلتر)",
  "engineOilCapacityLitersEn": "4.2 L with filter (3.9 L without filter)",
  "transmissionFluidType": "زيت ناقل الحركة المعتمد للموديل",
  "transmissionFluidTypeEn": "the approved transmission fluid, in English",
  "coolantType": "سائل التبريد المعتمد",
  "coolantTypeEn": "the approved coolant, in English",
  "brakeFluidType": "DOT 4 أو DOT 5.1",
  "brakeFluidTypeEn": "DOT 4 or DOT 5.1",
  "tirePressurePsiFront": "32 PSI (2.2 Bar)",
  "tirePressurePsiRear": "32 PSI (2.2 Bar)",
  "fuelTankCapacityLiters": "50 لتر",
  "fuelTankCapacityLitersEn": "50 L",
  "recommendedFuelOctane": "بنزين 92 أو 95 خالٍ من الرصاص",
  "recommendedFuelOctaneEn": "unleaded 92 or 95",
  "sparkPlugType": "اسم القطعة الأصلي مع الفجوة بالمليمتر",
  "sparkPlugTypeEn": "the same part spec in English",
  "batterySpec": "مواصفات البطارية",
  "batterySpecEn": "the same battery spec in English",
  "generalNotesAr": "نصائح وإرشادات صيانة هامة لهذا الموديل بالتحديد باللغة العربية",
  "generalNotesEn": "the same maintenance advice for this exact model, in English"
}

Arabic is the primary value; every *En field is the English rewrite of the SAME facts. Keep part numbers, viscosity grades, pressures and standards verbatim in both languages — they are not translatable.`;

  return withAiRetries('Manual lookup', config, async (currentModel) => {
    const endpoint = resolveEndpoint(config);
    assertSafeEndpoint(endpoint);

    const body =
      config.provider === 'openrouter'
        ? JSON.stringify({
            model: currentModel,
            messages: [{ role: 'user', content: prompt }],
          })
        : JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: 'application/json' },
          });

    const res = await postToProvider(endpoint, authHeaders(config), body, fetchFn);

    const rawJson = await res.json();
    const textContent =
      config.provider === 'openrouter'
        ? rawJson.choices?.[0]?.message?.content || '{}'
        : rawJson.candidates?.[0]?.content?.parts?.[0]?.text || '{}';

    return vehicleManualSpecsSchema.parse(JSON.parse(extractJson(textContent)));
  });
}

/**
 * Vehicle + complaint → the one doctor prompt, shared by the one-shot call and
 * the streaming call so the two can never drift apart.
 */
function buildDoctorPrompt(
  vehicle: { make: string; model: string; year: number; engineCc?: string | null; currentOdometer: number },
  userQuery: string,
  recentMaintenance: any[],
  framing: (typeof DOCTOR_FRAMING)[AiAnswerLang],
): string {
  // The instruction block is English for every language and only the required
  // ANSWER language varies: one prompt to maintain, and Arabic behaviour is
  // unchanged (it was always "answer in Arabic"). The history lines are labelled
  // in the answer language so a Polish/English reply is not quoting Arabic rows.
  const maintSummary = (recentMaintenance || []).slice(0, 5).map(m =>
    `- ${m.serviceDate}: ${m.title}${framing.atOdometer} ${m.odometer} ${framing.km}`
  ).join('\n') || framing.noHistory;

  return `You are a certified automotive maintenance engineer acting as a personal technical advisor.
Current user vehicle data:
- Make and model: ${vehicle.make} ${vehicle.model} (${vehicle.year})${vehicle.engineCc ? ` - ${framing.engineCapacity}: ${vehicle.engineCc}` : ''}
- ${framing.odometer}: ${vehicle.currentOdometer.toLocaleString()} ${framing.km}
- ${framing.recentServices}:
${maintSummary}

The user's question or complaint:
"${userQuery}"

Required:
1. Diagnose the most probable cause, tied to the odometer reading and the service history above.
2. Give concrete practical advice: what should the technician check first, and is the car safe to drive or must it stop immediately?
3. List the part numbers or specifications of any parts likely to be replaced.

Stay inside 200 words. ${framing.answerInstruction} Use a clear, direct engineering style with formatted bullet points.`;
}

/**
 * AI Car Doctor Diagnosis & Consultation — one-shot form, kept for clients that
 * cannot read a stream (every APK built before streaming shipped parses JSON).
 */
export async function askAiCarDoctor(
  vehicle: { make: string; model: string; year: number; engineCc?: string | null; currentOdometer: number },
  userQuery: string,
  recentMaintenance: any[] = [],
  config: AILookupConfig,
  fetchFn = fetch,
  engineCc?: string | null,
  lang: AiAnswerLang = DEFAULT_AI_LANG
): Promise<string> {
  const framing = DOCTOR_FRAMING[lang];
  const prompt = buildDoctorPrompt(vehicle, userQuery, recentMaintenance, framing);

  // A pinned model means the caller (the orchestrator's failover loop) already
  // chose this pair, so retrying it identically would only double the wait.
  const attempts = config.model ? 1 : DOCTOR_ATTEMPTS;

  return withAiRetries('Doctor query', config, async (currentModel) => {
    const endpoint = resolveEndpoint(config);
    assertSafeEndpoint(endpoint);

    const body =
      config.provider === 'openrouter'
        ? JSON.stringify({
            model: currentModel,
            messages: [{ role: 'user', content: prompt }],
            max_tokens: DOCTOR_MAX_TOKENS,
            // OpenRouter's nemotron free tier thinks in the same budget as its
            // answer, so a capped request can spend all 700 tokens on reasoning and
            // return an empty `content`. Measured 2026-12-09: 0 chars without this,
            // 2133 chars with it. Host-guarded because NVIDIA rejects the key.
            ...(isOpenRouterHost(config) ? { reasoning: { effort: 'none' } } : {}),
          })
        : JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { maxOutputTokens: DOCTOR_MAX_TOKENS },
          });

    const res = await postToProvider(endpoint, authHeaders(config), body, fetchFn, DOCTOR_TIMEOUT_MS);

    const rawJson = await res.json();
    const text =
      (config.provider === 'openrouter'
        ? rawJson.choices?.[0]?.message?.content
        : rawJson.candidates?.[0]?.content?.parts?.map((p: any) => p?.text || '').join('')) || '';

    // An empty answer is a failure of THIS pair, not a verdict: the canned "no
    // reply" string used to hide reasoning-token starvation behind a polite line,
    // so the caller never learned to try the next provider.
    if (!text.trim()) throw new Error('AI provider returned an empty answer');
    return text;
  }, DOCTOR_MODELS, attempts);
}

/**
 * Pulls the answer text out of one provider SSE payload.
 * Returns '' for frames that carry none (role-only deltas, usage frames,
 * heartbeats) and throws when the provider itself reported an error, so the
 * caller can degrade instead of showing a truncated answer as complete.
 */
export function extractStreamDelta(provider: 'gemini' | 'openrouter', payload: string): string {
  let json: any;
  try {
    json = JSON.parse(payload);
  } catch {
    return '';
  }
  if (json && json.error) {
    const message = typeof json.error === 'string' ? json.error : json.error.message || json.error.type || 'unknown';
    throw new Error(`AI provider stream error: ${message}`);
  }
  if (provider === 'openrouter') {
    const choice = json?.choices?.[0];
    return choice?.delta?.content ?? choice?.message?.content ?? '';
  }
  const parts = json?.candidates?.[0]?.content?.parts;
  return Array.isArray(parts) ? parts.map((p: any) => (p && p.text) || '').join('') : '';
}

/**
 * Splits an SSE byte stream into answer text. Line-buffered because providers
 * split frames across TCP chunks, and `[DONE]` is a sentinel rather than JSON.
 */
export async function* parseSseStream(
  body: ReadableStream<Uint8Array>,
  provider: 'gemini' | 'openrouter',
): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newline = buffer.indexOf('\n');
      while (newline >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf('\n');
        if (!line.startsWith('data:')) continue;
        const payload = line.slice('data:'.length).trim();
        if (!payload || payload === '[DONE]') continue;
        const text = extractStreamDelta(provider, payload);
        if (text) yield text;
      }
    }
  } finally {
    // A consumer that stops early (cancel, route abort) must not leave the
    // provider connection half-read.
    try {
      await reader.cancel();
    } catch {}
  }
}

/**
 * Streaming doctor answer. Resolving means the provider accepted the request and
 * began answering; the text still has to be drained. The orchestrator owns model
 * rotation through `opts.model` and abandons a silent attempt before this
 * generator yields anything, so a half-read stream is never merged with the next
 * model's words.
 */
export async function openAiCarDoctorStream(
  vehicle: { make: string; model: string; year: number; engineCc?: string | null; currentOdometer: number },
  userQuery: string,
  recentMaintenance: any[] = [],
  config: AILookupConfig,
  fetchFn = fetch,
  engineCc?: string | null,
  lang: AiAnswerLang = DEFAULT_AI_LANG,
  opts: { model?: string; totalMs?: number; signal?: AbortSignal } = {}
): Promise<AsyncGenerator<string>> {
  if (!config.apiKey) throw new NonRetryableAiError('API key is not configured');

  const framing = DOCTOR_FRAMING[lang];
  const prompt = buildDoctorPrompt(vehicle, userQuery, recentMaintenance, framing);
  const endpoint = resolveStreamEndpoint(config);
  assertSafeEndpoint(endpoint);

  const body =
    config.provider === 'openrouter'
      ? JSON.stringify({
          model: opts.model || config.model || DOCTOR_MODELS[0],
          messages: [{ role: 'user', content: prompt }],
          stream: true,
          max_tokens: DOCTOR_MAX_TOKENS,
          ...(isOpenRouterHost(config) ? { reasoning: { effort: 'none' } } : {}),
        })
      : JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { maxOutputTokens: DOCTOR_MAX_TOKENS },
        });

  const res = await postToProvider(
    endpoint,
    authHeaders(config),
    body,
    fetchFn,
    opts.totalMs ?? DOCTOR_STREAM_TOTAL_MS,
    opts.signal
  );
  if (!res.body) throw new Error('AI provider returned an empty stream body');
  return parseSseStream(res.body, config.provider);
}

function extractJson(text: string): string {
  // Strip code fences if present
  const cleaned = text.replace(/```(?:json)?/gi, '').replace(/```/g, '').trim();

  // Find opening '{' and matching closing '}'
  const startIdx = cleaned.indexOf('{');
  const endIdx = cleaned.lastIndexOf('}');
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    return cleaned.substring(startIdx, endIdx + 1);
  }
  return cleaned;
}

/**
 * AI Vehicle Schedule Lookup Service with bounded retry (max 3 attempts).
 * Enforces Core Rule #3: Output is strictly proposed data, validated with Zod,
 * never directly persisted without user review.
 */
export async function lookupVehicleScheduleProposal(
  make: string,
  model: string,
  year: number,
  config: AILookupConfig,
  fetchFn = fetch,
  engineCc?: string | null
): Promise<AILookupResponse> {
  const prompt = `You are a vehicle maintenance expert. For a ${year} ${make} ${model}${engineCc ? ` (Engine / Motor CC: ${engineCc})` : ''}, provide:
1. Recommended engine oil type/viscosity (e.g. 5W-30 Full Synthetic).
2. Standard recommended periodic maintenance schedule items with intervals in kilometers.

IMPORTANT: Return ONLY a raw JSON object with no explanations, no text before or after, and no backticks.
Schema:
{
  "recommendedOil": "5W-30 Synthetic",
  "maintenanceItems": [
    {
      "itemCode": "engine_oil",
      "titleAr": "تغيير زيت المحرك والفلتر",
      "titleEn": "Engine Oil & Filter",
      "intervalKm": 10000,
      "intervalMonths": 6
    },
    {
      "itemCode": "air_filter",
      "titleAr": "تغيير فلتر الهواء",
      "titleEn": "Air Filter",
      "intervalKm": 20000,
      "intervalMonths": 12
    },
    {
      "itemCode": "brake_pads",
      "titleAr": "فحص وتغيير تيل الفرامل",
      "titleEn": "Brake Pads",
      "intervalKm": 30000,
      "intervalMonths": 18
    },
    {
      "itemCode": "spark_plugs",
      "titleAr": "تغيير شمعات الاحتراق",
      "titleEn": "Spark Plugs",
      "intervalKm": 40000,
      "intervalMonths": 24
    }
  ],
  "confidenceNotes": "Standard manufacturer maintenance intervals"
}`;

  return withAiRetries('AI lookup', config, async (currentModel) => {
    // Origin / URL validation (prevent SSRF loopback) before the key is sent.
    const endpoint = resolveEndpoint(config);
    assertSafeEndpoint(endpoint);

    const body =
      config.provider === 'openrouter'
        ? JSON.stringify({
            model: currentModel,
            messages: [{ role: 'user', content: prompt }],
          })
        : JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: 'application/json' },
          });

    const res = await postToProvider(endpoint, authHeaders(config), body, fetchFn);

    const rawJson = await res.json();
    const textContent =
      config.provider === 'openrouter'
        ? rawJson.choices?.[0]?.message?.content || '{}'
        : rawJson.candidates?.[0]?.content?.parts?.[0]?.text || '{}';

    return aiLookupResponseSchema.parse(JSON.parse(extractJson(textContent)));
  });
}

/**
 * Extract fuel/odometer fields from a receipt or dashboard photo. Bounded to the
 * same retry budget as every other AI call (max 3, `withAiRetries`), and the
 * provider sees the image only after `assertSafeEndpoint` has cleared the URL.
 * The result is Zod-validated proposal data — never persisted server-side.
 */
export async function extractReceiptFromImage(
  imageBase64: string,
  mimeType: string,
  config: AILookupConfig,
  fetchFn = fetch,
): Promise<ReceiptExtraction> {
  const prompt = `You are an OCR assistant for a car maintenance app. The image is a fuel receipt, an odometer/dashboard photo, or a handwritten note. Extract ONLY the values you can actually read.

Respond with ONLY valid JSON, no markdown, no backticks, with this exact schema:
{
  "date": "YYYY-MM-DD of the fill/purchase, or null",
  "liters": number or null,
  "pricePerLiter": number or null,
  "total": number or null,
  "odometer": number or null,
  "confidence": 0.0 to 1.0 — how certain you are of the whole reading
}
Rules:
- Use the Arabic (Eastern Arabic) or Western digits exactly as printed; output plain numbers.
- Do NOT guess a missing field: null it and lower the confidence.
- If the image is not a receipt, odometer or note, return every value null with a low confidence.
- liters * pricePerLiter should approximately equal total; if only two are legible you may infer the third only when confident, otherwise null.`;

  return withAiRetries('Receipt extraction', config, async (currentModel) => {
    const endpoint = resolveEndpoint(config);
    assertSafeEndpoint(endpoint);

    const body =
      config.provider === 'openrouter'
        ? JSON.stringify({
            model: currentModel,
            messages: [
              {
                role: 'user',
                content: [
                  { type: 'text', text: prompt },
                  { type: 'image_url', image_url: { url: `data:${mimeType};base64,${imageBase64}` } },
                ],
              },
            ],
          })
        : JSON.stringify({
            contents: [
              { parts: [{ text: prompt }, { inline_data: { mime_type: mimeType, data: imageBase64 } }] },
            ],
            generationConfig: { responseMimeType: 'application/json' },
          });

    const res = await postToProvider(endpoint, authHeaders(config), body, fetchFn);

    const rawJson = await res.json();
    const textContent =
      config.provider === 'openrouter'
        ? rawJson.choices?.[0]?.message?.content || '{}'
        : rawJson.candidates?.[0]?.content?.parts?.[0]?.text || '{}';

    return receiptExtractionSchema.parse(JSON.parse(extractJson(textContent)));
    // The rotation list must be image-capable: the free Nemotron entries used by
    // the doctor are text-only, and a text model silently drops the image part
    // and answers from the prompt alone.
  }, config.provider === 'gemini' ? GEMINI_VISION_MODELS : VISION_MODELS);
}
