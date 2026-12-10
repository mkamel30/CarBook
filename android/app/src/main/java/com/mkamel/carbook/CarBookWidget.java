package com.mkamel.carbook;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Hands the home-screen widget the document the app has already rendered.
 *
 * The WebView owns the only copy of the data (a LokiJS snapshot in its own
 * localStorage) and the widget runs in the launcher's process, so the shell
 * pushes: mobile/src/widget/widgetSync.ts builds the JSON, this plugin persists
 * it in SharedPreferences (survives a reboot and a launcher restart), and
 * CarBookWidgetProvider repaints every placed card. Storing the document rather
 * than passing it straight through means a widget placed while the app is closed
 * still shows the last known state instead of a blank card.
 */
@CapacitorPlugin(name = "CarBookWidget")
public class CarBookWidget extends Plugin {

    @PluginMethod
    public void update(PluginCall call) {
        JSObject snapshot = call.getData();
        // `v` is the schema marker the model always sets; without it the caller
        // sent an empty object, which would blank the card rather than update it.
        if (snapshot == null || snapshot.opt("v") == null) {
            call.reject("widget_snapshot_required");
            return;
        }
        String json = snapshot.toString();
        if (json == null || json.length() < 3) {
            call.reject("widget_snapshot_unserializable");
            return;
        }
        try {
            CarBookWidgetProvider.writeSnapshot(getContext(), json);
            CarBookWidgetProvider.renderAll(getContext());
        } catch (Exception err) {
            // A launcher that is not accepting updates is not an app failure:
            // report it, keep the stored snapshot for the next repaint.
            call.reject("widget_render_failed: " + err.getMessage());
            return;
        }
        JSObject result = new JSObject();
        result.put("published", true);
        result.put("bytes", json.length());
        call.resolve(result);
    }
}
