package fr.vatracker.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.graphics.drawable.GradientDrawable;
import android.util.Log;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.Toast;

import androidx.mediarouter.media.MediaRouteSelector;
import androidx.mediarouter.media.MediaRouter;

import com.google.android.gms.cast.HlsSegmentFormat;
import com.google.android.gms.cast.HlsVideoSegmentFormat;
import com.google.android.gms.cast.MediaInfo;
import com.google.android.gms.cast.MediaLoadRequestData;
import com.google.android.gms.cast.MediaMetadata;
import com.google.android.gms.cast.MediaSeekOptions;
import com.google.android.gms.cast.MediaStatus;
import com.google.android.gms.cast.framework.CastContext;
import com.google.android.gms.cast.framework.CastSession;
import com.google.android.gms.cast.framework.SessionManagerListener;
import com.google.android.gms.cast.framework.media.RemoteMediaClient;

import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Chromecast for the episode playing in BrowserActivity. The players (Web.playerScript) report
 * their video address; a round button (bottom left) appears when a Cast device is on the Wi-Fi,
 * and the address is sent to Google's default media receiver, which downloads the video itself.
 * While the TV plays, its progress drives what the phone's player does on its own: the opening
 * and ending are skipped, the episode is marked as watched at the ending, and with autoplay on
 * the page opens the next episode, whose video then goes to the TV (content.js window.vaCast).
 */
final class Caster {
    private static final String TAG = "VACast";
    private static final ExecutorService net = Executors.newSingleThreadExecutor();
    private static final int NEXT_IN = 8000; // ms between the ending and the next episode (as player.js)
    private static final double MIN_EPISODE = 300; // s: shorter videos aren't episodes (trailers…)

    private final Activity activity;
    private final WebView web;
    private final ImageButton button;
    private boolean fullscreen; // the video fills the screen: the button would sit on top of it
    private CastContext cast;
    private MediaRouter router;
    private MediaRouteSelector selector;
    private boolean started;
    private JSONObject media; // { url, type, time } from the player
    private String loadedUrl; // what the Chromecast is playing
    private Runnable chooser; // redraws the open device list when devices come and go

    // The episode on the TV (reset by load())
    private int gen; // load() count: page answers about an older episode are dropped
    private JSONArray segments; // [{ type: "op"|"ed", start, end }] from the page (null: not asked yet)
    private boolean autoNext, hasNext;
    private String num; // episode number, for the messages
    private long stateAt; // when the page was last asked
    private final Set<Double> skipped = new HashSet<>(); // starts of the intervals already skipped
    private boolean watched; // marked as watched
    private long nextAt; // when the next episode opens (0: not planned)
    private boolean nextSent;
    private RemoteMediaClient tracked; // the client whose progress is followed
    private final android.os.Handler ui = new android.os.Handler(android.os.Looper.getMainLooper());

    private final RemoteMediaClient.ProgressListener progress = this::onProgress;
    private final RemoteMediaClient.Callback status = new RemoteMediaClient.Callback() {
        @Override
        public void onStatusUpdated() {
            RemoteMediaClient c = tracked;
            if (c == null || loadedUrl == null) return;
            MediaStatus st = c.getMediaStatus();
            // The video ended on the TV (ending not known, or not skipped): watched, then the next one
            if (st != null && st.getPlayerState() == MediaStatus.PLAYER_STATE_IDLE
                    && st.getIdleReason() == MediaStatus.IDLE_REASON_FINISHED) {
                MediaInfo info = c.getMediaInfo();
                if (info != null && info.getStreamDuration() > 0 && info.getStreamDuration() < MIN_EPISODE * 1000) return;
                markWatched();
                if (autoNext && hasNext) openNext();
            }
        }
    };

    private final MediaRouter.Callback routes = new MediaRouter.Callback() {
        @Override
        public void onRouteAdded(MediaRouter r, MediaRouter.RouteInfo route) {
            refresh();
        }

        @Override
        public void onRouteRemoved(MediaRouter r, MediaRouter.RouteInfo route) {
            refresh();
        }

        @Override
        public void onRouteChanged(MediaRouter r, MediaRouter.RouteInfo route) {
            refresh();
        }
    };

