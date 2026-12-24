package com.quonaro.sivu;

import android.content.res.Configuration;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;
import java.util.Locale;

public class MainActivity extends BridgeActivity {

    // Latest safe area insets in dp, injected into the WebView as CSS variables.
    private float safeTop = 0f;
    private float safeRight = 0f;
    private float safeBottom = 0f;
    private float safeLeft = 0f;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(ThemeBarsPlugin.class);
        registerPlugin(ApkInstallerPlugin.class);
        super.onCreate(savedInstanceState);
        // Edge-to-edge on every Android version: the WebView paints under the
        // status and navigation bars so the app background matches them.
        // Must run after super.onCreate(), which switches to AppTheme.NoActionBar.
        EdgeToEdge.enable(this);
        // Restore the saved theme chrome, then re-apply once Capacitor's own
        // initial SystemBars post (which resets the window background to the
        // static XML colour) has drained from the main looper.
        ThemeBarsPlugin.applySaved(this);
        getWindow().getDecorView().post(() -> ThemeBarsPlugin.applySaved(this));

        View decor = getWindow().getDecorView();
        ViewCompat.setOnApplyWindowInsetsListener(decor, (v, insets) -> {
            Insets bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
            );
            Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
            boolean keyboardVisible = insets.isVisible(WindowInsetsCompat.Type.ime());
            float density = getResources().getDisplayMetrics().density;

            // Only the keyboard shrinks the window; system bars are left to CSS.
            v.setPadding(0, 0, 0, keyboardVisible ? ime.bottom : 0);

            safeTop = bars.top / density;
            safeRight = bars.right / density;
            safeBottom = keyboardVisible ? 0f : bars.bottom / density;
            safeLeft = bars.left / density;
            injectSafeArea();

            // Consume system bar insets so the WebView doesn't apply them twice.
            return new WindowInsetsCompat.Builder(insets)
                .setInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout(),
                    Insets.of(0, 0, 0, 0)
                )
                .build();
        });

        getBridge().addWebViewListener(
            new WebViewListener() {
                @Override
                public void onPageCommitVisible(WebView view, String url) {
                    super.onPageCommitVisible(view, url);
                    // A fresh document loses the inline style set before load.
                    injectSafeArea();
                }
            }
        );
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        // Capacitor's SystemBars re-applies its configured style on config
        // changes; restore the theme actually chosen in the web settings.
        ThemeBarsPlugin.applySaved(this);
    }

    private void injectSafeArea() {
        WebView webView = getBridge() == null ? null : getBridge().getWebView();
        if (webView == null) {
            return;
        }
        String script = String.format(
            Locale.US,
            "try{document.documentElement.style.setProperty('--safe-area-inset-top','%.0fpx');" +
            "document.documentElement.style.setProperty('--safe-area-inset-right','%.0fpx');" +
            "document.documentElement.style.setProperty('--safe-area-inset-bottom','%.0fpx');" +
            "document.documentElement.style.setProperty('--safe-area-inset-left','%.0fpx');}catch(e){}",
            safeTop,
            safeRight,
            safeBottom,
            safeLeft
        );
        webView.evaluateJavascript(script, null);
    }
}
