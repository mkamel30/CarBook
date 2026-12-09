import { NextRequest, NextResponse } from 'next/server';
import { consultAiDoctor, consultAiDoctorStream, type DoctorStreamEvent } from '@/services/aiOrchestrator';
import { normalizeAiLang } from '@/services/aiLang';
import { StorageRepository } from '@/persistence/repository';
import { authErrorResponse, requireUser } from '@/services/authz';
import { aiRateGuard } from '@/services/rateLimit';
import { mobilePreflight, withMobileCors } from '@/services/mobileCors';

/** The vehicle + question the doctor answers, already authorised and normalised. */
interface DoctorRequest {
  vehicle: { make: string; model: string; year: number; engineCc?: string | null; currentOdometer: number };
  query: string;
  maintenanceLogs: any[];
  repo: StorageRepository;
  lang: ReturnType<typeof normalizeAiLang>;
}

function sseFrame(event: DoctorStreamEvent | { type: 'error'; message: string }): Uint8Array {
  return new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`);
}

/**
 * Server-Sent Events form of the doctor answer.
 *
 * `pull` is called once per frame and only after the previous one is consumed, so
 * model fragments reach the client as they are produced instead of being
 * batched. The headers are the part that actually makes it stream: nginx buffers
 * a normal proxied response, so `X-Accel-Buffering: no` is required for the
 * deployed VPS (see docs/DEPLOYMENT.md) and `no-transform` stops any
 * intermediate compression from regrouping the frames.
 *
 * A provider failure can never surface as a broken stream: `consultAiDoctorStream`
 * ends with the rule-engine answer, and an unexpected throw still closes with an
 * explicit `error` frame so the client shows a real message instead of waiting.
 */
function doctorEventStream(input: DoctorRequest): ReadableStream<Uint8Array> {
  // Cancelling an async generator does not interrupt a read already in flight, so
  // the disconnect is carried as a signal the orchestrator aborts the provider
  // call with. Without it, a phone that locked its screen would keep a free-tier
  // model writing an answer for the rest of its ceiling.
  const downstream = new AbortController();
  const events = consultAiDoctorStream(
    input.vehicle,
    input.query,
    input.maintenanceLogs,
    input.repo,
    input.vehicle.engineCc,
    input.lang,
    { signal: downstream.signal }
  );
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { value, done } = await events.next();
        if (done) {
          controller.close();
          return;
        }
        controller.enqueue(sseFrame(value));
      } catch (err: any) {
        // A client that vanished mid-read is the normal case here, not a fault.
        if (downstream.signal.aborted || controller.desiredSize === null) return;
        try {
          controller.enqueue(sseFrame({ type: 'error', message: err?.message || 'doctor_failed' }));
          controller.close();
        } catch { /* already closed */ }
      }
    },
    cancel() {
      downstream.abort();
      void events.return(undefined as any).catch(() => undefined);
    },
  });
}

async function POSTHandler(req: NextRequest) {
  try {
    // T6 abuse throttle: 10/min per user. Additive guard only — the auth and
    // ownership flow below is untouched.
    const limited = await aiRateGuard(req, 'doctor');
    if (limited) return limited;

    const { vehicleId, query, lang } = await req.json();
    if (!vehicleId || !query) {
      return NextResponse.json({ success: false, error: 'vehicleId and query are required' }, { status: 400 });
    }

    const user = requireUser(req);
    const repo = new StorageRepository();
    const vehicle = await repo.getVehicleById(vehicleId, user.id);
    if (!vehicle) {
      return NextResponse.json({ success: false, error: 'Vehicle not found' }, { status: 404 });
    }

    const maintenanceLogs = await repo.getMaintenanceLogsByVehicle(vehicleId);
    const input: DoctorRequest = {
      vehicle: {
        make: vehicle.make,
        model: vehicle.model,
        year: vehicle.year,
        engineCc: vehicle.engineCc,
        currentOdometer: vehicle.currentOdometer,
      },
      query,
      maintenanceLogs,
      repo,
      // The reply language is the UI language of the request; anything unrecognised
      // normalises to Arabic, so a crafted body value can never reach the provider prompt.
      lang: normalizeAiLang(lang),
    };

    // Content negotiation, not a version check: an APK built before streaming
    // sends `Accept: application/json` (or nothing) and must keep getting the
    // JSON envelope it parses, so the streaming path is opt-in per request.
    if (req.headers.get('accept')?.includes('text/event-stream')) {
      return new NextResponse(doctorEventStream(input), {
        status: 200,
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          'X-Accel-Buffering': 'no',
        },
      });
    }

    const { advice, source } = await consultAiDoctor(
      input.vehicle,
      input.query,
      input.maintenanceLogs,
      input.repo,
      input.vehicle.engineCc,
      false,
      input.lang
    );

    return NextResponse.json({
      success: true,
      data: { advice },
      meta: { source },
    });
  } catch (err: any) {
    const auth = authErrorResponse(err);
    if (auth) return auth;
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

export const POST = withMobileCors(POSTHandler);
export const OPTIONS = mobilePreflight;
