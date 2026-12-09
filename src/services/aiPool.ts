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
}

interface ProviderSpec {
  /** Provider name used in `label`. */
  id: string;
  provider: 'gemini' | 'openrouter';
  /** First non-empty env var wins. */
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
 * Expands every configured provider credential into ordered `(credential, model)`
 * pairs. `AI_POOL_MAX_TARGETS` bounds the worst-case wait, because each target
 * costs its own silence deadline.
 */
export function buildServerPool(): AiTarget[] {
  const max = Number(process.env.AI_POOL_MAX_TARGETS) || 6;
  const targets: AiTarget[] = [];

  for (const spec of AI_PROVIDER_SPECS) {
    const apiKey = readEnv(spec.keyEnv);
    if (!apiKey) continue;
    for (const model of modelsFor(spec)) {
      targets.push({
        label: `${spec.id}:${model}`,
        provider: spec.provider,
        apiKey,
        model,
        ...(spec.endpoint ? { customEndpoint: spec.endpoint } : {}),
      });
      if (targets.length >= max) return targets;
    }
  }

  return targets;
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
