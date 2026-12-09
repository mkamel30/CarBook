import { StorageRepository } from '@/persistence/repository';
import {
  AILookupConfig,
  VehicleManualSpecs,
  AILookupResponse,
  lookupFullVehicleManual,
  lookupVehicleScheduleProposal,
  askAiCarDoctor,
  openAiCarDoctorStream,
  resolveAiTargets,
  configForTarget,
  NonRetryableAiError,
  DOCTOR_MODELS,
  DOCTOR_ATTEMPTS,
  DOCTOR_BUDGET_MS,
  DOCTOR_FIRST_TEXT_MS,
  DOCTOR_STREAM_TOTAL_MS,
  BATCH_ATTEMPTS,
  BATCH_BUDGET_MS,
} from './ai';
import {
  findPreseededVehicle,
  generateHeuristicSpecs,
  generateHeuristicSchedules,
  generateHeuristicDoctorAdvice,
} from './automotiveDatabase';
import { buildServerPool, inferProvider, legacyRowTarget, pickFailoverTargets } from './aiPool';
import { isSealed, needsReseal, openSecret, sealSecret } from './secretBox';
import { DEFAULT_AI_LANG, type AiAnswerLang } from './aiLang';

export interface ResolvedAiConfig extends AILookupConfig {
  isServerManaged: boolean;
  hasKey: boolean;
}

/**
 * Read a stored key row, and quietly bring a pre-encryption row up to sealed storage.
 *
 * The upgrade is a write on a read path on purpose: a live database converges as its
 * users sign in, instead of needing a migration that edits credentials in place. It is
 * idempotent, and a failed write leaves the working row usable.
 */
async function openKeyRow(repo: StorageRepository, raw: string | null, userId: string): Promise<string> {
  const plain = openSecret(raw);
  if (!plain || !needsReseal(raw)) return plain;
  const sealed = sealSecret(plain);
  if (sealed === plain) return plain;
  try {
    await repo.setSetting('ai_api_key', sealed, isSealed(sealed), userId);
  } catch {
    // Settings storage being busy must not cost the caller their answer.
  }
  return plain;
}

/**
 * Resolves AI configuration. Priority, fastest-usable first:
 * 1. The caller's **own** `ai_api_key` row (per-user, sealed at rest) — unless that key
 *    is one the server already manages, in which case the environment pool is used.
 * 2/3. The environment credential pool (`SERVER_*` / `CARBOOK_*` keys, ordered by the
 *    latency measured on the production server) with failover across all of them.
 * 4. The legacy global row, for a deployment that has no environment keys at all.
 *
 * A member's own key gets **no** pool fallback: the server's credentials are not there
 * to answer that member's questions on the owner's bill. Everything server-managed does,
 * because `resolveAiTargets` dials the whole list before the rule engine takes over.
 */
export async function resolveAiConfig(repo: StorageRepository, userId?: string): Promise<ResolvedAiConfig> {
  const pool = buildServerPool();
  const storedProvider = ((await repo.getSetting('ai_provider')) as 'gemini' | 'openrouter') || 'openrouter';

  if (userId) {
    const own = await openKeyRow(repo, await repo.getSetting('ai_api_key', userId, { ownRowOnly: true }), userId);
    if (own) {
      // The owner historically pasted the same key into Settings that the server now
      // carries in its environment. When that is true this is server config wearing a
      // user row, so take the pool: it is faster and it has somewhere to fall over to.
      if (!pool.some((t) => t.apiKey === own)) {
        return {
          apiKey: own,
          provider: inferProvider(own, storedProvider),
          isServerManaged: false,
          hasKey: true,
        };
      }
    }
  }

  if (pool.length > 0) {
    const lead = pool[0];
    return {
      // The lead doubles as the config's own credential so the batch paths (manual,
      // specs, receipt extraction) keep the single-key shape they have always had; the
      // doctor rotates over `pool`, and `configForTarget` pins each attempt.
      apiKey: lead.apiKey,
      provider: lead.provider,
      customEndpoint: lead.customEndpoint,
      isServerManaged: true,
      hasKey: true,
      pool,
      allowPoolFallback: true,
    };
  }

  const legacy = await openKeyRow(repo, await repo.getSetting('ai_api_key'), '');
  if (legacy) {
    const target = legacyRowTarget(legacy, inferProvider(legacy, storedProvider));
    return {
      apiKey: target.apiKey,
      provider: target.provider,
      isServerManaged: true,
      hasKey: true,
      pool,
      allowPoolFallback: false,
    };
  }

  return {
    apiKey: undefined,
    provider: 'gemini',
    isServerManaged: true,
    hasKey: false,
    // With no key of its own this config is nothing but the pool.
    pool,
    allowPoolFallback: pool.length > 0,
  };
}