    private final SessionManagerListener<CastSession> sessions = new SessionManagerListener<>() {
        @Override
        public void onSessionStarted(CastSession s, String id) {
            loadedUrl = null;
            load();
            refresh();
        }

        @Override
        public void onSessionResumed(CastSession s, boolean wasSuspended) {
            track(s.getRemoteMediaClient());
            refresh();
        }

        @Override
        public void onSessionEnded(CastSession s, int error) {
            loadedUrl = null;
            track(null);
            refresh();
        }

        @Override
        public void onSessionStartFailed(CastSession s, int error) {
            toast("Connexion au Chromecast impossible");
            refresh();
        }

        @Override
        public void onSessionStarting(CastSession s) {}

        @Override
        public void onSessionEnding(CastSession s) {}

        @Override
        public void onSessionResuming(CastSession s, String id) {}

        @Override
        public void onSessionResumeFailed(CastSession s, int error) {}

        @Override
        public void onSessionSuspended(CastSession s, int reason) {}
    };

    Caster(Activity activity, WebView web, FrameLayout root) {
        this.activity = activity;
        this.web = web;
        button = new ImageButton(activity);
        GradientDrawable bg = new GradientDrawable();
        bg.setShape(GradientDrawable.OVAL);
        bg.setColor(0xE61C0F08);
        bg.setStroke(dp(1), 0x33FFFFFF);
        button.setBackground(bg);
        button.setImageResource(R.drawable.ic_cast);
        button.setContentDescription("Diffuser sur un Chromecast");
        button.setElevation(dp(6));
        button.setVisibility(View.GONE);
        button.setOnClickListener(v -> click());
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(dp(52), dp(52), Gravity.BOTTOM | Gravity.START);
        lp.setMargins(dp(16), 0, 0, dp(22));
        root.addView(button, lp);

        try {
            CastContext.getSharedInstance(activity, Executors.newSingleThreadExecutor())
                    .addOnSuccessListener(activity, c -> {
                        cast = c;
                        router = MediaRouter.getInstance(activity);
                        selector = c.getMergedSelector();
                        if (started) start();
                    })
                    .addOnFailureListener(activity, e -> Log.w(TAG, "no Cast", e));
        } catch (Exception e) {
            Log.w(TAG, "no Cast", e); // no Google Play services
        }
    }

    /** onResume: look for devices on the Wi-Fi. */
    void start() {
        started = true;
        if (cast == null || selector == null) return;
        router.addCallback(selector, routes, MediaRouter.CALLBACK_FLAG_REQUEST_DISCOVERY);
        cast.getSessionManager().addSessionManagerListener(sessions, CastSession.class);
        refresh();
    }

    /** onPause: stop looking (battery); a running cast keeps playing. */
    void stop() {
        started = false;
        if (cast == null) return;
        router.removeCallback(routes);
        cast.getSessionManager().removeSessionManagerListener(sessions, CastSession.class);
    }

    /** A player reported its video (JSON { url, type, time }). */
    void onMedia(String json) {
        try {
            JSONObject m = new JSONObject(json);
            if (!m.optString("url").startsWith("http")) return;
            media = m;
            if (Dns.debug) Log.d(TAG, "media " + m.optString("type") + " " + m.optString("url").replaceAll("\\?.*", "?…") + " @" + m.optDouble("time"));
            refresh();
            // Already casting: a new episode goes to the TV too
            if (session() != null && !m.optString("url").equals(loadedUrl)) load();
        } catch (Exception e) {
            Log.w(TAG, "media", e);
        }
    }

    /** The video goes full screen (or back): the button is hidden over it. */
    void setFullscreen(boolean on) {
        fullscreen = on;
        refresh();
    }

    /** New page: its video is not known yet. */
    void onPage() {
        media = null;
        refresh();
    }

    private CastSession session() {
        if (cast == null) return null;
        CastSession s = cast.getSessionManager().getCurrentCastSession();
        return s != null && s.isConnected() ? s : null;
    }

