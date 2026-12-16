package fr.vatracker.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * New version of the app: looks in the repo's GitHub Releases for a "VA-Tracker-x.y.z.apk"
 * newer than the installed one. In the app: a dialog with a download link; in the
 * background (CheckWorker): a notification, once per version.
 */
final class Updater {
    private static final String RELEASES = "https://api.github.com/repos/Va-orga/VA-Tracker-releases/releases?per_page=10";
    private static final Pattern APK = Pattern.compile("^VA-Tracker-(\\d+(?:\\.\\d+)*)\\.apk$");
    private static final String CHANNEL = "updates";
    private static final String PREFS = "updater";
    private static final long EVERY_BG = 6 * 3600_000L; // background: GitHub allows 60 calls/h
    private static final long EVERY_APP = 15 * 60_000L;
    private static final long LATER = 2 * 3600_000L; // after "Plus tard"

    record Update(String version, String url, String page, String notes) {}

    private Updater() {}

    static void channel(Context ctx) {
        NotificationChannel c = new NotificationChannel(CHANNEL, "Mises à jour de l'appli", NotificationManager.IMPORTANCE_DEFAULT);
        c.setDescription("Une nouvelle version de VA Tracker est disponible");
        ctx.getSystemService(NotificationManager.class).createNotificationChannel(c);
    }

    static String installed(Context ctx) {
        try {
            return ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0).versionName;
        } catch (Exception e) {
            return "0";
        }
    }

    /** Network, not on the UI thread. null: up to date (or offline). */
    static Update latest(Context ctx) {
        try {
            HttpURLConnection c = (HttpURLConnection) new URL(RELEASES).openConnection(Dns.proxy());
            c.setRequestProperty("Accept", "application/vnd.github+json");
            c.setRequestProperty("User-Agent", "VA-Tracker-Android");
            c.setConnectTimeout(15000);
            c.setReadTimeout(20000);
            if (c.getResponseCode() != 200) return null;
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            try (InputStream in = c.getInputStream()) {
                byte[] b = new byte[16384];
                for (int n; (n = in.read(b)) > 0; ) buf.write(b, 0, n);
            }
            JSONArray releases = new JSONArray(buf.toString(StandardCharsets.UTF_8.name()));
            Update best = null;
            for (int i = 0; i < releases.length(); i++) {
                JSONObject r = releases.getJSONObject(i);
                if (r.optBoolean("draft") || r.optBoolean("prerelease")) continue;
                JSONArray assets = r.optJSONArray("assets");
                if (assets == null) continue;
                for (int j = 0; j < assets.length(); j++) {
                    JSONObject a = assets.getJSONObject(j);
                    Matcher m = APK.matcher(a.optString("name"));
                    if (!m.matches()) continue;
                    String v = m.group(1);
                    if (best == null || compare(v, best.version) > 0)
                        best = new Update(v, a.optString("browser_download_url"), r.optString("html_url"), r.optString("body", "").trim());
                }
            }
            return best != null && compare(best.version, installed(ctx)) > 0 ? best : null;
        } catch (Exception e) {
            Log.w("VAUpdate", "check", e);
            return null;
        }
    }

    static int compare(String a, String b) {
        String[] x = a.split("\\."), y = b.split("\\.");
        for (int i = 0; i < Math.max(x.length, y.length); i++) {
            int p = i < x.length ? num(x[i]) : 0, q = i < y.length ? num(y[i]) : 0;
            if (p != q) return Integer.compare(p, q);
        }
        return 0;
    }

    private static int num(String s) {
        try {
            return Integer.parseInt(s.replaceAll("\\D.*", ""));
        } catch (Exception e) {
            return 0;
        }
    }

    private static boolean due(Context ctx, String key, long every) {
        SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        long now = System.currentTimeMillis();
        if (now - p.getLong(key, 0) < every) return false;
        p.edit().putLong(key, now).apply();
        return true;
    }

    /** CheckWorker: notification, once per new version. */
    static void background(Context ctx) {
        if (!due(ctx, "bgAt", EVERY_BG)) return;
        Update u = latest(ctx);
        if (u == null) return;
        SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        if (u.version.equals(p.getString("notified", null))) return;
        p.edit().putString("notified", u.version).apply();
        notify(ctx, u);
    }

    private static void notify(Context ctx, Update u) {
        PendingIntent pi = PendingIntent.getActivity(ctx, 4300, download(u),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification n = new Notification.Builder(ctx, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat)
                .setColor(0xFFF97316)
                .setContentTitle("VA Tracker " + u.version + " disponible")
                .setContentText("Touche pour télécharger la mise à jour")
                .setContentIntent(pi)
                .setAutoCancel(true)
                .build();
        ctx.getSystemService(NotificationManager.class).notify(4300, n);
    }

    private static Intent download(Update u) {
        return new Intent(Intent.ACTION_VIEW, Uri.parse(u.url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    }

    /** MainActivity.onResume: dialog with the download link. */
    static void inApp(Activity a) {
        Context ctx = a.getApplicationContext();
        if (!due(ctx, "appAt", EVERY_APP)) return;
        Executors.newSingleThreadExecutor().execute(() -> {
            Update u = latest(ctx);
            if (u == null) return;
            SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            // "Plus tard": asked again in 2 hours
            if (u.version.equals(p.getString("later", null))
                    && System.currentTimeMillis() - p.getLong("laterAt", 0) < LATER) return;
            new Handler(Looper.getMainLooper()).post(() -> {
                if (a.isFinishing() || a.isDestroyed()) return;
                String msg = "Version installée : " + installed(ctx) + "\n\n"
                        + (u.notes.isEmpty() ? "" : u.notes + "\n\n")
                        + "Télécharge le fichier puis ouvre-le pour l'installer par-dessus : tes données sont gardées.";
                new AlertDialog.Builder(a, android.R.style.Theme_DeviceDefault_Dialog_Alert)
                        .setTitle("VA Tracker " + u.version + " disponible")
                        .setMessage(msg)
                        .setPositiveButton("Télécharger", (d, w) -> {
                            ctx.getSystemService(NotificationManager.class).cancel(4300);
                            a.startActivity(download(u));
                        })
                        .setNegativeButton("Plus tard", (d, w) -> p.edit().putString("later", u.version)
                                .putLong("laterAt", System.currentTimeMillis()).apply())
                        .show();
            });
        });
    }
}