/**
 * Dials `run` across distinct credentials, in pool order, until one answers or the
 * clock is spent.
 *
 * The pool is ordered by measured latency, so taking its first `n` entries spends every
 * attempt on the fastest vendor's model list — a vendor-wide outage (Google 503s an entire
 * alias) then reaches the heuristic engine with a healthy credential undialled.
 * `pickFailoverTargets` spreads the attempts across credentials; this bounds how long
 * spreading them is allowed to take. The budget is checked *between* credentials, so it
 * caps how many vendors a slow lookup may visit — it cannot interrupt a provider that is
 * already hanging inside its own retry loop, which stays bounded by `AI_TIMEOUT_MS` and
 * `MAX_AI_ATTEMPTS` the way it always was.
 */
async function acrossCredentials<T>(
  config: ResolvedAiConfig,
  label: string,
  attempts: number,
  budgetMs: number,
  run: (pinned: AILookupConfig) => Promise<T>
): Promise<T> {
  const targets = pickFailoverTargets(resolveAiTargets(config), attempts, { allowSameCredentialPadding: false });
  const deadline = Date.now() + budgetMs;
  let lastError: unknown = null;

  for (const target of targets) {
    if (Date.now() >= deadline) break;
    try {
      return await run(configForTarget(config, target));
    } catch (err) {
      lastError = err;
      console.warn(`${label} on ${target.label} failed, moving to the next credential:`, err);
    }
  }
  throw lastError ?? new Error(`${label}: no AI credential configured`);
}

/**
 * High-Level Orchestrator for Vehicle OEM Manual
 * Tiers: Cache -> Preseeded DB -> External AI -> Automotive Heuristic
 */
export async function getOrFetchVehicleManual(
  make: string,
  model: string,
  year: number,
  repo: StorageRepository,
  engineCc?: string | null,
  forceRefresh = false
): Promise<{ specs: VehicleManualSpecs; source: string; fromCache: boolean }> {
  // 1. Check Global SQLite Cache
  const cached = await repo.getGlobalSpecCache(make, model, year);
  if (!forceRefresh && cached && cached.specs) {
    return { specs: cached.specs, source: cached.source || 'cache', fromCache: true };
  }

  // 2. Check Pre-seeded Master OEM Database
  const preseeded = findPreseededVehicle(make, model, year);
  if (preseeded) {
    await repo.saveGlobalSpecCache(
      make,
      model,
      year,
      preseeded.specs,
      preseeded.schedules,
      preseeded.schedules.recommendedOil,
      'preseeded_oem'
    );
    return { specs: preseeded.specs, source: 'preseeded_oem', fromCache: false };
  }

  // 3. Try External AI via Resolved Config
  const config = await resolveAiConfig(repo);
  if (config.hasKey && config.apiKey) {
    try {
      const specs = await acrossCredentials(
        config, 'Manual lookup', BATCH_ATTEMPTS, BATCH_BUDGET_MS,
        (pinned) => lookupFullVehicleManual(make, model, year, pinned, fetch, engineCc)
      );
      await repo.saveGlobalSpecCache(
        make,
        model,
        year,
        specs,
        undefined,
        specs.engineOilViscosity,
        config.isServerManaged ? 'server_ai' : 'user_ai'
      );
      return { specs, source: config.isServerManaged ? 'server_ai' : 'user_ai', fromCache: false };
    } catch (err) {
      console.warn('External AI manual lookup failed, falling back to automotive heuristics:', err);
    }
  }

  // 4. Safe Automotive Heuristic Engine
  const heuristicSpecs = generateHeuristicSpecs(make, model, year);
  await repo.saveGlobalSpecCache(
    make,
    model,
    year,
    heuristicSpecs,
    undefined,
    heuristicSpecs.engineOilViscosity,
    'automotive_heuristic'
  );
  return { specs: heuristicSpecs, source: 'automotive_heuristic', fromCache: false };
}

