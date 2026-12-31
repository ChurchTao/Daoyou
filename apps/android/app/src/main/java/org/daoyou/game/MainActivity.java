package org.daoyou.game;

import android.os.Bundle;
import android.telephony.TelephonyManager;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.CapConfig;
import java.util.Locale;

public class MainActivity extends BridgeActivity {
    // Pin the WebView origin before the bridge loads. Changing it loses access to
    // the existing session and the updater's local storage.
    private boolean useGlobalSite() {
        var prefs = getSharedPreferences("site", MODE_PRIVATE);
        if (prefs.contains("global")) return prefs.getBoolean("global", false);
        var phone = getSystemService(TelephonyManager.class);
        String country = "";
        try {
            if (phone != null) country = phone.getNetworkCountryIso();
        } catch (UnsupportedOperationException | SecurityException ignored) {
            // Some tablets lack telephony. No phone or location permission is needed.
        }
        if (country == null || country.isEmpty()) country = Locale.getDefault().getCountry();
        boolean global = !country.isEmpty() && !"CN".equalsIgnoreCase(country);
        prefs.edit().putBoolean("global", global).apply();
        return global;
    }

    @Override
    protected void load() {
        if (!getPackageName().endsWith(".local") && useGlobalSite()) {
            config = CapConfig.loadFromAssets(this, "global");
        }
        // Capacitor starts the first navigation inside super.load().
        WebView webView = findViewById(com.getcapacitor.android.R.id.webview);
        var settings = webView.getSettings();
        settings.setUserAgentString(settings.getUserAgentString() + " Daoyou/" + BuildConfig.VERSION_NAME);
        super.load();
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // SystemBars handles visibility. Edge swipes should only reveal the bars temporarily.
        WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView())
            .setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
    }
}
