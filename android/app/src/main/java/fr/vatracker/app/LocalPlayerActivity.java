package fr.vatracker.app;

import android.app.Activity;
import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.MediaController;
import android.widget.TextView;
import android.widget.Toast;
import android.widget.VideoView;

import org.json.JSONObject;

/**
 * Plays a video of the phone, full screen in landscape. The position is kept (Store "local",
 * key "lp:&lt;id&gt;" = { pos, dur, done }) so that it resumes where it stopped and the app can mark
 * the episode as seen.
 */
public class LocalPlayerActivity extends Activity {
    private VideoView video;
    private String key;
    private int duration;
    private boolean done;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            save();
            main.postDelayed(this, 5000);
        }
    };

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        key = "lp:" + getIntent().getLongExtra("id", 0);
        int resume = getIntent().getIntExtra("pos", 0);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        video = new VideoView(this);
        root.addView(video, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT, Gravity.CENTER));
        setContentView(root);
        MainActivity.immersive(this);

        MediaController mc = new MediaController(this);
        mc.setAnchorView(video);
        video.setMediaController(mc);
        video.setVideoURI(Uri.parse(getIntent().getStringExtra("uri")));
        video.setOnPreparedListener(p -> {
            duration = video.getDuration();
            if (resume > 0 && resume < duration - 5000) video.seekTo(resume);
            video.start();
            mc.show(2500);
        });
        video.setOnCompletionListener(p -> {
            done = true;
            save();
            finish();
        });
        video.setOnErrorListener((p, what, extra) -> {
            Toast.makeText(this, "Impossible de lire cette vidéo", Toast.LENGTH_LONG).show();
            finish();
            return true;
        });
        String title = getIntent().getStringExtra("title");
        if (title != null) {
            TextView t = new TextView(this);
            t.setText(title);
            t.setTextColor(Color.WHITE);
            t.setShadowLayer(6, 0, 0, Color.BLACK);
            t.setPadding(48, 24, 48, 0);
            root.addView(t, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP | Gravity.START));
            main.postDelayed(() -> t.animate().alpha(0).setDuration(600).start(), 3500);
        }
    }

    private void save() {
        if (video == null || duration <= 0) return;
        try {
            int pos = video.getCurrentPosition();
            boolean end = done || pos > duration * 0.92;
            JSONObject v = new JSONObject().put("pos", end ? 0 : pos).put("dur", duration).put("done", end).put("at", System.currentTimeMillis());
            Store.set("local", new JSONObject().put(key, v));
        } catch (Exception ignored) {
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        main.postDelayed(tick, 5000);
    }

    @Override
    protected void onPause() {
        main.removeCallbacks(tick);
        save();
        super.onPause();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) MainActivity.immersive(this);
    }
}
