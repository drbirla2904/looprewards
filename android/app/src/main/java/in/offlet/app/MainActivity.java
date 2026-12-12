package in.offlet.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.widget.Toast;

import java.util.Collections;

import androidx.browser.customtabs.CustomTabColorSchemeParams;
import androidx.browser.customtabs.CustomTabsCallback;
import androidx.browser.customtabs.CustomTabsClient;
import androidx.browser.customtabs.CustomTabsServiceConnection;
import androidx.browser.customtabs.CustomTabsSession;
import androidx.browser.customtabs.CustomTabsIntent;
import androidx.browser.trusted.TrustedWebActivityIntentBuilder;

public final class MainActivity extends Activity {
    private static final Uri START_URL = Uri.parse("https://offlet.in/app/");
    private static final String HOST = "offlet.in";
    private static final int BRAND_COLOR = Color.rgb(94, 53, 177);
    private static final String CHROME_PACKAGE = "com.android.chrome";

    private boolean serviceBound;
    private boolean launchStarted;
    private String browserPackage;
    private Uri launchUri = START_URL;

    private final CustomTabsServiceConnection serviceConnection = new CustomTabsServiceConnection() {
        @Override
        public void onCustomTabsServiceConnected(android.content.ComponentName name, CustomTabsClient client) {
            client.warmup(0L);
            CustomTabsSession session = client.newSession(new CustomTabsCallback());
            if (session == null) {
                openBrowserFallback();
                return;
            }

            try {
                new TrustedWebActivityIntentBuilder(launchUri)
                        .setDefaultColorSchemeParams(
                                new CustomTabColorSchemeParams.Builder().setToolbarColor(BRAND_COLOR).build())
                        .build(session)
                        .launchTrustedWebActivity(MainActivity.this);
                launchStarted = true;
                finish();
            } catch (ActivityNotFoundException exception) {
                openBrowserFallback();
            }
        }

        @Override
        public void onServiceDisconnected(android.content.ComponentName name) {
            if (!launchStarted) {
                openBrowserFallback();
            }
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        launchUri = resolveLaunchUri(getIntent());
        browserPackage = CustomTabsClient.getPackageName(this, Collections.singletonList(CHROME_PACKAGE));
        if (browserPackage == null) {
            browserPackage = CustomTabsClient.getPackageName(this, null);
        }
        if (browserPackage == null) {
            openBrowserFallback();
            return;
        }

        serviceBound = CustomTabsClient.bindCustomTabsService(this, browserPackage, serviceConnection);
        if (!serviceBound) {
            openBrowserFallback();
        }
    }

    /**
     * Opens the tapped offlet.in link (shop QR codes, reward links, shortcuts) inside the app. Only https links on our own
     * host under /app or /b/ are accepted, anything else falls back to the home screen, so another app cannot use this
     * activity to open arbitrary sites.
     */
    private static Uri resolveLaunchUri(Intent intent) {
        Uri data = intent == null ? null : intent.getData();
        if (data == null || !"https".equals(data.getScheme())) {
            return START_URL;
        }
        String host = data.getHost();
        String path = data.getPath() == null ? "" : data.getPath();
        boolean ownHost = HOST.equals(host) || ("www." + HOST).equals(host);
        boolean allowedPath = path.equals("/app") || path.startsWith("/app/") || path.startsWith("/b/");
        return ownHost && allowedPath ? data : START_URL;
    }

    private void openBrowserFallback() {
        if (launchStarted) {
            return;
        }
        launchStarted = true;
        if (browserPackage == null) {
            // No browser can open the site; a generic VIEW intent would only loop back into this app.
            Toast.makeText(this, "Install a web browser to open OFFLet.", Toast.LENGTH_LONG).show();
            return;
        }
        try {
            CustomTabsIntent customTabsIntent = new CustomTabsIntent.Builder()
                    .setShowTitle(true)
                    .setToolbarColor(BRAND_COLOR)
                    .build();
            if (browserPackage != null) {
                customTabsIntent.intent.setPackage(browserPackage);
            }
            customTabsIntent.launchUrl(this, launchUri);
            finish();
        } catch (ActivityNotFoundException exception) {
            try {
                // Never a bare VIEW intent here: this app also handles offlet.in links and would open itself again.
                if (browserPackage == null) {
                    throw new ActivityNotFoundException();
                }
                Intent view = new Intent(Intent.ACTION_VIEW, launchUri);
                view.setPackage(browserPackage);
                startActivity(view);
                finish();
            } catch (ActivityNotFoundException noBrowser) {
                Toast.makeText(this, "Install a web browser to open OFFLet.", Toast.LENGTH_LONG).show();
            }
        }
    }

    @Override
    protected void onDestroy() {
        if (serviceBound) {
            unbindService(serviceConnection);
            serviceBound = false;
        }
        super.onDestroy();
    }
}