    private List<MediaRouter.RouteInfo> devices() {
        List<MediaRouter.RouteInfo> out = new ArrayList<>();
        if (router == null) return out;
        for (MediaRouter.RouteInfo r : router.getRoutes())
            if (!r.isDefaultOrBluetooth() && r.isEnabled() && r.matchesSelector(selector)) out.add(r);
        return out;
    }

    private void refresh() {
        boolean on = session() != null;
        if (Dns.debug) Log.d(TAG, "devices " + devices().size() + (on ? " (connected)" : "") + (media != null ? " media" : ""));
        web.setKeepScreenOn(on); // the page follows the TV: it must keep running
        button.setImageResource(on ? R.drawable.ic_cast_on : R.drawable.ic_cast);
        button.setColorFilter(on ? 0xFFF97316 : 0xFFFFFFFF);
        button.setVisibility(cast != null && !fullscreen ? View.VISIBLE : View.GONE); // hidden without Google Play services, and over a full-screen video
        if (chooser != null) chooser.run();
    }

    private void click() {
        CastSession s = session();
        if (s != null) {
            String name = s.getCastDevice() != null ? s.getCastDevice().getFriendlyName() : "le Chromecast";
            AlertDialog.Builder d = new AlertDialog.Builder(activity, android.R.style.Theme_DeviceDefault_Dialog_Alert)
                    .setTitle("Diffusion sur " + name)
                    .setNegativeButton("Arrêter la diffusion", (x, w) -> cast.getSessionManager().endCurrentSession(true))
                    .setNeutralButton("Fermer", null);
            if (media != null && !media.optString("url").equals(loadedUrl))
                d.setPositiveButton("Envoyer cet épisode", (x, w) -> load());
            d.show();
            return;
        }
        chooseDevice();
    }

    // The devices found on the Wi-Fi, kept up to date while the list is open
    private void chooseDevice() {
        android.widget.LinearLayout box = new android.widget.LinearLayout(activity);
        box.setOrientation(android.widget.LinearLayout.VERTICAL);
        box.setPadding(dp(24), dp(8), dp(24), 0);
        android.widget.TextView status = new android.widget.TextView(activity);
        status.setTextSize(14);
        status.setTextColor(0xCCFFFFFF);
        status.setLineSpacing(0, 1.2f);
        android.widget.ProgressBar spin = new android.widget.ProgressBar(activity, null, android.R.attr.progressBarStyleSmall);
        android.widget.ListView listView = new android.widget.ListView(activity);
        List<MediaRouter.RouteInfo> list = new ArrayList<>();
        android.widget.ArrayAdapter<String> adapter = new android.widget.ArrayAdapter<>(activity, android.R.layout.simple_list_item_1);
        listView.setAdapter(adapter);
        box.addView(spin);
        box.addView(status);
        box.addView(listView);

        AlertDialog dialog = new AlertDialog.Builder(activity, android.R.style.Theme_DeviceDefault_Dialog_Alert)
                .setTitle("Diffuser sur")
                .setView(box)
                .setNegativeButton("Annuler", null)
                .create();
        listView.setOnItemClickListener((parent, v, i, id) -> {
            dialog.dismiss();
            toast("Connexion à " + list.get(i).getName() + "…");
            router.selectRoute(list.get(i)); // the Cast session starts → load()
        });
        chooser = () -> {
            list.clear();
            list.addAll(devices());
            adapter.clear();
            for (MediaRouter.RouteInfo r : list) adapter.add(r.getName());
            spin.setVisibility(list.isEmpty() ? View.VISIBLE : View.GONE);
            status.setText(list.isEmpty()
                    ? "Recherche des appareils…\n\nRien ne s'affiche ? Vérifie que la TV ou le Chromecast est allumé et sur "
                      + "le même Wi-Fi que le téléphone. Un VPN sur le téléphone peut aussi empêcher certaines vidéos de passer."
                    : media == null ? "Lance ensuite l'épisode : il partira sur la TV." : "");
            status.setVisibility(status.getText().length() > 0 ? View.VISIBLE : View.GONE);
        };
        dialog.setOnDismissListener(d -> chooser = null);
        chooser.run();
        dialog.show();
    }

