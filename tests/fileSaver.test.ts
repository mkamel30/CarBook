import { describe, it, expect, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import {
  FileSaveResult,
  FileSaverPluginRef,
  XLSX_MIME,
  blobToBase64,
  bytesToBase64,
  classifySave,
  saveBlobNatively,
} from '@/services/fileSaver';
import { DICTIONARIES } from '@/i18n/config';
import { translate } from '@/i18n/resolve';

/**
 * The Android backup defect: every export in the app ended in
 * URL.createObjectURL + <a download> + click(), and Capacitor's WebView installs no
 * DownloadListener, so the click was dropped and the button looked dead. These tests
 * cover the replacement — a native document picker fed with base64 — plus the source
 * contract that the old click is no longer the Android path.
 */
const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const JAVA_SRC = read('android/app/src/main/java/com/mkamel/carbook/FileSaver.java');
const ACTIVITY_SRC = read('android/app/src/main/java/com/mkamel/carbook/MainActivity.java');
const MANIFEST_SRC = read('android/app/src/main/AndroidManifest.xml');
const SETTINGS_SRC = read('src/components/tabs/SettingsTab.tsx');
const EXPORT_SRC = read('src/services/exportExcel.ts');

describe('bytesToBase64', () => {
  it('matches Buffer base64 across a chunk boundary', () => {
    // The encoder slices at 32 KiB; a length straddling two boundaries is where a
    // naive offset bug would show up as corrupt file bytes.
    for (const len of [0, 1, 3, 0x8000, 0x8000 + 1, 0x8000 * 2 + 7]) {
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i += 1) bytes[i] = (i * 31 + 7) % 256;
      expect(bytesToBase64(bytes)).toBe(Buffer.from(bytes).toString('base64'));
    }
  });

  it('round-trips a Blob without losing bytes', async () => {
    const text = JSON.stringify({ kind: 'carbook-backup', tables: { vehicles: [{ name: 'كيا', id: 1 }] } });
    const encoded = await blobToBase64(new Blob([text], { type: 'application/json' }));
    expect(Buffer.from(encoded, 'base64').toString('utf8')).toBe(text);
  });
});

describe('classifySave', () => {
  it('treats a dismissed picker as a cancellation, not a failed export', () => {
    const cancelled: FileSaveResult = { saved: false, cancelled: true };
    expect(classifySave(cancelled, null)).toEqual({ outcome: 'cancelled' });
    expect(classifySave(null, null).outcome).toBe('cancelled');
  });

  it('keeps the name the picker actually wrote', () => {
    expect(classifySave({ saved: true, displayName: 'Backup (1).json' }, null)).toEqual({
      outcome: 'saved',
      displayName: 'Backup (1).json',
    });
  });

  it('surfaces the Capacitor rejection message rather than a bare code', () => {
    const report = classifySave(null, { errorMessage: 'no document picker is available' });
    expect(report.outcome).toBe('failed');
    expect(report.message).toBe('no document picker is available');
  });
});

describe('saveBlobNatively', () => {
  const blob = () => new Blob(['{"kind":"carbook-backup"}'], { type: 'application/json' });

  it('returns null without a plugin so callers keep the anchor download on web/iOS', async () => {
    expect(await saveBlobNatively(null, { blob: blob(), fileName: 'a.json' })).toBeNull();
  });

  it('passes the file name, payload and MIME to the plugin', async () => {
    const save = vi.fn().mockResolvedValue({ saved: true, displayName: 'a.json' });
    const plugin: FileSaverPluginRef = { save };
    const report = await saveBlobNatively(plugin, { blob: blob(), fileName: 'a.json', mimeType: 'application/json' });
    expect(report?.outcome).toBe('saved');
    expect(save).toHaveBeenCalledTimes(1);
    const arg = save.mock.calls[0][0];
    expect(arg.fileName).toBe('a.json');
    expect(arg.mimeType).toBe('application/json');
    expect(Buffer.from(arg.base64, 'base64').toString('utf8')).toBe('{"kind":"carbook-backup"}');
  });

  it('reports a rejected call as a failure with its message', async () => {
    const plugin: FileSaverPluginRef = { save: () => Promise.reject(new Error('WRITE_FAILED')) };
    const report = await saveBlobNatively(plugin, { blob: blob(), fileName: 'a.json' });
    expect(report?.outcome).toBe('failed');
    expect(report?.message).toBe('WRITE_FAILED');
  });
});

