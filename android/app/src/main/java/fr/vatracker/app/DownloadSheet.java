package fr.vatracker.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.DownloadManager;
import android.app.Dialog;
import android.content.Context;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Environment;
import android.view.Gravity;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.CookieManager;
import android.webkit.URLUtil;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.webkit.WebViewCompat;

import java.util.Set;

/**
 * "Télécharger" (Moon): the player's download page (/dwn/<id>) is loaded in a window of its own, of
 * which only the reCAPTCHA card is shown, in a sheet over the app. The viewer ticks the box
 * (that part is theirs); the page's countdown then runs, its "Télécharger" button is clicked here,
 * and the file goes to Movies/VA Tracker.
 */
final class DownloadSheet {

    /** Isolates the card holding the reCAPTCHA, then clicks the download button when it shows up. */
    private static final String SCRIPT = "(() => {\n"
            + "if (window.__vaDl) return; window.__vaDl = 1;\n"
            + "const st = document.createElement('style');\n"
            + "st.textContent = '.va-hide{display:none!important} html,body{background:#120a08!important;margin:0!important;min-height:0!important}';\n"
            + "document.documentElement.appendChild(st);\n"
            + "let shown = false, clicked = false, missing = false;\n"
            + "const send = (m) => { try { VADl.postMessage(m); } catch (e) {} };\n"
            + "setInterval(() => {\n"
            + "  if (!shown) {\n"
            + "    const f = document.querySelector('iframe[src*=\"recaptcha\"], .g-recaptcha');\n"
            + "    if (f) {\n"
            + "      // the card: first rounded ancestor, else two levels up\n"
            + "      let card = f.parentElement;\n"
            + "      for (let n = f.parentElement; n && n !== document.body; n = n.parentElement)\n"
            + "        if (parseFloat(getComputedStyle(n).borderTopLeftRadius) > 8) { card = n; break; }\n"
            + "      for (let n = card; n && n !== document.body; n = n.parentElement)\n"
            + "        for (const s of n.parentElement.children)\n"
            + "          if (s !== n && !/^(STYLE|SCRIPT|LINK)$/.test(s.tagName)) s.classList.add('va-hide');\n"
            + "      shown = true; send('captcha');\n"
            + "    }\n"
            + "  }\n"
            + "  if (!shown && !missing && /^\\s*404\\b/.test(document.body.innerText) && /introuvable|not found/i.test(document.body.innerText)) { missing = true; send('missing'); }\n"
            + "  if (!clicked) {\n"
            + "    const b = [...document.querySelectorAll('a, button')].find((e) =>\n"
            + "      /t[ée]l[ée]charger|download/i.test(e.textContent) && !e.disabled && !e.closest('.va-hide') && e.offsetParent !== null);\n"
            + "    if (b) { clicked = true; send('click'); b.click(); }\n"
            + "  }\n"
            + "}, 500);\n"
            + "})();";

    private DownloadSheet() {}

    @SuppressLint("SetJavaScriptEnabled")
    static void show(Activity act, String url) {
        float d = act.getResources().getDisplayMetrics().density;
        Dialog dialog = new Dialog(act);
        final int[] tries = { 0 }; // reloads after a 404
        final boolean[] armed = { false }; // the page's download button was clicked: its file may come
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);

