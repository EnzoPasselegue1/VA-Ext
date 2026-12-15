package fr.vatracker.app;

import android.content.ContentValues;
import android.content.Context;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.util.Log;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Java side of shim.js. One instance per page kind:
 * full = the app's own pages (everything), otherwise voiranime pages (storage only).
 */
final class Bridge implements WebViewCompat.WebMessageListener {
    interface Host {
        /** Google access token for Drive (Auth.java), interactive needs an activity. account: the
         *  email signed in with (social.js), null for the default one. */
        void token(boolean interactive, String account, Auth.Callback cb);

        /** Google id_token for the VA Tracker account (Auth.idToken): needs the app on screen. */
        default void idToken(String clientId, String nonce, Auth.Callback cb) {
            cb.error("Connexion possible seulement depuis l'appli ouverte");
        }

        /** Video permission for the VA Tracker folder; true when granted. */
        default void videoAccess(java.util.function.Consumer<Boolean> cb) {
            cb.accept(false);
        }
    }

    static final String VOIRANIME = "^https://([\\w-]+\\.)?voiranime\\.cx/.*";
    private static final ExecutorService net = Executors.newCachedThreadPool();
    private static final Handler main = new Handler(Looper.getMainLooper());
    /** Set by CheckWorker while its page runs. */
    static volatile Runnable onBackgroundDone;

    private final Context ctx;
    private final boolean full;
    private final Host host;

    Bridge(Context ctx, boolean full, Host host) {
        this.ctx = ctx.getApplicationContext();
        this.full = full;
        this.host = host;
    }

    @Override
    public void onPostMessage(@NonNull WebView view, @NonNull WebMessageCompat message, @NonNull Uri sourceOrigin,
                              boolean isMainFrame, @NonNull JavaScriptReplyProxy reply) {
        int id = 0;
        try {
            JSONObject m = new JSONObject(message.getData());
            id = m.optInt("id");
            String cmd = m.getString("cmd");
            JSONObject args = m.optJSONObject("args");
            if (args == null) args = new JSONObject();
            handle(view, cmd, args, new Reply(reply, id));
        } catch (Exception e) {
            Log.w("VABridge", "message", e);
            new Reply(reply, id).error(String.valueOf(e.getMessage()));
        }
    }

    private void handle(WebView view, String cmd, JSONObject args, Reply r) throws Exception {
        switch (cmd) {
            case "hello" -> {
                Store.listen(view, r.proxy);
                r.ok("true");
                return;
            }
            case "get" -> {
                r.ok(Store.get(args.getString("area"), args.isNull("keys") ? null : args.getJSONArray("keys")));
                return;
            }
            case "set" -> {
                Store.set(args.getString("area"), args.getJSONObject("items"));
                r.ok("true");
                return;
            }
            case "remove" -> {
                Store.remove(args.getString("area"), args.getJSONArray("keys"));
                r.ok("true");
                return;
            }
            case "clear" -> {
                Store.clear(args.getString("area"));
                r.ok("true");
                return;
            }
        }
        if (!full) throw new SecurityException("not allowed here: " + cmd);
        switch (cmd) {
            case "notify" -> {
                Notifs.show(ctx, args.getString("id"), args.optString("title"), args.optString("message"));
                r.ok("true");
            }
            case "clearNotif" -> {
                Notifs.clear(ctx, args.getString("id"));
                r.ok("true");
            }
            case "open" -> {
                open(ctx, args.getString("url"));
                r.ok("true");
            }
            case "token" -> host.token(args.optBoolean("interactive"), args.isNull("account") ? null : args.getString("account"), new Auth.Callback() {
                public void ok(String token) {
                    r.ok("{\"token\":" + JSONObject.quote(token) + "}");
                }

                public void error(String msg) {
                    r.error(msg);
                }
            });
            case "idToken" -> host.idToken(args.getString("client"), args.getString("nonce"), new Auth.Callback() {
                public void ok(String token) {
                    r.ok("{\"token\":" + JSONObject.quote(token) + "}");
                }

                public void error(String msg) {
                    r.error(msg);
                }
            });
            case "clearToken" -> {
                Auth.clear(ctx, args.getString("token"));
                r.ok("true");
            }
            case "http" -> http(args.getString("url"), r);
            case "save" -> {
                save(args.getString("name"), args.getString("text"));
                r.ok("true");
            }
            case "localList" -> host.videoAccess(ok -> {
                if (!ok) {
                    r.ok("{\"denied\":true}");
                    return;
                }
                net.execute(() -> {
                    try {
                        LocalFiles.ensureFolder();
                        r.ok("{\"files\":" + LocalFiles.list(ctx) + "}");
                    } catch (Exception e) {
                        r.error("localList: " + e.getMessage());
                    }
                });
            });
            case "localPlay" -> {
                android.content.Intent i = new android.content.Intent(ctx, LocalPlayerActivity.class)
                        .putExtra("uri", args.getString("uri")).putExtra("id", args.getLong("id"))
                        .putExtra("title", args.optString("title")).putExtra("pos", args.optInt("pos"))
                        .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(i);
                r.ok("true");
            }
            case "bgDone" -> {
                Runnable done = onBackgroundDone;
                if (done != null) done.run();
                r.ok("true");
            }
            default -> throw new IllegalArgumentException("unknown " + cmd);
        }
    }

