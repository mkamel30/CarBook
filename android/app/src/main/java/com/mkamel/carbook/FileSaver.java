package com.mkamel.carbook;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.provider.OpenableColumns;
import android.util.Base64;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.OutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Saves app-generated files (the backup document, an Excel export) into a folder
 * the user picks.
 *
 * Why native: the web export is URL.createObjectURL(blob) + <a download> + click().
 * Capacitor's BridgeWebChromeClient implements onShowFileChooser, so file UPLOAD
 * works, but nothing in the framework installs a WebView DownloadListener — the
 * download click is dropped silently. On the phone the Export/Backup button looked
 * like it did nothing. ACTION_CREATE_DOCUMENT needs no runtime permission (API 19+),
 * and it lands the file somewhere the user can actually find and copy off.
 */
@CapacitorPlugin(name = "FileSaver")
public class FileSaver extends Plugin {

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService writeExecutor = Executors.newSingleThreadExecutor();

    @PluginMethod
    public void save(PluginCall call) {
        String fileName = safeFileName(call.getString("fileName"));
        String base64 = call.getString("base64");
        if (fileName == null) {
            call.reject("fileName is required", "NO_FILE_NAME");
            return;
        }
        if (base64 == null || base64.isEmpty()) {
            call.reject("base64 payload is empty", "EMPTY_PAYLOAD");
            return;
        }

        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(call.getString("mimeType", "application/octet-stream"));
        intent.putExtra(Intent.EXTRA_TITLE, fileName);
        try {
            startActivityForResult(call, intent, "onDocumentPicked");
        } catch (ActivityNotFoundException e) {
            call.reject("no document picker is available on this device", "NO_PICKER", e);
        }
    }

    @ActivityCallback
    private void onDocumentPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;

        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            // Cancelling the picker is a normal outcome, not a failure to toast.
            JSObject cancelled = new JSObject();
            cancelled.put("saved", false);
            cancelled.put("cancelled", true);
            call.resolve(cancelled);
            return;
        }

        final Uri target = data.getData();
        final String base64 = call.getString("base64");
        if (base64 == null || base64.isEmpty()) {
            call.reject("the payload was lost before the destination was chosen", "EMPTY_PAYLOAD");
            return;
        }

        writeExecutor.execute(() -> {
            final byte[] bytes;
            try {
                bytes = Base64.decode(base64, Base64.DEFAULT);
            } catch (IllegalArgumentException e) {
                mainHandler.post(() -> call.reject("payload is not valid base64", "BAD_BASE64"));
                return;
            }
            try (OutputStream out = getContext().getContentResolver().openOutputStream(target, "w")) {
                if (out == null) {
                    mainHandler.post(() -> call.reject("the chosen file is not writable", "NOT_WRITABLE"));
                    return;
                }
                out.write(bytes);
                out.flush();
            } catch (Exception e) {
                mainHandler.post(() -> call.reject(
                        "could not write the file: " + (e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage()),
                        "WRITE_FAILED"));
                return;
            }
            mainHandler.post(() -> call.resolve(okData(target, bytes.length)));
        });
    }

    private JSObject okData(Uri uri, int bytes) {
        JSObject data = new JSObject();
        data.put("saved", true);
        data.put("cancelled", false);
        data.put("uri", uri.toString());
        data.put("bytes", bytes);
        data.put("displayName", displayName(uri));
        return data;
    }

    /** The picker can rename the file, so report what was really written. */
    private String displayName(Uri uri) {
        try (Cursor cursor = getContext().getContentResolver().query(uri,
                new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (index >= 0) return cursor.getString(index);
            }
        } catch (Exception ignored) {
            // Fall through: the name is cosmetic, the write already succeeded.
        }
        return uri.getLastPathSegment();
    }

    /** Rejects path separators and control characters; keeps a usable name. */
    private static String safeFileName(String raw) {
        if (raw == null) return null;
        String name = raw.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_").trim();
        if (name.isEmpty() || name.equals(".")) return null;
        return name.length() > 128 ? name.substring(0, 128) : name;
    }

    @Override
    protected void handleOnDestroy() {
        writeExecutor.shutdownNow();
        super.handleOnDestroy();
    }
}
