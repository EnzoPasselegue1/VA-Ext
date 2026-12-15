package fr.vatracker.app;

import android.app.Activity;
import android.content.pm.ActivityInfo;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Message;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import androidx.webkit.WebViewCompat;

/**
 * voiranime in the app, with the extension's scripts (progress, skip button, marking).
 * Pop-ups and redirections to other sites are blocked; videos go full screen in landscape.
 */
public class BrowserActivity extends Activity {
    private WebView web;
    private FrameLayout root;
    private View fullscreen;
    private WebChromeClient.CustomViewCallback fullscreenDone;
    private long lastBlockedToast;
    private Caster caster;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        root = new FrameLayout(this);
        root.setBackgroundColor(getColor(R.color.bg));
        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        MainActivity.insets(root);
        setContentView(root);
        MainActivity.immersive(this);

        Web.voiranime(this, web, new Bridge(this, false, null));
        web.getSettings().setSupportMultipleWindows(true); // window.open → onCreateWindow → blocked
        web.getSettings().setJavaScriptCanOpenWindowsAutomatically(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true); // players in iframes

        // Screen kept on while a video plays: the players (Web.playerScript) post { vaWake } to
        // the voiranime page, which passes it on here.
        WebViewCompat.addWebMessageListener(web, "VAWake", Web.VOIRANIME_ORIGINS,
                (view, message, origin, isMainFrame, reply) -> {
                    if (isMainFrame) runOnUiThread(() -> keepScreenOn("true".equals(message.getData())));
                });
        // Chromecast: the players post { vaCast } (their video address) the same way
        caster = new Caster(this, web, root);
        WebViewCompat.addWebMessageListener(web, "VACast", Web.VOIRANIME_ORIGINS,
                (view, message, origin, isMainFrame, reply) -> {
                    if (isMainFrame) runOnUiThread(() -> caster.onMedia(message.getData()));
                });
        WebViewCompat.addDocumentStartJavaScript(web,
                "if (window.top === window && typeof VAWake !== 'undefined') window.addEventListener('message', (e) => {"
                        + " if (!e.data) return;"
                        + " if (typeof e.data.vaWake === 'boolean') VAWake.postMessage(String(e.data.vaWake));"
                        + " if (e.data.vaCast && typeof VACast !== 'undefined') VACast.postMessage(JSON.stringify(e.data.vaCast)); });",
                Web.VOIRANIME_ORIGINS);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageStarted(WebView v, String url, Bitmap favicon) {
                keepScreenOn(false); // new page: no video playing yet
                caster.onPage();
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                if (!req.isForMainFrame()) return false; // players' own navigation
                String url = req.getUrl().toString();
                if (url.matches(Bridge.VOIRANIME)) return false;
                blocked(); // ads redirecting the whole page
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onCreateWindow(WebView v, boolean dialog, boolean userGesture, Message resultMsg) {
                blocked(); // pop-up / new tab ads
                return false;
            }

            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                enterFullscreen(view, callback);
            }

            @Override
            public void onHideCustomView() {
                exitFullscreen();
            }
        });

        Uri data = getIntent().getData();
        web.loadUrl(data != null ? data.toString() : "https://voiranime.cx/");

        if (Build.VERSION.SDK_INT >= 33)
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) MainActivity.immersive(this);
    }

    // Phone turned sideways (video watched in landscape): no Cast button over the picture
    @Override
    public void onConfigurationChanged(android.content.res.Configuration config) {
        super.onConfigurationChanged(config);
        caster.setFullscreen(fullscreen != null || config.orientation == android.content.res.Configuration.ORIENTATION_LANDSCAPE);
    }

    private void blocked() {
        long now = System.currentTimeMillis();
        if (now - lastBlockedToast < 4000) return;
        lastBlockedToast = now;
        Toast.makeText(this, "Pub bloquée", Toast.LENGTH_SHORT).show();
    }

    private void keepScreenOn(boolean on) {
        if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    // ---- Full screen video ----

    private void enterFullscreen(View view, WebChromeClient.CustomViewCallback callback) {
        if (fullscreen != null) {
            callback.onCustomViewHidden();
            return;
        }
        fullscreen = view;
        fullscreenDone = callback;
        root.setPadding(0, 0, 0, 0);
        root.addView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        web.setVisibility(View.GONE);
        caster.setFullscreen(true);
        WindowInsetsController c = getWindow().getInsetsController();
        if (c != null) {
            c.hide(WindowInsets.Type.systemBars());
            c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        }
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
    }

    private void exitFullscreen() {
        if (fullscreen == null) return;
        root.removeView(fullscreen);
        fullscreen = null;
        web.setVisibility(View.VISIBLE);
        caster.setFullscreen(getResources().getConfiguration().orientation == android.content.res.Configuration.ORIENTATION_LANDSCAPE);
        MainActivity.immersive(this);
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        root.requestApplyInsets();
        if (fullscreenDone != null) fullscreenDone.onCustomViewHidden();
        fullscreenDone = null;
    }

    // ---- Back ----

    private void back() {
        if (fullscreen != null) exitFullscreen();
        else if (web.canGoBack()) web.goBack();
        else finish();
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        back(); // Android 12 and older
    }

    @Override
    protected void onResume() {
        super.onResume();
        caster.start();
    }

    @Override
    protected void onPause() {
        super.onPause();
        caster.stop();
        CookieManager.getInstance().flush();
    }

    @Override
    protected void onDestroy() {
        Store.forget(web);
        web.destroy();
        super.onDestroy();
    }
}