        LinearLayout box = new LinearLayout(act);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding((int) (18 * d), (int) (18 * d), (int) (18 * d), (int) (14 * d));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor("#120a08"));
        bg.setCornerRadii(new float[] { 28 * d, 28 * d, 28 * d, 28 * d, 0, 0, 0, 0 });
        box.setBackground(bg);

        TextView status = new TextView(act);
        status.setTextColor(Color.parseColor("#ffedde"));
        status.setTextSize(15);
        status.setText("Préparation du téléchargement…");
        box.addView(status);

        WebView web = new WebView(act);
        web.setBackgroundColor(Color.TRANSPARENT);
        Web.settings(web);
        web.getSettings().setSupportMultipleWindows(false);
        web.getSettings().setJavaScriptCanOpenWindowsAutomatically(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true); // reCAPTCHA is in an iframe
        LinearLayout.LayoutParams wl = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, (int) Math.min(520 * d, act.getResources().getDisplayMetrics().heightPixels * 0.62f));
        wl.topMargin = (int) (10 * d);
        box.addView(web, wl);

        Button close = new Button(act);
        close.setText("Fermer");
        close.setAllCaps(false);
        close.setOnClickListener((v) -> dialog.dismiss());
        box.addView(close);

        WebViewCompat.addWebMessageListener(web, "VADl", Set.of("*"), (view, message, origin, isMainFrame, reply) -> {
            String m = message.getData();
            act.runOnUiThread(() -> {
                if ("captcha".equals(m)) status.setText("Coche « Je ne suis pas un robot » pour télécharger");
                else if ("missing".equals(m)) {
                    // Moon answers 404 at random (about one load in three), also for a file that exists: reload
                    if (tries[0] < 10) {
                        tries[0]++;
                        status.setText("Moon répond 404, nouvel essai " + tries[0] + "/10…");
                        web.postDelayed(() -> web.loadUrl(url), 1500);
                    } else status.setText("Moon répond toujours 404 pour cet épisode. Réessaie dans un moment.");
                }
                else if ("click".equals(m)) {
                    armed[0] = true;
                    status.setText("Téléchargement en cours…");
                }
            });
        });
        web.setWebChromeClient(new WebChromeClient());
        final String host = Uri.parse(url).getHost();
        web.setWebViewClient(new WebViewClient() {
            // The page's ads try to take the window over (a tap on the reCAPTCHA sends it to an
            // intent:// or ad address): only the download page's own site may be shown.
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, android.webkit.WebResourceRequest req) {
                if (!req.isForMainFrame()) return false;
                Uri u = req.getUrl();
                if ("https".equals(u.getScheme()) && host != null && host.equals(u.getHost())) return false;
                // After the download button: the file is on another server (a link, or a redirect)
                if (armed[0] && ("https".equals(u.getScheme()) || "http".equals(u.getScheme())))
                    enqueue(act, u.toString(), null, null, null, status, dialog);
                return true;
            }

            @Override
            public void onPageFinished(WebView v, String u) {
                v.evaluateJavascript(SCRIPT, null);
            }
        });
        // The file: into Downloads, with a notification
        web.setDownloadListener((dl, ua, disposition, mime, length) -> enqueue(act, dl, ua, disposition, mime, status, dialog));
        dialog.setOnDismissListener((x) -> {
            web.stopLoading();
            web.destroy();
        });

        dialog.setContentView(box);
        Window w = dialog.getWindow();
        if (w != null) {
            w.setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(Color.TRANSPARENT));
            w.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            w.setGravity(Gravity.BOTTOM);
        }
        dialog.show();
        web.loadUrl(url);
    }

    /** The file into Movies/VA Tracker, with a notification. */
    private static void enqueue(Activity act, String dl, String ua, String disposition, String mime, TextView status, Dialog dialog) {
        act.runOnUiThread(() -> {
            try {
                String name = URLUtil.guessFileName(dl, disposition, mime);
                DownloadManager.Request req = new DownloadManager.Request(Uri.parse(dl));
                String cookie = CookieManager.getInstance().getCookie(dl);
                if (cookie != null) req.addRequestHeader("Cookie", cookie);
                if (ua != null) req.addRequestHeader("User-Agent", ua);
                req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                req.setDestinationInExternalPublicDir(Environment.DIRECTORY_MOVIES, "VA Tracker/" + name);
                ((DownloadManager) act.getSystemService(Context.DOWNLOAD_SERVICE)).enqueue(req);
                Toast.makeText(act, "Téléchargement lancé dans Movies/VA Tracker : " + name, Toast.LENGTH_LONG).show();
                dialog.dismiss();
            } catch (Exception e) {
                status.setText("Téléchargement impossible : " + e.getMessage());
            }
        });
    }
}
