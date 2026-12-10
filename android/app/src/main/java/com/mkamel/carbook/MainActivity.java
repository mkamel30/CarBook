package com.mkamel.carbook;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    /** Origin the bundled shell is served from; see mobile/capacitor.config.ts. */
    private static final String LOCAL_SHELL = "https://localhost/";
    /** carbook://add-fuel — the home-screen widget's quick-add button. */
    private static final String ADD_FUEL_HOST = "add-fuel";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // App-local plugins must be registered before the bridge is built.
        registerPlugin(ApkUpdater.class);
        registerPlugin(FileSaver.class);
        registerPlugin(CarBookWidget.class);
        // Applies postSplashScreenTheme once the branded splash dismisses.
        SplashScreen.installSplashScreen(this);
        super.onCreate(savedInstanceState);
        handleDeepLink(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        handleDeepLink(intent);
    }

    private void handleDeepLink(Intent intent) {
        if (intent == null) return;
        Uri uri = intent.getData();
        if (uri == null) return;

        String code = null;
        String legacyToken = null;
        if ("carbook".equalsIgnoreCase(uri.getScheme())) {
            if (ADD_FUEL_HOST.equalsIgnoreCase(uri.getHost())) {
                // Widget "+": reload the LOCAL shell with the launch action so the
                // boot code opens the fuel-entry form. Same reason as the OAuth handoff
                // below — loading the server URL would trade the local bearer session
                // for a cookie origin the bundled app cannot use.
                loadInWebView(LOCAL_SHELL + "?action=" + ADD_FUEL_HOST);
                return;
            }
            code = uri.getQueryParameter("code");
            legacyToken = uri.getQueryParameter("token");
        } else if ("https".equalsIgnoreCase(uri.getScheme())
                && uri.getPath() != null && uri.getPath().startsWith("/app-login")) {
            // Verified App Link: the OAuth callback redirected the browser here
            // and Android handed the URL to us instead of rendering the page.
            code = uri.getQueryParameter("code");
        } else {
            return;
        }

        if (code != null && !code.trim().isEmpty()) {
            // The bundled app redeems the single-use code itself
            // (offline/authBridge.ts): reload the LOCAL shell with ?auth_code= so
            // the boot handoff can POST it to /api/auth/token-login and store the
            // bearer. Loading the server URL here instead would drop a
            // server-origin cookie the local origin can never send.
            loadInWebView(LOCAL_SHELL + "?auth_code=" + Uri.encode(code));
            return;
        }

        // Legacy durable ?token= (accepted for ~30 days server-side for old
        // installs): cookie flow via the server origin, as before.
        if (legacyToken != null && !legacyToken.trim().isEmpty()) {
            String serverUrl = getString(R.string.server_url).replaceAll("/+$", "");
            loadInWebView(serverUrl + "/api/auth/token-login?token=" + Uri.encode(legacyToken));
        }
    }

    private void loadInWebView(String url) {
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().post(() -> {
                getBridge().getWebView().loadUrl(url);
            });
        }
    }
}

