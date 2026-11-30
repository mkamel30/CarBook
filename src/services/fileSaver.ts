// Decision layer for the native document saver (android/app/src/main/java/
// com/mkamel/carbook/FileSaver.java), written to the same contract as
// services/apkUpdater.ts: no @capacitor/core import here so the module stays
// loadable from node/vitest, and the plugin proxy is injected by the hook.

export interface FileSaveResult {
  saved?: boolean;
  cancelled?: boolean;
  uri?: string;
  bytes?: number;
  /** What the picker actually named the file — it is allowed to rename. */
  displayName?: string;
}

export interface FileSaverPluginRef {
  save(opts: { fileName: string; base64: string; mimeType?: string }): Promise<FileSaveResult>;
}

/** 'saved' and 'cancelled' are both successful native round-trips; only 'failed' is an error. */
export type SaveOutcome = 'saved' | 'cancelled' | 'failed';

export interface SaveReport {
  outcome: SaveOutcome;
  displayName?: string;
  message?: string;
}

const CHUNK = 0x8000;

/** The one MIME the picker needs for a workbook; kept here so every caller agrees. */
export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** btoa on one huge string blows the argument limit, so encode in 32 KiB slices. */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + CHUNK)) as never);
  }
  return btoa(binary);
}

export async function blobToBase64(blob: Blob): Promise<string> {
  return bytesToBase64(new Uint8Array(await blob.arrayBuffer()));
}

function messageOf(error: unknown): string {
  if (error && typeof error === 'object') {
    const e = error as { message?: string; errorMessage?: string };
    return e.errorMessage || e.message || 'unknown error';
  }
  return String(error ?? 'unknown error');
}

/**
 * Maps the resolved plugin payload (or its rejection) onto what the UI shows.
 * A dismissed picker must not be reported as a failed export — that used to be
 * indistinguishable from the real bug, which was the click being ignored.
 */
export function classifySave(result: FileSaveResult | null, error: unknown): SaveReport {
  if (error) return { outcome: 'failed', message: messageOf(error) };
  if (!result || result.saved !== true) return { outcome: 'cancelled' };
  return { outcome: 'saved', displayName: result.displayName };
}

/**
 * Asks the platform to write the bytes where the user chose. Returns null when
 * there is no native saver (web, iOS, or an APK built before the plugin shipped)
 * so callers keep their existing anchor-download path.
 */
export async function saveBlobNatively(
  plugin: FileSaverPluginRef | null,
  input: { blob: Blob; fileName: string; mimeType?: string },
): Promise<SaveReport | null> {
  if (!plugin) return null;
  try {
    const base64 = await blobToBase64(input.blob);
    const result = await plugin.save({ fileName: input.fileName, base64, mimeType: input.mimeType });
    return classifySave(result, null);
  } catch (e) {
    return classifySave(null, e);
  }
}

/** The classic browser/WebView path; harmless on web, silently dropped on Android. */
export function downloadBlobViaAnchor(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}