/**
 * High-Level Orchestrator for Vehicle Maintenance Schedule & Oil Proposal
 * Tiers: Cache -> Preseeded DB -> External AI -> Automotive Heuristic
 */
export async function getOrFetchVehicleSchedules(
  make: string,
  model: string,
  year: number,
  repo: StorageRepository,
  engineCc?: string | null,
  forceRefresh = false
): Promise<{ proposal: AILookupResponse; source: string; fromCache: boolean }> {
  // 1. Check Global SQLite Cache
  const cached = await repo.getGlobalSpecCache(make, model, year);
  if (!forceRefresh && cached && cached.schedules) {
    return { proposal: cached.schedules, source: cached.source || 'cache', fromCache: true };
  }

  // 2. Check Preseeded Master OEM Database
  const preseeded = findPreseededVehicle(make, model, year);
  if (preseeded) {
    await repo.saveGlobalSpecCache(
      make,
      model,
      year,
      preseeded.specs,
      preseeded.schedules,
      preseeded.schedules.recommendedOil,
      'preseeded_oem'
    );
    return { proposal: preseeded.schedules, source: 'preseeded_oem', fromCache: false };
  }

  // 3. Try External AI
  const config = await resolveAiConfig(repo);
  if (config.hasKey && config.apiKey) {
    try {
      const proposal = await acrossCredentials(
        config, 'Schedule lookup', BATCH_ATTEMPTS, BATCH_BUDGET_MS,
        (pinned) => lookupVehicleScheduleProposal(make, model, year, pinned, fetch, engineCc)
      );
      await repo.saveGlobalSpecCache(
        make,
        model,
        year,
        cached?.specs || {},
        proposal,
        proposal.recommendedOil,
        config.isServerManaged ? 'server_ai' : 'user_ai'
      );
      return { proposal, source: config.isServerManaged ? 'server_ai' : 'user_ai', fromCache: false };
    } catch (err) {
      console.warn('External AI schedule lookup failed, falling back to automotive heuristics:', err);
    }
  }

  // 4. Safe Automotive Heuristic Engine
  const heuristicSchedule = generateHeuristicSchedules(make, model, year);
  await repo.saveGlobalSpecCache(
    make,
    model,
    year,
    cached?.specs || {},
    heuristicSchedule,
    heuristicSchedule.recommendedOil,
    'automotive_heuristic'
  );
  return { proposal: heuristicSchedule, source: 'automotive_heuristic', fromCache: false };
}

/**
 * High-Level Orchestrator for AI Car Doctor
 * Tiers: Provider pool (failover across credentials) -> Rule-Based Expert Engine
 *
 * One-shot form, for clients that cannot read a stream. Each credential gets one
 * bounded attempt instead of the batch path's three long ones: the answer that
 * arrives in four seconds from the next credential is worth more than a second
 * try at the one that just timed out. `budgetMs` is the caller's wait, so an
 * exhausted budget answers from the rule engine rather than dialing again.
 */
