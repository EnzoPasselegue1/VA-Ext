package fr.vatracker.app;

import android.annotation.SuppressLint;
import android.content.Context;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;

import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.Set;

/**
 * WebView setup shared by the screens and the background worker, and the scripts injected
 * at document start (the extension's files, read from the assets, see app/build.gradle).
 */
final class Web {
    static final String APP_ORIGIN = "https://appassets.androidplatform.net";
    static final String APP_URL = APP_ORIGIN + "/assets/";
    static final Set<String> VOIRANIME_ORIGINS = Set.of("https://voiranime.cx", "https://*.voiranime.cx");

    private static String appScript, pageScript, playerScript;
    private static WebViewAssetLoader loader;

    private Web() {}

    static boolean supported() {
        return WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
                && WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT);
    }

    @SuppressLint("SetJavaScriptEnabled")
    static void settings(WebView w) {
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
    }

    /** The app's own pages (popup, background): served from the assets, full bridge. */
    static void app(Context ctx, WebView w, Bridge bridge) {
        settings(w);
        WebViewCompat.addWebMessageListener(w, "VAApp", Collections.singleton(APP_ORIGIN), bridge);
        WebViewCompat.addDocumentStartJavaScript(w, appScript(ctx), Collections.singleton(APP_ORIGIN));
    }

    /** voiranime: page scripts (storage only) and the player script in every frame. */
    static void voiranime(Context ctx, WebView w, Bridge bridge) {
        settings(w);
        WebViewCompat.addWebMessageListener(w, "VAPage", VOIRANIME_ORIGINS, bridge);
        WebViewCompat.addDocumentStartJavaScript(w, pageScript(ctx), VOIRANIME_ORIGINS);
        WebViewCompat.addDocumentStartJavaScript(w, playerScript(ctx), Collections.singleton("*"));
    }

    static WebResourceResponse intercept(Context ctx, WebResourceRequest req) {
        if (loader == null) {
            loader = new WebViewAssetLoader.Builder()
                    .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(ctx.getApplicationContext()))
                    .build();
        }
        return loader.shouldInterceptRequest(req.getUrl());
    }

    // ---- Injected scripts ----

    /**
     * App pages: chrome.* (shim), the phone layout, and background.js + cloud.js wrapped in a
     * function started on first need (vaEnsureBackground in shim.js).
     */
    static synchronized String appScript(Context ctx) {
        if (appScript == null) {
            String css = asset(ctx, "android/mobile.css").replace("\\", "\\\\").replace("`", "\\`");
            appScript = asset(ctx, "android/shim.js")
                    + "\nObject.defineProperty(window, 'chrome', { value: vaChrome(VAApp, true), configurable: true });"
                    + "\n(() => { const s = document.createElement('style'); s.textContent = `" + css + "`;"
                    + " (document.head || document.documentElement).appendChild(s); })();"
                    + "\nfunction vaBackgroundInit() { const importScripts = () => {};\n"
                    + asset(ctx, "cloud.js") + "\n" + asset(ctx, "background.js")
                    + "\nreturn { check, sync: () => CLOUD.sync(), social }; }"
                    + "\n" + asset(ctx, "android/files.js") + "\n" + asset(ctx, "android/mobile.js")
                    + "\ndocument.addEventListener('DOMContentLoaded', () => { if (!location.pathname.endsWith('popup.html')) return;"
                    + " vaEnsureBackground(); try { vaMobile(); } catch (e) { console.error('vaMobile', e); } });";
        }
        return appScript;
    }

    /** voiranime anime pages: the extension's content scripts, in their own scope. */
    static synchronized String pageScript(Context ctx) {
        if (pageScript == null) {
            pageScript = "(() => {\n"
                    + "if (window.top !== window || !location.pathname.startsWith('/anime/') || typeof VAPage === 'undefined') return;\n"
                    + asset(ctx, "android/shim.js")
                    + "\nconst chrome = vaChrome(VAPage, false);\n"
                    + "const run = () => {\n"
                    + asset(ctx, "icons.js") + "\n" + asset(ctx, "storage.js") + "\n" + asset(ctx, "achievements.js")
                    + "\n" + asset(ctx, "skip.js") + "\n" + asset(ctx, "content.js")
                    + "\n};\nif (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();\n})();";
        }
        return pageScript;
    }

    /** Every frame (the video players are on other sites): player.js, in its own scope. */
    static synchronized String playerScript(Context ctx) {
        if (playerScript == null) {
            playerScript = "(() => {\n"
                    // At once (document start): the players' full screen / play hooks of autoplay
                    + asset(ctx, "player-main.js")
                    + "\nconst run = () => {\n"
                    + asset(ctx, "icons.js") + "\n" + asset(ctx, "player.js")
                    + "\n};\nif (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();\n"
                    // Tell the voiranime page when a video plays or stops, to keep the screen on (BrowserActivity).
                    + "const wake = (playing) => (e) => { if (e.target instanceof HTMLVideoElement) window.top.postMessage({ vaWake: playing }, '*'); };\n"
                    + "document.addEventListener('playing', wake(true), true);\n"
                    + "for (const t of ['pause', 'ended', 'emptied']) document.addEventListener(t, wake(false), true);\n"
                    // Chromecast (Caster.java): the episode's address (JW Player's HLS list, or the
                    // <video> file), and where it is; and pause when the TV takes over.
                    + "const castInfo = () => { const x = document.querySelector('video'); if (!x) return;"
                    + " let url = null, type = null;"
                    + " try { if (window.jwplayer) { const it = jwplayer().getPlaylistItem(); url = it.file; type = it.type || null; } } catch (e) {}"
                    + " if (!url && /^https?:/.test(x.currentSrc || '')) url = x.currentSrc;"
                    + " if (!url || (x.duration && x.duration < 300)) return;"
                    + " window.top.postMessage({ vaCast: { url: new URL(url, location.href).href, type, time: x.currentTime || 0 } }, '*'); };\n"
                    + "for (const t of ['playing', 'pause', 'seeked']) document.addEventListener(t, (e) => { if (e.target instanceof HTMLVideoElement) castInfo(); }, true);\n"
                    + "window.addEventListener('message', (e) => { if (e.data && e.data.vaCastPause) {"
                    + " try { if (window.jwplayer) jwplayer().pause(true); } catch (_) {} const x = document.querySelector('video'); if (x) x.pause(); } });\n"
                    + "})();";
        }
        return playerScript;
    }

    static String asset(Context ctx, String name) {
        try (InputStream in = ctx.getAssets().open(name)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] b = new byte[16384];
            for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
            return out.toString(StandardCharsets.UTF_8.name());
        } catch (Exception e) {
            throw new RuntimeException("asset " + name, e);
        }
    }
}
