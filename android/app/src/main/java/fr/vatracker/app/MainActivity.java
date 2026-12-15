package fr.vatracker.app;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.TextView;
import android.window.OnBackInvokedDispatcher;

import org.json.JSONObject;

/** The extension's popup, full screen. */
public class MainActivity extends Activity implements Bridge.Host {
    /** The screen in front, for sheets opened from the background page (Bridge.open). */
    static MainActivity visible;

    private static final int FILE = 4202;
    private static final int VIDEO = 4203;
    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private String pendingNotif;
    private boolean loaded;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        if (!Web.supported()) {
            TextView t = new TextView(this);
            t.setPadding(48, 200, 48, 48);
            t.setText("Mets à jour « Android System WebView » (Play Store) pour utiliser VA Tracker.");
            setContentView(t);
            return;
        }
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.bg));
        // The status bar (time, notifications) and the navigation bar stay visible, see-through:
        // the page goes under them and keeps its content out of them (safeArea, mobile.css).
        // In a frame made smaller by the keyboard (a WebView's own padding only shifts the
        // page: the keyboard would hide its bottom, the conversation's input).
        android.widget.FrameLayout root = new android.widget.FrameLayout(this);
        root.setBackgroundColor(getColor(R.color.bg));
        root.addView(web, new android.widget.FrameLayout.LayoutParams(-1, -1));
        root.setOnApplyWindowInsetsListener((view, in) -> {
            android.graphics.Insets bars = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            int ime = in.getInsets(WindowInsets.Type.ime()).bottom;
            view.setPadding(bars.left, 0, bars.right, ime);
            float d = getResources().getDisplayMetrics().density;
            safeTop = Math.round(bars.top / d);
            safeBottom = Math.round(Math.max(0, bars.bottom - ime) / d); // the keyboard covers the bar
            safeArea();
            return WindowInsets.CONSUMED;
        });
        setContentView(root);
        Web.app(this, web, new Bridge(this, true, this));
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest req) {
                return Web.intercept(MainActivity.this, req);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                String url = req.getUrl().toString();
                if (url.startsWith(Web.APP_ORIGIN)) return false;
                Bridge.open(MainActivity.this, url); // links of the popup (target=_blank)
                return true;
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                loaded = true;
                safeArea();
                deliverNotif();
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                try {
                    startActivityForResult(params.createIntent(), FILE);
                } catch (Exception e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });
        web.loadUrl(Web.APP_URL + "popup.html");
        pendingNotif = getIntent().getStringExtra(Notifs.EXTRA);

        if (Build.VERSION.SDK_INT >= 33)
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);

        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1);
        }
    }

    /**
     * Full screen (the episode player, BrowserActivity): no status bar nor navigation bar; a
     * swipe from the edge shows them for a moment.
     */
    static void immersive(Activity a) {
        android.view.WindowInsetsController c = a.getWindow().getInsetsController();
        if (c == null) return;
        c.hide(WindowInsets.Type.systemBars());
        c.setSystemBarsBehavior(android.view.WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
    }

    private int safeTop, safeBottom; // heights of the bars, in CSS pixels

    /** The bars' heights for the page (mobile.css --sat, --sab). */
    private void safeArea() {
        if (web == null) return;
        web.evaluateJavascript("document.documentElement.style.setProperty('--sat','" + safeTop + "px');"
                + "document.documentElement.style.setProperty('--sab','" + safeBottom + "px')", null);
    }

    /** Keep the page out of the bars when shown, and of the camera notch. */
    static void insets(View v) {
        v.setOnApplyWindowInsetsListener((view, in) -> {
            android.graphics.Insets bars = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return WindowInsets.CONSUMED;
        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        pendingNotif = intent.getStringExtra(Notifs.EXTRA);
        deliverNotif();
    }

    // Notification tapped: background.js's onClicked opens the episode
    private void deliverNotif() {
        if (pendingNotif == null || !loaded || web == null) return;
        String js = "window.chrome && window.chrome.storage && (vaEnsureBackground(), VAApp.onmessage({data: "
                + JSONObject.quote("{\"event\":\"notifClick\",\"notif\":" + JSONObject.quote(pendingNotif) + "}") + "}))";
        pendingNotif = null;
        web.evaluateJavascript(js, null);
    }

    @Override
    public void token(boolean interactive, String account, Auth.Callback cb) {
        Auth.get(this, this, account, interactive, cb);
    }

    @Override
    public void idToken(String clientId, String nonce, Auth.Callback cb) {
        Auth.idToken(this, clientId, nonce, cb);
    }

    private java.util.function.Consumer<Boolean> videoCb;

    @Override
    public void videoAccess(java.util.function.Consumer<Boolean> cb) {
        runOnUiThread(() -> {
            String perm = Build.VERSION.SDK_INT >= 33 ? Manifest.permission.READ_MEDIA_VIDEO : Manifest.permission.READ_EXTERNAL_STORAGE;
            if (checkSelfPermission(perm) == PackageManager.PERMISSION_GRANTED) {
                cb.accept(true);
                return;
            }
            videoCb = cb;
            requestPermissions(new String[]{perm}, VIDEO);
        });
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] perms, int[] results) {
        super.onRequestPermissionsResult(request, perms, results);
        if (request == VIDEO && videoCb != null) {
            videoCb.accept(results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED);
            videoCb = null;
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == Auth.REQUEST) Auth.onResult(this, result, data);
        if (request == FILE && fileCallback != null) {
            fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
            fileCallback = null;
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        back(); // Android 12 and older
    }

    // Back: close what's open in the page, then back to the list, then leave
    private void back() {
        if (web == null) {
            finish();
            return;
        }
        web.evaluateJavascript("typeof vaBack === 'function' && vaBack()", r -> {
            if (!"true".equals(r)) finish();
        });
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (visible == this) visible = null;
    }

    @Override
    protected void onResume() {
        super.onResume();
        visible = this;
        Updater.inApp(this);
        // Back from voiranime: show the new progress
        if (web != null && loaded) web.evaluateJavascript("typeof renderHome === 'function' && tab !== 'calendar' && document.getElementById('home') && !document.getElementById('home').hidden && renderHome()", null);
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            Store.forget(web);
            web.destroy();
        }
        super.onDestroy();
    }
}