export async function consultAiDoctor(
  vehicle: { make: string; model: string; year: number; engineCc?: string | null; currentOdometer: number },
  userQuery: string,
  recentMaintenance: any[] = [],
  repo: StorageRepository,
  engineCc?: string | null,
  forceRefresh = false,
  lang: AiAnswerLang = DEFAULT_AI_LANG,
  budgetMs: number = DOCTOR_BUDGET_MS
): Promise<{ advice: string; source: string }> {
  const config = await resolveAiConfig(repo);
  const targets = pickFailoverTargets(resolveAiTargets(config), DOCTOR_ATTEMPTS);
  const turnDeadline = Date.now() + budgetMs;
  for (let index = 0; index < targets.length; index++) {
    if (Date.now() >= turnDeadline) {
      console.warn(`AI doctor turn budget (${budgetMs} ms) spent after ${index} attempt(s)`);
      break;
    }
    const target = targets[index];
    try {
      const advice = await askAiCarDoctor(
        vehicle, userQuery, recentMaintenance, configForTarget(config, target), fetch, engineCc, lang
      );
      return { advice, source: config.isServerManaged ? 'server_ai' : 'user_ai' };
    } catch (err) {
      // A rejection is a verdict about this credential, not about the next one: a
      // 404 model id or a revoked key says nothing about the provider behind it.
      // The loop is still bounded by the number of targets, so nothing dials forever.
      console.warn(`AI doctor attempt ${index + 1}/${targets.length} (${target.label}) failed:`, err);
    }
  }

  // Fallback to the rule-based engineering diagnostic engine, which carries the
  // same Arabic/English knowledge the UI shows offline.
  const advice = generateHeuristicDoctorAdvice(vehicle, userQuery, recentMaintenance, lang);
  return { advice, source: 'expert_rule_engine' };
}

/**
 * One streamed doctor answer, in order: text fragments as the model writes them,
 * then a single `done` naming where the words came from.
 */
export type DoctorStreamEvent =
  | { type: 'status'; state: 'retrying' }
  | { type: 'delta'; text: string }
  | { type: 'done'; source: string; truncated: boolean };

/**
 * Streaming form of `consultAiDoctor`.
 *
 * The one-shot call is slow because a free model writes the whole answer before
 * the user sees anything: perceived wait = generation time. Here the wait is the
 * time to the first fragment, and three nested deadlines bound the risk:
 *  * `DOCTOR_FIRST_TEXT_MS` — silence means the provider is stuck, so abandon it and
 *    dial the next credential in the pool, or answer from the rule engine immediately;
 *  * `DOCTOR_STREAM_TOTAL_MS` — a hard ceiling on one attempt;
 *  * `DOCTOR_BUDGET_MS` — a ceiling on the whole turn, because each attempt shortens the
 *    two above rather than adding its own full wait to the user's.
 *
 * The attempts come from `pickFailoverTargets`, so they span credentials: spending all of
 * them on one vendor's model list would leave NVIDIA undialled during exactly the outage
 * the pool exists for.
 *
 * A provider is only replaced while it has produced nothing. Once fragments reached
 * the client they are all the client keeps, even if the provider dies mid-stream
 * (`truncated: true`), because restarting with a different model would splice two
 * different answers into one paragraph.
 */
