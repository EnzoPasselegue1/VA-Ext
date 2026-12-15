package fr.vatracker.app;

import android.content.ContentUris;
import android.content.Context;
import android.database.Cursor;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/**
 * The videos the viewer put in the "VA Tracker" folder (or "VA-Ext") of the phone (internal storage root, Movies or
 * Download), read through MediaStore: only the video permission is needed, nothing is copied nor sent.
 */
final class LocalFiles {
    static final String FOLDER = "VA Tracker";
    private static final String[] NAMES = {FOLDER, "VA-Ext"};
    private static final String[] ROOTS = new String[NAMES.length * 3];

    static {
        for (int i = 0; i < NAMES.length; i++) {
            ROOTS[i * 3] = NAMES[i] + "/";
            ROOTS[i * 3 + 1] = "Movies/" + NAMES[i] + "/";
            ROOTS[i * 3 + 2] = "Download/" + NAMES[i] + "/";
        }
    }

    private LocalFiles() {}

    /** [{ id, uri, name, dir, size, dur, at }], dir = sub-folders under VA-Ext (the series, when sorted in folders). */
    static String list(Context ctx) throws Exception {
        scan(ctx);
        JSONArray out = new JSONArray();
        Uri coll = MediaStore.Video.Media.EXTERNAL_CONTENT_URI;
        String[] proj = {MediaStore.Video.Media._ID, MediaStore.Video.Media.DISPLAY_NAME, MediaStore.Video.Media.RELATIVE_PATH,
                MediaStore.Video.Media.SIZE, MediaStore.Video.Media.DURATION, MediaStore.Video.Media.DATE_MODIFIED};
        StringBuilder sel = new StringBuilder();
        String[] args = new String[ROOTS.length];
        for (int i = 0; i < ROOTS.length; i++) {
            sel.append(i > 0 ? " OR " : "").append(MediaStore.Video.Media.RELATIVE_PATH).append(" LIKE ?");
            args[i] = ROOTS[i] + "%";
        }
        try (Cursor c = ctx.getContentResolver().query(coll, proj, sel.toString(), args, MediaStore.Video.Media.DISPLAY_NAME + " COLLATE NOCASE")) {
            while (c != null && c.moveToNext()) {
                String rel = c.getString(2) == null ? "" : c.getString(2);
                String dir = "";
                for (String root : ROOTS) {
                    if (rel.regionMatches(true, 0, root, 0, root.length())) {
                        dir = rel.substring(root.length()).replaceAll("/+$", "");
                        break;
                    }
                }
                long id = c.getLong(0);
                out.put(new JSONObject()
                        .put("id", id)
                        .put("uri", ContentUris.withAppendedId(coll, id).toString())
                        .put("name", c.getString(1))
                        .put("dir", dir)
                        .put("size", c.getLong(3))
                        .put("dur", c.getLong(4))
                        .put("at", c.getLong(5) * 1000));
            }
        }
        return out.toString();
    }

    /** Files copied by a computer or another app aren't always indexed yet: ask for it, and wait a little. */
    private static void scan(Context ctx) {
        List<String> paths = new ArrayList<>();
        File sd = Environment.getExternalStorageDirectory();
        for (String root : ROOTS) walk(new File(sd, root), paths, 0);
        if (paths.isEmpty()) return;
        CountDownLatch done = new CountDownLatch(paths.size());
        MediaScannerConnection.scanFile(ctx, paths.toArray(new String[0]), null, (p, u) -> done.countDown());
        try {
            done.await(4, TimeUnit.SECONDS);
        } catch (InterruptedException ignored) {
        }
    }

    private static void walk(File dir, List<String> out, int depth) {
        File[] files = dir.listFiles();
        if (files == null || depth > 3) return;
        for (File f : files) {
            if (f.isDirectory()) walk(f, out, depth + 1);
            else if (f.getName().matches("(?i).*\\.(mp4|mkv|webm|m4v|avi|mov)$")) out.add(f.getAbsolutePath());
        }
    }

    /** Creates the folder when the phone lets the app (Movies/VA-Ext); the viewer can also make it. */
    static void ensureFolder() {
        try {
            new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES), FOLDER).mkdirs();
        } catch (Exception ignored) {
        }
    }
}