describe('FileSaver.java', () => {
  it('is registered in the activity so the bundle can reach it', () => {
    expect(ACTIVITY_SRC).toMatch(/registerPlugin\(FileSaver\.class\);/);
    // Registered before super.onCreate, same as ApkUpdater, or the bridge never sees it.
    expect(ACTIVITY_SRC.indexOf('registerPlugin(FileSaver.class);')).toBeLessThan(
      ACTIVITY_SRC.indexOf('super.onCreate(savedInstanceState);'),
    );
  });

  it('asks the Storage Access Framework for a destination', () => {
    expect(JAVA_SRC).toMatch(/@CapacitorPlugin\(name = "FileSaver"\)/);
    expect(JAVA_SRC).toMatch(/Intent\.ACTION_CREATE_DOCUMENT/);
    expect(JAVA_SRC).toMatch(/Intent\.CATEGORY_OPENABLE/);
    expect(JAVA_SRC).toMatch(/Intent\.EXTRA_TITLE/);
    expect(JAVA_SRC).toMatch(/startActivityForResult\(call, intent, "onDocumentPicked"\)/);
    expect(JAVA_SRC).toMatch(/@ActivityCallback/);
  });

  it('needs no storage permission because the picker grants write access to one URI', () => {
    expect(JAVA_SRC).not.toMatch(/WRITE_EXTERNAL_STORAGE|MANAGE_EXTERNAL_STORAGE/);
    expect(MANIFEST_SRC).not.toMatch(/WRITE_EXTERNAL_STORAGE|MANAGE_EXTERNAL_STORAGE/);
  });

  it('writes through the content URI, not a raw path, and only on a worker', () => {
    expect(JAVA_SRC).toMatch(/openOutputStream\(target, "w"\)/);
    expect(JAVA_SRC).toMatch(/Base64\.decode\(base64, Base64\.DEFAULT\)/);
    expect(JAVA_SRC).toMatch(/writeExecutor\.execute/);
    // Resolving back on the main thread is what makes the promise reach the WebView.
    expect(JAVA_SRC).toMatch(/mainHandler\.post\(\(\) -> call\.resolve\(okData\(target, bytes\.length\)\)\)/);
    expect(JAVA_SRC).toMatch(/writeExecutor\.shutdownNow\(\)/);
  });

  it('refuses an empty payload instead of writing a zero-byte backup', () => {
    expect(JAVA_SRC).toMatch(/EMPTY_PAYLOAD/);
    expect(JAVA_SRC).toMatch(/NO_FILE_NAME/);
    // Path separators, reserved characters and control characters must not survive
    // into the suggested name, and a name that sanitises to nothing is rejected.
    expect(JAVA_SRC).toMatch(/raw\.replaceAll\(/);
    expect(JAVA_SRC).toContain('\\\\p{Cntrl}');
    expect(JAVA_SRC).toMatch(/if \(name\.isEmpty\(\) \|\| name\.equals\("\."\)\) return null;/);
  });
});

describe('call sites no longer rely on a WebView download', () => {
  it('the backup export hands the document to the saver', () => {
    expect(SETTINGS_SRC).toMatch(/const saver = useFileSaver\(\);/);
    expect(SETTINGS_SRC).toMatch(
      /saver\.save\(\{ blob, fileName, mimeType: 'application\/json' \}\)/,
    );
    expect(SETTINGS_SRC).toMatch(/carbook-backup-\$\{stamp\}\.json/);
    expect(SETTINGS_SRC).not.toMatch(/URL\.createObjectURL/);
    expect(SETTINGS_SRC).toMatch(/setBackupMsg\(t\('set_backup_saved', \{ name:/);
  });

  it('the workbook exports take an optional sink and keep xlsx.writeFile for web', () => {
    expect(EXPORT_SRC).toMatch(/if \(!deliver\) \{\n    xlsx\.writeFile\(wb, filename\);/);
    expect(EXPORT_SRC).toMatch(/type: 'array'/);
    expect(EXPORT_SRC).toMatch(/new Blob\(\[buffer as ArrayBuffer\], \{ type: XLSX_MIME \}\)/);
    for (const fn of ['exportVehicleDossierToExcel', 'exportMaintenanceToExcel', 'exportFuelToExcel']) {
      const body = EXPORT_SRC.slice(EXPORT_SRC.indexOf(`export async function ${fn}`));
      expect(body.slice(0, 400), fn).toMatch(/deliver\?: WorkbookDeliver/);
      expect(body, fn).toMatch(/await emitWorkbook\(xlsx, wb, filename, deliver\)/);
    }
  });

  it.each(['FuelTab', 'MaintenanceTab', 'ReportsTab'])('%s passes the native sink', (tab) => {
    const src = read(`src/components/tabs/${tab}.tsx`);
    expect(src).toMatch(/const saver = useFileSaver\(\);/);
    expect(src).toMatch(/saver\.deliverWorkbook\)/);
  });
});

describe('save reporting is translatable', () => {
  it.each(['file_saved', 'file_save_failed', 'set_backup_saved', 'set_backup_cancelled', 'set_backup_save_failed'])(
    '%s resolves in Arabic, English and Polish',
    (key) => {
      for (const lang of ['ar', 'en', 'pl']) {
        const out = translate(DICTIONARIES, lang, key, { name: 'carbook-backup-2026-11-30.json', count: 3 });
        expect(out, `${key}/${lang}`).not.toBe(key);
        expect(out, `${key}/${lang}`).not.toBe('');
      }
    },
  );

  it('names the file the user actually got', () => {
    const out = translate(DICTIONARIES, 'ar', 'file_saved', { name: 'backup.json' });
    expect(out).toContain('backup.json');
    expect(out).not.toContain('{name}');
  });

  it('declares the workbook MIME once, in the service', () => {
    expect(XLSX_MIME).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  });
});