export async function* consultAiDoctorStream(
  vehicle: { make: string; model: string; year: number; engineCc?: string | null; currentOdometer: number },
  userQuery: string,
  recentMaintenance: any[] = [],
  repo: StorageRepository,
  engineCc?: string | null,
  lang: AiAnswerLang = DEFAULT_AI_LANG,
  deps: {
    openStream?: typeof openAiCarDoctorStream;
    firstTextMs?: number;
    totalMs?: number;
    /** Whole-turn ceiling across every credential; defaults to `DOCTOR_BUDGET_MS`. */
    budgetMs?: number;
    /** The consumer's own cancellation (a disconnected HTTP request). */
    signal?: AbortSignal;
  } = {}
): AsyncGenerator<DoctorStreamEvent> {
  const openStream = deps.openStream || openAiCarDoctorStream;
  const firstTextMs = deps.firstTextMs ?? DOCTOR_FIRST_TEXT_MS;
  const totalMs = deps.totalMs ?? DOCTOR_STREAM_TOTAL_MS;
  const budgetMs = deps.budgetMs ?? DOCTOR_BUDGET_MS;
  const turnDeadline = Date.now() + budgetMs;
  const config = await resolveAiConfig(repo);
  const targets = pickFailoverTargets(resolveAiTargets(config), DOCTOR_ATTEMPTS);
  const aiSource = config.isServerManaged ? 'server_ai' : 'user_ai';
  let emitted = '';

  if (targets.length > 0) {
    for (let attempt = 0; attempt < targets.length; attempt++) {
      const target = targets[attempt];
      // A client that left cannot be answered, and starting another model for it
      // would only spend provider time on nobody.
      if (deps.signal?.aborted) return;
      // The turn budget is the user's wait, not a provider's. Once it is spent the rule
      // engine answers immediately instead of dialing another credential behind one that
      // is already slow, which is what made the old doctor feel broken.
      const remaining = turnDeadline - Date.now();
      if (remaining <= 0) {
        console.warn(`AI doctor turn budget (${budgetMs} ms) spent; answering from the rule engine`);
        break;
      }
      const attemptMs = Math.min(totalMs, remaining);
      const silenceMs = Math.min(firstTextMs, remaining);
      const controller = new AbortController();
      const leave = () => controller.abort('client disconnected');
      deps.signal?.addEventListener('abort', leave, { once: true });
      if (deps.signal?.aborted) leave();
      if (attempt) yield { type: 'status', state: 'retrying' };
      // Silence and total-time are separate deadlines on purpose: one timer could
      // not both abandon a stuck model quickly and let a working model finish.
      const stall = setTimeout(() => controller.abort('no first fragment'), silenceMs);
      const ceiling = setTimeout(() => controller.abort('answer deadline'), attemptMs);
      try {
        const stream = await openStream(
          vehicle, userQuery, recentMaintenance, configForTarget(config, target), fetch, engineCc, lang,
          { model: target.model, totalMs: attemptMs, signal: controller.signal }
        );
        for await (const text of stream) {
          clearTimeout(stall);
          emitted += text;
          yield { type: 'delta', text };
        }
        if (emitted) {
          yield { type: 'done', source: aiSource, truncated: false };
          return;
        }
        // Nothing readable came back: either the model spent its budget thinking or
        // the stream closed early. Either way the next credential is tried instead
        // of showing an empty bubble.
        console.warn(`AI doctor stream closed empty on ${target.label}`);
      } catch (err: any) {
        // The consumer disconnected: an abort error is expected here, and there is
        // nobody left to receive a `done` frame or a fallback answer.
        if (deps.signal?.aborted) return;
        if (emitted) {
          // Keep what the user is already reading; a second model cannot improve
          // text that is on screen, and rotating would corrupt it.
          console.warn('AI doctor stream ended early, keeping the partial answer:', err);
          yield { type: 'done', source: aiSource, truncated: true };
          return;
        }
        if (err instanceof NonRetryableAiError) {
          // Rejected by this credential specifically (dead model id, revoked key,
          // refused endpoint). The next one is a different provider's verdict, so the
          // loop continues; the attempt count and the total deadline bound it.
          console.warn(`AI doctor request rejected by ${target.label}, trying the next provider:`, err);
          continue;
        }
        console.warn(`AI doctor stream failed before any text, switching to the next provider (${target.label}):`, err);
      } finally {
        clearTimeout(stall);
        clearTimeout(ceiling);
        deps.signal?.removeEventListener('abort', leave);
        controller.abort('client or attempt finished');
      }
    }
  }

  if (deps.signal?.aborted) return;
  const advice = generateHeuristicDoctorAdvice(vehicle, userQuery, recentMaintenance, lang);
  yield { type: 'delta', text: advice };
  yield { type: 'done', source: 'expert_rule_engine', truncated: false };
}