    /** voiranime links open in the app's browser, the others in the phone's. */
    static void open(Context ctx, String url) {
        android.content.Intent i;
        if (url.equals("va:network-settings")) { // Réglages → DNS help (mobile.js)
            i = new android.content.Intent(android.provider.Settings.ACTION_WIRELESS_SETTINGS);
        } else if (url.matches("^https://[\\w.-]+/dwn/[\\w-]+$") && MainActivity.visible != null) {
            // Moon's download page: only its reCAPTCHA is shown, in a sheet (DownloadSheet)
            android.app.Activity act = MainActivity.visible;
            act.runOnUiThread(() -> DownloadSheet.show(act, url));
            return;
        } else if (url.matches(VOIRANIME)) {
            i = new android.content.Intent(ctx, BrowserActivity.class).setData(Uri.parse(url));
        } else {
            i = new android.content.Intent(android.content.Intent.ACTION_VIEW, Uri.parse(url));
        }
        i.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
        ctx.startActivity(i);
    }

    // voiranime pages for background.js / anilist.js (no CORS there)
    private void http(String url, Reply r) {
        if (!url.matches(VOIRANIME)) {
            r.error("http: not voiranime");
            return;
        }
        net.execute(() -> {
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection(Dns.proxy());
                c.setRequestProperty("User-Agent", WebSettings.getDefaultUserAgent(ctx));
                c.setConnectTimeout(15000);
                c.setReadTimeout(20000);
                int status = c.getResponseCode();
                InputStream in = status < 400 ? c.getInputStream() : c.getErrorStream();
                ByteArrayOutputStream buf = new ByteArrayOutputStream();
                if (in != null) {
                    byte[] b = new byte[16384];
                    for (int n; (n = in.read(b)) > 0; ) buf.write(b, 0, n);
                    in.close();
                }
                String body = buf.toString(StandardCharsets.UTF_8.name());
                r.ok("{\"status\":" + status + ",\"body\":" + JSONObject.quote(body) + "}");
            } catch (Exception e) {
                r.error("http: " + e.getMessage());
            }
        });
    }

    // "Exporter": into Downloads
    private void save(String name, String text) throws Exception {
        byte[] data = text.getBytes(StandardCharsets.UTF_8);
        if (Build.VERSION.SDK_INT >= 29) {
            ContentValues v = new ContentValues();
            v.put(MediaStore.Downloads.DISPLAY_NAME, name);
            v.put(MediaStore.Downloads.MIME_TYPE, "application/json");
            v.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
            Uri uri = ctx.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
            try (OutputStream out = ctx.getContentResolver().openOutputStream(uri)) {
                out.write(data);
            }
        } else {
            File f = new File(ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), name);
            try (FileOutputStream out = new FileOutputStream(f)) {
                out.write(data);
            }
        }
        main.post(() -> Toast.makeText(ctx, "Sauvegarde enregistrée dans Téléchargements : " + name, Toast.LENGTH_LONG).show());
    }

    /** Answer to one message, on the UI thread. */
    static final class Reply {
        final JavaScriptReplyProxy proxy;
        final int id;

        Reply(JavaScriptReplyProxy proxy, int id) {
            this.proxy = proxy;
            this.id = id;
        }

        void ok(String rawJson) {
            send("{\"id\":" + id + ",\"result\":" + rawJson + "}");
        }

        void error(String msg) {
            send("{\"id\":" + id + ",\"error\":" + JSONObject.quote(msg == null ? "error" : msg) + "}");
        }

        private void send(String s) {
            if (id == 0) return;
            main.post(() -> {
                try {
                    proxy.postMessage(s);
                } catch (Exception ignored) {
                    // page gone
                }
            });
        }
    }
}
