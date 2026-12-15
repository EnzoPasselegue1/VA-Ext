package fr.vatracker.app;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/**
 * Every 15 min, app open or not: background.js's release check (notifications) and the
 * Google Drive sync, run in an invisible page (assets/android/bg.html).
 */
public class CheckWorker extends Worker {
    public CheckWorker(@NonNull Context ctx, @NonNull WorkerParameters params) {
        super(ctx, params);
    }

    @NonNull
    @Override
    public Result doWork() {
        Context ctx = getApplicationContext();
        if (!Web.supported()) return Result.success();
        CountDownLatch done = new CountDownLatch(1);
        Handler main = new Handler(Looper.getMainLooper());
        WebView[] page = new WebView[1];
        Bridge.onBackgroundDone = done::countDown;
        main.post(() -> {
            WebView w = new WebView(ctx);
            page[0] = w;
            Web.app(ctx, w, new Bridge(ctx, true, (interactive, account, cb) -> Auth.get(ctx, null, account, false, cb)));
            w.setWebViewClient(new WebViewClient() {
                @Override
                public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest req) {
                    return Web.intercept(ctx, req);
                }
            });
            w.loadUrl(Web.APP_URL + "android/bg.html");
        });
        try {
            if (!done.await(3, TimeUnit.MINUTES)) Log.w("VACheck", "timeout");
        } catch (InterruptedException ignored) {
        }
        Bridge.onBackgroundDone = null;
        Updater.background(ctx); // new version of the app (a few times a day)
        main.post(() -> {
            if (page[0] != null) {
                Store.forget(page[0]);
                page[0].destroy();
            }
        });
        return Result.success();
    }
}
