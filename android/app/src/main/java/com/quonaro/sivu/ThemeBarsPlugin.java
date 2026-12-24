package com.quonaro.sivu;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.view.View;
import android.view.Window;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Applies the web theme to the Android system bars: icon contrast, the native
 * window background behind the edge-to-edge WebView and a SharedPreferences
 * mirror so the next launch can restore the same chrome before the first JS runs.
 */
@CapacitorPlugin(name = "ThemeBars")
public class ThemeBarsPlugin extends Plugin {

    private static final String PREFS = "sivu_theme";
    private static final String KEY_BG = "background";
    private static final String KEY_DARK = "dark";
    private static final String DEFAULT_BG = "#fdfaf4";

    @PluginMethod
    public void setTheme(PluginCall call) {
        final String background = call.getString("background", DEFAULT_BG);
        final boolean dark = Boolean.TRUE.equals(call.getBoolean("dark", false));
        final Boolean navigationDarkValue = call.getBoolean("navigationDark", dark);
        final boolean navigationDark = navigationDarkValue == null ? dark : navigationDarkValue;
        final boolean persist = Boolean.TRUE.equals(call.getBoolean("persist", true));
        final Activity activity = getActivity();
        if (activity == null) {
            call.reject("No active activity");
            return;
        }
        if (persist) {
            save(getContext(), background, dark);
        }
        activity.runOnUiThread(() -> {
            apply(activity, background, dark, navigationDark);
            call.resolve();
        });
    }

    /** Restores the last web theme; safe to call from Activity lifecycle hooks. */
    static void applySaved(Activity activity) {
        SharedPreferences prefs = activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String background = prefs.getString(KEY_BG, DEFAULT_BG);
        boolean dark = prefs.getBoolean(KEY_DARK, false);
        apply(activity, background, dark, dark);
    }

    private static void save(Context context, String background, boolean dark) {
        context
            .getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_BG, background)
            .putBoolean(KEY_DARK, dark)
            .apply();
    }

    private static void apply(Activity activity, String background, boolean statusDark, boolean navigationDark) {
        Window window = activity.getWindow();
        View decor = window.getDecorView();
        // The bars themselves stay transparent and show the WebView's themed
        // background through them; content is kept clear by the CSS safe-area
        // padding. The decor colour only covers the frame before the page paints.
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.TRANSPARENT);
        decor.setBackgroundColor(parseColor(background));
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decor);
        controller.setAppearanceLightStatusBars(!statusDark);
        controller.setAppearanceLightNavigationBars(!navigationDark);
    }

    private static int parseColor(String value) {
        try {
            return Color.parseColor(value);
        } catch (IllegalArgumentException error) {
            return Color.parseColor(DEFAULT_BG);
        }
    }
}