    // Sends the episode to the Chromecast, from where the phone is in the video
    private void load() {
        CastSession s = session();
        JSONObject m = media;
        if (s == null || m == null) return;
        RemoteMediaClient client = s.getRemoteMediaClient();
        if (client == null) return;
        String url = m.optString("url");
        String title = web.getTitle();
        long position = (long) (m.optDouble("time", 0) * 1000);
        boolean hls = url.contains(".m3u8") || "hls".equalsIgnoreCase(m.optString("type"));
        loadedUrl = url;
        gen++;
        segments = null;
        stateAt = 0;
        skipped.clear();
        watched = false;
        nextAt = 0;
        nextSent = false;
        track(client);
        net.execute(() -> {
            boolean fmp4 = hls && fragmentedMp4(url);
            activity.runOnUiThread(() -> {
                MediaMetadata meta = new MediaMetadata(MediaMetadata.MEDIA_TYPE_TV_SHOW);
                meta.putString(MediaMetadata.KEY_TITLE, title != null ? title : "VA Tracker");
                MediaInfo.Builder info = new MediaInfo.Builder(url)
                        .setStreamType(MediaInfo.STREAM_TYPE_BUFFERED)
                        .setContentType(hls ? "application/x-mpegURL" : "video/mp4")
                        .setMetadata(meta);
                if (hls) {
                    info.setHlsSegmentFormat(fmp4 ? HlsSegmentFormat.FMP4 : HlsSegmentFormat.TS);
                    if (fmp4) info.setHlsVideoSegmentFormat(HlsVideoSegmentFormat.FMP4);
                }
                client.load(new MediaLoadRequestData.Builder()
                                .setMediaInfo(info.build())
                                .setAutoplay(true)
                                .setCurrentTime(position)
                                .build())
                        .setResultCallback(r -> {
                            if (!r.getStatus().isSuccess()) {
                                Log.w(TAG, "load: " + r.getStatus());
                                toast("Le Chromecast n'arrive pas à lire cette vidéo (essaie un autre lecteur)");
                                loadedUrl = null;
                            }
                        });
                // The phone stops playing: the TV takes over
                web.evaluateJavascript("for (let i = 0; i < frames.length; i++) frames[i].postMessage({ vaCastPause: true }, '*');", null);
                toast("Lecture sur " + (s.getCastDevice() != null ? s.getCastDevice().getFriendlyName() : "le Chromecast"));
                refresh();
            });
        });
    }

    // ---- Following the TV ----

    private void track(RemoteMediaClient client) {
        if (tracked == client) return;
        if (tracked != null) {
            tracked.removeProgressListener(progress);
            tracked.unregisterCallback(status);
        }
        tracked = client;
        if (client != null) {
            client.addProgressListener(progress, 1000);
            client.registerCallback(status);
        }
    }

    // Every second while the TV plays
    private void onProgress(long posMs, long durMs) {
        RemoteMediaClient c = tracked;
        if (c == null || loadedUrl == null || posMs <= 0) return;
        long now = System.currentTimeMillis();
        // The skip times come late (AniSkip, the viewer's marks): ask again until there are some
        if (now - stateAt > (segments == null || segments.length() == 0 ? 5000 : 30000)) readState();
        double t = posMs / 1000.0, d = durMs / 1000.0;
        if (d > 0 && d < MIN_EPISODE) return;

        JSONObject ed = null;
        if (segments != null)
            for (int i = 0; i < segments.length(); i++) {
                JSONObject s = segments.optJSONObject(i);
                if (s != null && "ed".equals(s.optString("type"))) ed = s;
            }

        // The ending starts (or the video ends): watched, and the next episode is planned
        if (!watched && ((ed != null && t >= ed.optDouble("start") - 0.5) || (d > 0 && t >= d - 1))) {
            markWatched();
            if (autoNext && hasNext && nextAt == 0) {
                nextAt = now + NEXT_IN;
                toast("Épisode suivant dans " + NEXT_IN / 1000 + " s");
            }
        }
        if (nextAt > 0 && !nextSent && now >= nextAt && !c.isPaused()) {
            openNext();
            return;
        }

        // Opening / ending: jumped over once (going back into one leaves it playing)
        if (segments == null || c.isPaused()) return;
        for (int i = 0; i < segments.length(); i++) {
            JSONObject s = segments.optJSONObject(i);
            if (s == null) continue;
            double start = s.optDouble("start"), end = s.optDouble("end");
            if (!(t >= start && t < end - 1) || skipped.contains(start)) continue;
            boolean op = "op".equals(s.optString("type"));
            if (!op && nextAt > 0) continue; // the next episode is coming: the ending plays meanwhile
            skipped.add(start);
            c.seek(new MediaSeekOptions.Builder().setPosition((long) (end * 1000)).build());
            toast(op ? "Opening passé" : "Ending passé");
            return;
        }
    }

