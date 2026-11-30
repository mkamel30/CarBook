'use client';

import { useCallback, useMemo } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { useTranslation } from '@/i18n/context';
import { pushToast } from '@/components/ui/Toast';
import {
  FileSaverPluginRef,
  SaveReport,
  XLSX_MIME,
  downloadBlobViaAnchor,
  saveBlobNatively,
} from '@/services/fileSaver';

/**
 * Proxy is created once per platform check, never at module scope: the web build
 * and Next SSR have no native bridge. isPluginAvailable also excludes an APK built
 * before FileSaver.java shipped, so those installs keep the anchor path instead of
 * getting a "not implemented" rejection.
 */
function createAndroidSaver(): FileSaverPluginRef | null {
  if (typeof window === 'undefined') return null;
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return null;
  try {
    if (!Capacitor.isPluginAvailable('FileSaver')) return null;
    return registerPlugin<FileSaverPluginRef>('FileSaver');
  } catch {
    return null;
  }
}

export interface FileSaverState {
  /** True only on Android with the FileSaver plugin present in the installed shell. */
  isNative: boolean;
  /**
   * Writes through the platform picker on Android, otherwise through the anchor
   * download. 'cancelled' means the user dismissed the picker: no error to show.
   */
  save: (input: { blob: Blob; fileName: string; mimeType?: string }) => Promise<SaveReport>;
  /** Drop-in sink for exportExcel: reports the result as a toast instead of inline text. */
  deliverWorkbook: (blob: Blob, fileName: string) => Promise<SaveReport>;
}

export function useFileSaver(): FileSaverState {
  const { t } = useTranslation();
  const plugin = useMemo(() => createAndroidSaver(), []);

  const save = useCallback(
    async (input: { blob: Blob; fileName: string; mimeType?: string }): Promise<SaveReport> => {
      const native = await saveBlobNatively(plugin, input);
      if (native) return native;
      downloadBlobViaAnchor(input.blob, input.fileName);
      return { outcome: 'saved', displayName: input.fileName };
    },
    [plugin],
  );

  const deliverWorkbook = useCallback(
    async (blob: Blob, fileName: string): Promise<SaveReport> => {
      const report = await save({ blob, fileName, mimeType: XLSX_MIME });
      if (report.outcome === 'failed') {
        pushToast(report.message || t('file_save_failed'), 'error');
      } else if (report.outcome === 'saved') {
        // Dismissing the picker is silent on purpose: the user knows they cancelled.
        pushToast(t('file_saved', { name: report.displayName || fileName }), 'success');
      }
      return report;
    },
    [save, t],
  );

  return { isNative: plugin !== null, save, deliverWorkbook };
}
