/**
 * Server-side AI credential pool.
 *
 * Every free provider fails on its own: OpenRouter's free tier returns 429 for the
 * `google/gemma-*` slugs from this datacenter, Gemini retired the model id the
 * service used to hardcode, and NVIDIA NIM's reasoning models spend the whole
 * token budget on `reasoning_content`. One credential therefore cannot be the
 * doctor's only path — it has to fall over to the next one by itself.
 *
 * Keys come from the environment only. Nothing here may ever hold a literal key,
 * and `label` is the only field that is safe to log or show (Core Rule #5).
 */

export interface AiTarget {
  /** `provider:model` — safe to log. Never contains the key. */
  label: string;
  provider: 'gemini' | 'openrouter';
  apiKey: string;
  model: string;
  /** OpenAI-compatible chat-completions URL; only set for non-default hosts. */
  customEndpoint?: string;
  /**
   * 1-based position of this credential within its provider, when one provider env
   * carries several comma-separated keys. Two keys from the same vendor fail
   * independently — a free-tier 429 on one says nothing about the other — so the
   * failover picker needs to know they are separate credentials.
   */
  keySlot?: number;
}

interface ProviderSpec {
  /** Provider name used in `label`. */
  id: string;
  provider: 'gemini' | 'openrouter';
  /** First env var that carries anything wins; its value may be a comma-separated list. */
  keyEnv: string[];
  modelsEnv: string;
  /**
   * Order matters: these are dialed in sequence. The list holds only models
   * measured to answer a capped doctor prompt with visible `content` from the
   * production server on 2026-12-09 — reasoning models that produce nothing
   * inside the token budget are deliberately excluded.
   */
  defaultModels: string[];
  endpoint?: string;
}

export const OPENAI_COMPATIBLE_ENDPOINTS = {
  openrouter: 'https://openrouter.ai/api/v1/chat/completions',
  nvidia: 'https://integrate.api.nvidia.com/v1/chat/completions',
  zai: 'https://api.z.ai/api/paas/v4/chat/completions',
} as const;

/** Highest = first. Sorted by measured answer latency, not by provider prestige. */
export const AI_PROVIDER_SPECS: ProviderSpec[] = [
  {
    id: 'gemini',
    provider: 'gemini',
    keyEnv: ['SERVER_GEMINI_API_KEY', 'GEMINI_API_KEY', 'CARBOOK_GEMINI_API_KEY'],
    modelsEnv: 'SERVER_GEMINI_MODELS',
    // 2026-12-09, dialed from the production server: a 700-token Arabic answer in
    // 3.6 s / 3.3 s with the first byte at ~1 s. `gemini-1.5-flash`,
    // `gemini-2.0-flash` and `gemini-2.5-flash-lite` are 404 for this key, and
    // `gemini-flash-latest` was 503 then silent for 90 s — none of them belong here.
    defaultModels: ['gemini-flash-lite-latest', 'gemini-2.5-flash'],
  },
  {
    id: 'nvidia',
    provider: 'openrouter',
    keyEnv: ['SERVER_NVIDIA_API_KEY', 'NVIDIA_API_KEY', 'CARBOOK_NVIDIA_API_KEY'],
    modelsEnv: 'SERVER_NVIDIA_MODELS',
    // Bolt answered (1863 chars in 8.2 s). `nemotron-3.5-lightning-30b-a3b` spent
    // the whole 700-token budget on `reasoning_content` and returned no answer at
    // all, and `minimaxai/minimax-m3.1-flash` sent zero bytes in 90 s.
    defaultModels: ['nvidia/nemotron-3.5-bolt-e4b'],
    endpoint: OPENAI_COMPATIBLE_ENDPOINTS.nvidia,
  },
  {
    id: 'openrouter',
    provider: 'openrouter',
    keyEnv: ['SERVER_OPENROUTER_API_KEY', 'OPENROUTER_API_KEY', 'CARBOOK_OPENROUTER_POOL_KEY'],
    modelsEnv: 'SERVER_OPENROUTER_MODELS',
    defaultModels: ['nvidia/nemotron-3.5-lightning:free'],
    endpoint: OPENAI_COMPATIBLE_ENDPOINTS.openrouter,
  },
  {
    id: 'zai',
    provider: 'openrouter',
    keyEnv: ['SERVER_ZAI_API_KEY', 'ZAI_API_KEY', 'CARBOOK_ZAI_API_KEY'],
    modelsEnv: 'SERVER_ZAI_MODELS',
    // Both free GLM slugs answered 429 on 2026-12-09, so this tier contributes
    // nothing until the account has quota. Configurable, not defaulted, on purpose.
    defaultModels: [] as string[],
    endpoint: OPENAI_COMPATIBLE_ENDPOINTS.zai,
  },
];

function readEnv(names: string[]): string | undefined {
  for (const name of names) {
    const value = process.env[name];
    if (value && value.trim().length > 0) return value.trim();
  }
  return undefined;
}

function modelsFor(spec: ProviderSpec): string[] {
  const raw = readEnv([spec.modelsEnv]);
  if (!raw) return spec.defaultModels;
  const list = raw.split(',').map((m) => m.trim()).filter(Boolean);
  return list.length > 0 ? list : spec.defaultModels;
}

