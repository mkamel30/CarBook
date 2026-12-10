package com.mkamel.carbook;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.view.View;
import android.widget.RemoteViews;

import androidx.core.content.ContextCompat;

import org.json.JSONObject;

/**
 * The CarBook home-screen card.
 *
 * It reads ONE JSON document that the WebView pushes through the CarBookWidget
 * plugin (see mobile/src/widget/widgetSync.ts). It cannot read the app's data
 * itself: the rows live in a LokiJS snapshot inside the WebView's localStorage,
 * which no Java code can open, and the widget process has no network session.
 * Every string here is therefore already rendered and localized by the app, so
 * the card cannot disagree with the UI about wording, rounding or which vehicle
 * is shown. The provider only decides visibility and colour.
 *
 * A malformed snapshot degrades to the placeholder instead of throwing: an
 * exception escaping a provider callback takes the launcher down with it.
 */
public class CarBookWidgetProvider extends AppWidgetProvider {

    /** Private to this app's process pair (WebView + provider run in one package). */
    public static final String PREFS = "carbook_widget";
    public static final String KEY_SNAPSHOT = "snapshot";

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] widgetIds) {
        render(context, manager, widgetIds);
    }

    @Override
    public void onEnabled(Context context) {
        // First placement: paint the stored snapshot immediately so the card is
        // never an empty shell while the app is closed.
        renderAll(context);
    }

    /** Repaint every placed instance (called by the plugin after a push). */
    public static void renderAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, CarBookWidgetProvider.class));
        render(context, manager, ids);
    }

    private static void render(Context context, AppWidgetManager manager, int[] widgetIds) {
        if (widgetIds == null || widgetIds.length == 0) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        RemoteViews views = build(context, prefs.getString(KEY_SNAPSHOT, ""));
        for (int id : widgetIds) {
            manager.updateAppWidget(id, views);
        }
    }

    static void writeSnapshot(Context context, String json) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putString(KEY_SNAPSHOT, json).apply();
    }

    private static String text(JSONObject data, String key) {
        Object value = data == null ? null : data.opt(key);
        return value == null || value == JSONObject.NULL ? "" : String.valueOf(value);
    }

    private static void setText(RemoteViews views, int viewId, String value) {
        boolean hasText = value != null && !value.isEmpty();
        views.setTextViewText(viewId, hasText ? value : "");
        views.setViewVisibility(viewId, hasText ? View.VISIBLE : View.GONE);
    }

    /**
     * Build the card. `snapshot` is the raw JSON the app pushed; an empty or
     * unreadable value falls back to the pre-refresh placeholder so the launcher
     * still shows a CarBook card it can restore later.
     */
    static RemoteViews build(Context context, String snapshot) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_carbook);
        views.setOnClickPendingIntent(R.id.widget_root, openAppIntent(context));
        views.setOnClickPendingIntent(R.id.widget_add_fuel, quickAddIntent(context));
        // Hidden until a snapshot with a vehicle arrives: an entry form with no car
        // to attach the fill-up to is a dead end, so the placeholder shows no button.
        views.setViewVisibility(R.id.widget_add_fuel, View.GONE);

        JSONObject data = null;
        if (snapshot != null && !snapshot.isEmpty()) {
            try {
                data = new JSONObject(snapshot);
            } catch (Exception ignored) {
                data = null;
            }
        }

        if (data == null) {
            views.setViewVisibility(R.id.widget_row_header, View.VISIBLE);
            views.setTextViewText(R.id.widget_brand, context.getString(R.string.app_name));
            views.setViewVisibility(R.id.widget_vehicle, View.GONE);
            views.setViewVisibility(R.id.widget_block_due, View.GONE);
            views.setViewVisibility(R.id.widget_block_metrics, View.GONE);
            views.setTextViewText(R.id.widget_empty_note, context.getString(R.string.widget_placeholder));
            views.setViewVisibility(R.id.widget_empty_note, View.VISIBLE);
            views.setTextViewText(R.id.widget_footer, "");
            views.setViewVisibility(R.id.widget_footer, View.GONE);
            return views;
        }

        boolean empty = data.optBoolean("empty", false);
        views.setInt(R.id.widget_root, "setLayoutDirection",
                data.optBoolean("rtl", false) ? View.LAYOUT_DIRECTION_RTL : View.LAYOUT_DIRECTION_LTR);
        views.setTextViewText(R.id.widget_brand, text(data, "brand"));
        setText(views, R.id.widget_vehicle, text(data, "vehicle"));
        views.setViewVisibility(R.id.widget_row_header, View.VISIBLE);

        setText(views, R.id.widget_empty_note, empty ? text(data, "footer") : "");
        setText(views, R.id.widget_footer, empty ? "" : text(data, "footer"));
        views.setViewVisibility(R.id.widget_block_due, empty ? View.GONE : View.VISIBLE);
        views.setViewVisibility(R.id.widget_block_metrics, empty ? View.GONE : View.VISIBLE);
        if (empty) return views;
        // Reached only with a vehicle behind the card, which is what the fuel form needs.
        views.setViewVisibility(R.id.widget_add_fuel, View.VISIBLE);

        setText(views, R.id.widget_due_label, text(data, "dueLabel"));
        setText(views, R.id.widget_due_title, text(data, "dueTitle"));
        setText(views, R.id.widget_due_date, text(data, "dueDate"));
        applyTone(views, context, text(data, "dueTone"), text(data, "dueValue"));

        setText(views, R.id.widget_odo_label, text(data, "odometerLabel"));
        setText(views, R.id.widget_odo_value, text(data, "odometerValue"));
        views.setViewVisibility(R.id.widget_metric_odometer,
                text(data, "odometerValue").isEmpty() ? View.GONE : View.VISIBLE);

        setText(views, R.id.widget_cons_label, text(data, "consumptionLabel"));
        setText(views, R.id.widget_cons_value, text(data, "consumptionValue"));
        views.setViewVisibility(R.id.widget_metric_consumption,
                text(data, "consumptionValue").isEmpty() ? View.GONE : View.VISIBLE);

        setText(views, R.id.widget_fill_label, text(data, "fillLabel"));
        setText(views, R.id.widget_fill_value, text(data, "fillValue"));
        views.setViewVisibility(R.id.widget_metric_fill,
                text(data, "fillValue").isEmpty() ? View.GONE : View.VISIBLE);
        return views;
    }

    /** The status pill: colour carries the urgency, so the text stays short. */
    private static void applyTone(RemoteViews views, Context context, String tone, String value) {
        int background;
        int colorRes;
        switch (tone) {
            case "overdue":
                background = R.drawable.widget_chip_overdue;
                colorRes = R.color.widget_chip_overdue_text;
                break;
            case "due_soon":
                background = R.drawable.widget_chip_due;
                colorRes = R.color.widget_chip_due_text;
                break;
            case "ok":
                background = R.drawable.widget_chip_ok;
                colorRes = R.color.widget_chip_ok_text;
                break;
            default:
                background = R.drawable.widget_chip_none;
                colorRes = R.color.widget_chip_none_text;
                break;
        }
        views.setInt(R.id.widget_due_value, "setBackgroundResource", background);
        views.setTextColor(R.id.widget_due_value, ContextCompat.getColor(context, colorRes));
        setText(views, R.id.widget_due_value, value);
    }

    private static PendingIntent openAppIntent(Context context) {
        Intent intent = new Intent(context, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        // FLAG_IMMUTABLE is mandatory from API 31 and available from 23 (minSdk 24),
        // so it is applied unconditionally: the intent carries no extras to mutate.
        return PendingIntent.getActivity(context, 1001, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /**
     * The header "+": carbook://add-fuel, which MainActivity turns into a reload of
     * the bundled shell with ?action=add-fuel so the app opens the fuel form straight
     * away. Distinct request code from the card-wide intent — identical intents that
     * differ only by data still collide when the code is reused, and the second
     * tap would land on the plain "open the app" behaviour.
     */
    private static PendingIntent quickAddIntent(Context context) {
        Intent intent = new Intent(context, MainActivity.class);
        intent.setData(Uri.parse("carbook://add-fuel"));
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(context, 1002, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