    // What the page knows about the episode (content.js window.vaCast.state)
    private void readState() {
        stateAt = System.currentTimeMillis();
        int g = gen;
        web.evaluateJavascript("window.vaCast ? vaCast.state() : null", r -> {
            if (g != gen || r == null || "null".equals(r)) return;
            try {
                Object v = new JSONTokener(r).nextValue(); // the JSON text, as a JS string
                if (!(v instanceof String)) return;
                JSONObject st = new JSONObject((String) v);
                JSONArray segs = st.optJSONArray("segments");
                segments = segs != null ? segs : new JSONArray();
                autoNext = st.optBoolean("autoplay");
                hasNext = st.optBoolean("hasNext");
                num = st.isNull("num") ? null : st.optString("num");
                if (Dns.debug) Log.d(TAG, "state ep " + num + " " + segments + (autoNext ? " auto" : "") + (hasNext ? " next" : ""));
            } catch (Exception e) {
                Log.w(TAG, "state", e);
            }
        });
    }

    private void markWatched() {
        if (watched) return;
        watched = true;
        web.evaluateJavascript("window.vaCast && vaCast.watched()", null);
        toast(num != null ? "Épisode " + num + " marqué comme vu" : "Épisode marqué comme vu");
    }

    // The page opens the next episode in place; its player starts, reports its video (onMedia),
    // and the new video goes to the TV.
    private void openNext() {
        if (nextSent) return;
        nextSent = true;
        String was = loadedUrl;
        web.evaluateJavascript("window.vaCast && vaCast.next()", null);
        toast("Épisode suivant…");
        // A player that waits for a tap on the phone: say so
        ui.postDelayed(() -> {
            if (session() != null && was != null && was.equals(loadedUrl))
                toast("Lance l'épisode suivant sur le téléphone : il partira sur la TV");
        }, 25000);
    }

    // HLS in .m4s pieces (VOE) or .ts (myTV): the receiver needs to be told
    private static boolean fragmentedMp4(String master) {
        try {
            String list = get(master);
            String variant = master;
            for (String line : list.split("\n")) {
                line = line.trim();
                if (!line.isEmpty() && !line.startsWith("#")) {
                    variant = new URL(new URL(master), line).toString();
                    break;
                }
            }
            String pl = variant.equals(master) ? list : get(variant);
            return pl.contains("#EXT-X-MAP") || pl.contains(".m4s");
        } catch (Exception e) {
            Log.w(TAG, "hls format", e);
            return false;
        }
    }

    private static String get(String url) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection(Dns.proxy());
        c.setConnectTimeout(10000);
        c.setReadTimeout(10000);
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        try (InputStream in = c.getInputStream()) {
            byte[] b = new byte[16384];
            for (int n; (n = in.read(b)) > 0 && buf.size() < 1_000_000; ) buf.write(b, 0, n);
        }
        return buf.toString(StandardCharsets.UTF_8.name());
    }

    private void toast(String s) {
        Toast.makeText(activity, s, Toast.LENGTH_SHORT).show();
    }

    private int dp(int v) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, activity.getResources().getDisplayMetrics());
    }
}