/**
 * Every credential configured for one provider, in env order. A provider env var may
 * hold a comma-separated list because free tiers rate-limit *per credential*: two
 * OpenRouter keys give the doctor somewhere to go when one is throttled, which one key
 * and five models do not.
 */
function keysFor(names: string[]): string[] {
  for (const name of names) {
    const list = (process.env[name] || '').split(',').map((k) => k.trim()).filter(Boolean);
    if (list.length > 0) return list;
  }
  return [];
}

/**
 * Expands every configured provider credential into ordered `(credential, model)`
 * pairs. `AI_POOL_MAX_TARGETS` bounds the worst-case wait, because each target
 * costs its own silence deadline.
 */
export function buildServerPool(): AiTarget[] {
  const max = Number(process.env.AI_POOL_MAX_TARGETS) || 6;
  const targets: AiTarget[] = [];

  for (const spec of AI_PROVIDER_SPECS) {
    const keys = keysFor(spec.keyEnv);
    if (keys.length === 0) continue;
    const models = modelsFor(spec);
    for (let slot = 0; slot < keys.length; slot++) {
      for (const model of models) {
        targets.push({
          // A single credential keeps the plain `provider:model` label it has always
          // had; only a second key needs to be tellable apart in a warning line.
          label: keys.length > 1 ? `${spec.id}[${slot + 1}]:${model}` : `${spec.id}:${model}`,
          provider: spec.provider,
          apiKey: keys[slot],
          model,
          keySlot: keys.length > 1 ? slot + 1 : undefined,
          ...(spec.endpoint ? { customEndpoint: spec.endpoint } : {}),
        });
        if (targets.length >= max) return targets;
      }
    }
  }

  return targets;
}

/**
 * The quota a dial actually consumes: same vendor + same host + same credential is one
 * point of failure, so two models behind one Gemini key count once. Exported because
 * target de-duplication must collapse on it, not on the model id alone.
 */
export function credentialOf(target: AiTarget): string {
  const host = target.customEndpoint && target.customEndpoint !== OPENAI_COMPATIBLE_ENDPOINTS.openrouter
    ? target.customEndpoint
    : 'default';
  return `${target.provider}|${host}|${target.keySlot || 1}`;
}

/**
 * The attempt list the doctor dials, spread across credentials instead of down a single
 * one.
 *
 * The pool is ordered by measured latency, and one provider contributes several models,
 * so a plain `slice(0, n)` spends every attempt on the fastest vendor's model list: when
 * Google 503s, the request gives up on Gemini twice and reaches the rule engine while a
 * healthy NVIDIA credential is never dialled. This takes the first target of each
 * credential first, then falls back to the leftover same-credential models, so `n`
 * attempts cover `min(n, credentials)` vendors.
 *
 * `allowSameCredentialPadding` is off for the batch callers on purpose. The doctor pins
 * one model per attempt, so a second model behind the same credential is extra coverage;
 * `lookupFullVehicleManual` and the schedule lookup already rotate their own model list
 * across their three internal retries, so handing them two targets for one credential
 * would dial the same quota six times instead of three and bill a bring-your-own-key
 * member double for a vendor that never got a second chance.
 */
export function pickFailoverTargets(
  targets: AiTarget[],
  count: number,
  opts: { allowSameCredentialPadding?: boolean } = {}
): AiTarget[] {
  if (count <= 0) return [];
  const picked: AiTarget[] = [];
  const dialed = new Set<string>();
  const sameCredentialFallbacks: AiTarget[] = [];

  for (const target of targets) {
    const credential = credentialOf(target);
    if (dialed.has(credential)) {
      sameCredentialFallbacks.push(target);
      continue;
    }
    dialed.add(credential);
    picked.push(target);
    if (picked.length >= count) return picked;
  }
  if (opts.allowSameCredentialPadding === false) return picked;
  for (const target of sameCredentialFallbacks) {
    if (picked.length >= count) break;
    picked.push(target);
  }
  return picked;
}

/**
 * A key says which provider it belongs to. Sending a Google key to OpenRouter (or the
 * other way round) is not merely a failed call: it hands a credential to a vendor that
 * was never given it, so the stored `ai_provider` row is only a fallback here.
 */
export function inferProvider(apiKey: string, fallback: 'gemini' | 'openrouter'): 'gemini' | 'openrouter' {
  const value = (apiKey || '').trim();
  if (value.startsWith('AIza')) return 'gemini';
  if (value.startsWith('sk-or-') || value.startsWith('nvapi-')) return 'openrouter';
  return fallback;
}

/**
 * The legacy global `ai_api_key` settings row: a key the owner pasted into the app
 * years before the env tiers existed. It is server-managed config, not a user's
 * own credential, so it ranks with the pool instead of above it.
 */
export function legacyRowTarget(apiKey: string, provider: 'gemini' | 'openrouter', model?: string): AiTarget {
  const resolved = inferProvider(apiKey, provider);
  const fallback = resolved === 'gemini' ? 'gemini-flash-lite-latest' : 'nvidia/nemotron-3.5-lightning:free';
  return {
    label: `db:${resolved}:${model || fallback}`,
    provider: resolved,
    apiKey,
    model: model || fallback,
  };
}
