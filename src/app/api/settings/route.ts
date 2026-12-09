import { NextRequest, NextResponse } from 'next/server';
import { StorageRepository } from '@/persistence/repository';
import { resolveAiConfig } from '@/services/aiOrchestrator';
import { authErrorResponse, requireUser } from '@/services/authz';
import { getFuelPresetsByCountry } from '@/services/geoPricing';
import { isSealed, maskSecret, openSecret, sealSecret } from '@/services/secretBox';

export async function GET(req: NextRequest) {
  try {
    const user = requireUser(req);
    const repo = new StorageRepository();
    // The caller's own credential row only. Reading the legacy global row here reported
    // the admin's key back to every signed-in account as if it were theirs, and pushed
    // their questions through it.
    const aiConfig = await resolveAiConfig(repo, user.id);
    const ownKey = openSecret(await repo.getSetting('ai_api_key', user.id, { ownRowOnly: true }));
    const fuelTypesRaw = await repo.getSetting('fuel_types', user.id);
    // Single source of truth: the official geoPricing country presets, so the
    // server fallback can never drift from the client defaults again.
    const defaultFuelTypes = getFuelPresetsByCountry('EG').fuelTypes;
    const fuelTypes = fuelTypesRaw ? JSON.parse(fuelTypesRaw) : defaultFuelTypes;

    return NextResponse.json({
      success: true,
      data: {
        provider: aiConfig.provider,
        hasApiKey: Boolean(ownKey),
        maskedApiKey: maskSecret(ownKey),
        isServerManaged: aiConfig.isServerManaged,
        // Booleans only: which credentials exist, never what they are (Core Rule #5).
        // The pool counts because a server-managed answer may come from any tier in it.
        hasServerKey: (aiConfig.hasKey && aiConfig.isServerManaged) || (aiConfig.pool?.length ?? 0) > 0,
        isAiReady: Boolean(aiConfig.apiKey) || (aiConfig.pool?.length ?? 0) > 0,
        fuelTypes,
      },
    });
  } catch (err: any) {
    const auth = authErrorResponse(err);
    if (auth) return auth;
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = requireUser(req);
    const { provider, apiKey, fuelTypes } = await req.json();
    const repo = new StorageRepository();

    if (provider) {
      // ai_provider stays a global setting: it is the legacy server-wide fallback
      // consumed by resolveAiConfig and existing tests; per-user rows would make
      // a global read (getSetting('ai_provider')) return null for everyone else.
      await repo.setSetting('ai_provider', provider);
    }
    if (apiKey !== undefined) {
      // Sealed at rest with AES-256-GCM (src/services/secretBox.ts) and stored against
      // the caller's own row, so `is_encrypted = 1` is a statement the data supports.
      // An empty string clears the row instead of sealing a blank.
      const value = String(apiKey || '').trim();
      const sealed = value ? sealSecret(value) : '';
      await repo.setSetting('ai_api_key', sealed, isSealed(sealed), user.id);
    }
    if (fuelTypes !== undefined) {
      await repo.setSetting('fuel_types', JSON.stringify(fuelTypes), false, user.id);
    }

    return NextResponse.json({ success: true, message: 'Settings saved successfully' });
  } catch (err: any) {
    const auth = authErrorResponse(err);
    if (auth) return auth;
    return NextResponse.json({ success: false, error: err.message }, { status: 400 });
  }
}
