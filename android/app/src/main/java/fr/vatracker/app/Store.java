package fr.vatracker.app;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebView;

import androidx.webkit.JavaScriptReplyProxy;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.lang.ref.WeakReference;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * chrome.storage for the app: two areas, "sync" and "local", key → JSON text.
 * One file per key in files/store/&lt;area&gt;/, kept in memory once read; writes go to disk on a
 * background thread. Every page that said "hello" gets the onChanged events, like in Chrome.
 */
final class Store {
    private static final Map<String, Map<String, String>> areas = new LinkedHashMap<>();
    private static final ExecutorService disk = Executors.newSingleThreadExecutor();
    private static final Handler main = new Handler(Looper.getMainLooper());
    private static final List<Listener> listeners = new ArrayList<>();
    private static File root;

    private record Listener(WeakReference<WebView> view, JavaScriptReplyProxy proxy) {}

    private Store() {}

    static synchronized void init(Context ctx) {
        if (root == null) root = new File(ctx.getFilesDir(), "store");
    }

    private static Map<String, String> area(String name) {
        if (!name.equals("sync") && !name.equals("local")) throw new IllegalArgumentException("area " + name);
        Map<String, String> a = areas.get(name);
        if (a != null) return a;
        a = new LinkedHashMap<>();
        File dir = new File(root, name);
        File[] files = dir.listFiles();
        if (files != null) {
            for (File f : files) {
                try {
                    a.put(decode(f.getName()), new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8));
                } catch (Exception ignored) {
                }
            }
        }
        areas.put(name, a);
        return a;
    }

    /** JSON object text with the asked keys (all when keys is null). */
    static synchronized String get(String name, JSONArray keys) {
        Map<String, String> a = area(name);
        StringBuilder out = new StringBuilder("{");
        if (keys == null) {
            for (Map.Entry<String, String> e : a.entrySet()) add(out, e.getKey(), e.getValue());
        } else {
            for (int i = 0; i < keys.length(); i++) {
                String k = keys.optString(i);
                String v = a.get(k);
                if (v != null) add(out, k, v);
            }
        }
        return out.append("}").toString();
    }

    static synchronized void set(String name, JSONObject items) throws JSONException {
        Map<String, String> a = area(name);
        StringBuilder changes = new StringBuilder("{");
        for (Iterator<String> it = items.keys(); it.hasNext(); ) {
            String k = it.next();
            String v = raw(items.get(k));
            String old = a.put(k, v);
            if (v.equals(old)) continue;
            change(changes, k, old, v);
            write(name, k, v);
        }
        broadcast(name, changes.append("}").toString());
    }

    static synchronized void remove(String name, JSONArray keys) {
        Map<String, String> a = area(name);
        StringBuilder changes = new StringBuilder("{");
        for (int i = 0; i < keys.length(); i++) {
            String k = keys.optString(i);
            String old = a.remove(k);
            if (old == null) continue;
            change(changes, k, old, null);
            write(name, k, null);
        }
        broadcast(name, changes.append("}").toString());
    }

    static synchronized void clear(String name) {
        JSONArray keys = new JSONArray();
        for (String k : area(name).keySet()) keys.put(k);
        remove(name, keys);
    }

    // ---- onChanged ----

    static synchronized void listen(WebView view, JavaScriptReplyProxy proxy) {
        listeners.add(new Listener(new WeakReference<>(view), proxy));
    }

    static synchronized void forget(WebView view) {
        listeners.removeIf(l -> l.view.get() == null || l.view.get() == view);
    }

    private static void broadcast(String name, String changes) {
        if (changes.equals("{}")) return;
        String msg = "{\"event\":\"changed\",\"area\":\"" + name + "\",\"changes\":" + changes + "}";
        List<Listener> to = new ArrayList<>(listeners);
        main.post(() -> {
            for (Listener l : to) {
                if (l.view.get() == null) continue;
                try {
                    l.proxy.postMessage(msg);
                } catch (Exception ignored) {
                    // page gone
                }
            }
        });
    }

    // ---- helpers ----

    private static void add(StringBuilder out, String k, String v) {
        if (out.length() > 1) out.append(',');
        out.append(JSONObject.quote(k)).append(':').append(v);
    }

    private static void change(StringBuilder out, String k, String old, String v) {
        if (out.length() > 1) out.append(',');
        out.append(JSONObject.quote(k)).append(":{");
        if (old != null) out.append("\"oldValue\":").append(old);
        if (v != null) out.append(old != null ? "," : "").append("\"newValue\":").append(v);
        out.append('}');
    }

    /** Value parsed by org.json → JSON text */
    static String raw(Object v) {
        if (v == null || v == JSONObject.NULL) return "null";
        if (v instanceof String s) return JSONObject.quote(s);
        return v.toString();
    }

    private static void write(String name, String k, String v) {
        File f = new File(new File(root, name), encode(k));
        disk.execute(() -> {
            try {
                if (v == null) {
                    f.delete();
                    return;
                }
                f.getParentFile().mkdirs();
                File tmp = new File(f.getPath() + ".tmp");
                try (FileOutputStream out = new FileOutputStream(tmp)) {
                    out.write(v.getBytes(StandardCharsets.UTF_8));
                }
                tmp.renameTo(f);
            } catch (Exception e) {
                android.util.Log.w("VAStore", "write " + k, e);
            }
        });
    }

    // Keys like "skip:slug:3" → safe file names (hex)
    private static String encode(String k) {
        StringBuilder sb = new StringBuilder();
        for (byte b : k.getBytes(StandardCharsets.UTF_8)) sb.append(String.format("%02x", b));
        return sb.toString();
    }

    private static String decode(String name) {
        byte[] out = new byte[name.length() / 2];
        for (int i = 0; i < out.length; i++) out[i] = (byte) Integer.parseInt(name.substring(2 * i, 2 * i + 2), 16);
        return new String(out, StandardCharsets.UTF_8);
    }
}
