// Opening/ending skip, player side. Injected in every frame, but only does something inside
// a player iframe of a voiranime page (the player domains change often, hence <all_urls>).
//
// Finds the episode <video>, asks the voiranime page (skip.js) for the skip times, then shows:
// - "Passer l'opening" / "Passer l'ending" (orange) while inside a known interval;
// - otherwise, during the first (opening) or last (ending) minutes, lets the viewer mark it:
//   "Début de l'opening" (neutral) -> "Fin de l'opening · 0:42" (red, recording) ->
//   "Enregistré" (green), with a 10 s countdown before the page saves it and shares it on
//   AniSkip. "Annuler" is offered at every step.
// A known interval can be redone: "Refaire" next to "Passer…" (the old one is put back if
// cancelled), or "Refaire" in the popup's episode list: the page then hides the old interval, so
// the usual "Début de…" is offered, and passes it along so the new one can replace it on AniSkip.

(() => {
  if (window.top === window) return;
  const VOIR = /^https:\/\/([\w-]+\.)?voiranime\.cx$/;
  // "null" = an ancestor hidden by a referrer policy (players sometimes nest frames)
  const ancestors = [...(location.ancestorOrigins || [])];
  if (!ancestors.some((o) => VOIR.test(o) || o === "null")) return;

  const OP_UNTIL = 6 * 60; // "start of the opening" button during the first minutes
  const ED_FROM = 6 * 60; // "start of the ending" button during the last minutes
  const MIN_SONG = 20; // seconds, shorter marks are rejected
  const MAX_SONG = 180; // seconds, longer marks are rejected
  const REACTION = 0.5; // seconds, clicks come a bit late
  const MIN_EPISODE = 5 * 60; // ignore shorter videos (ads, previews)
  const UNDO = 10; // seconds to cancel before the interval is sent
  const NAMES = { op: "l'opening", ed: "l'ending" };
  const NEXT_IN = 8; // seconds before the next episode starts by itself (autoplay)
  const TIER_NAMES = { bronze: "Bronze", silver: "Argent", gold: "Or", platinum: "Platine", legend: "Légendaire" };

  let video = null;
  let segments = null; // null until the page answered
  let share = false; // whether the page will share marked times on AniSkip
  const dismissed = new Set(); // buttons closed with the cross, by key
  let redo = null; // { type, old } waiting for "Début de…" while redoing a known interval
  const toReplace = {}; // type -> old interval, for redos asked from the popup
  let recording = null; // { type, start, old } between the two clicks
  let pending = null; // { seg, old, left, timer } while the undo countdown runs
  let notice = null; // { text, tone, icon, until } short message
  let host, pill, btn, label, cancel, close;
  // Autoplay (setting, sent by the page): { on, next: a next episode exists, start: play at once }
  let auto = { on: false, next: false, start: false };
  let autoDone = false; // this episode's end was handled (marked as watched, countdown offered)
  let countdown = null; // { left, timer } before the next episode

  // Ask the page until it answers (its script may load after this one).
  let tries = 0;
  const hello = setInterval(() => {
    if (segments || ++tries > 30) return clearInterval(hello);
    // Any <video>: the player may not have loaded the episode yet (autoplay starts it, see "info")
    if (findVideo() || document.querySelector("video, .captcha-gate")) window.top.postMessage({ vaSkip: "hello" }, "*");
  }, 1000);

  window.addEventListener("message", (e) => {
    if (!VOIR.test(e.origin) || !e.data) return;
    if (e.data.vaSkip === "info" && !segments) {
      segments = Array.isArray(e.data.segments) ? e.data.segments : [];
      share = !!e.data.share;
      for (const r of Array.isArray(e.data.redo) ? e.data.redo : []) if (NAMES[r.type] && r.old) toReplace[r.type] = r.old;
      auto = { on: !!e.data.autoplay, next: !!e.data.hasNext, start: !!e.data.autostart };
      // Full screen kept through the next episode (player-main.js)
      if (auto.on) document.documentElement.setAttribute("data-va-fs", "1");
      if (auto.start) startPlaying();
      if (e.data.download) clickDownload();
      // The player may swap its <video> (quality change, ad then episode): keep following it.
      setInterval(findVideo, 1000);
      update();
    } else if (e.data.vaSkip === "dlcaught") {
      caught = true;
      say("Page de téléchargement trouvée : coche « Je ne suis pas un robot »", "saved", 8000);
    } else if (e.data.vaSkip === "saved") {
      const name = NAMES[e.data.type];
      say(e.data.shared ? `Temps de ${name} partagés sur AniSkip, merci !` : `Temps de ${name} enregistrés`, "saved");
      // Then each achievement this unlocked, one after the other.
      const unlocked = Array.isArray(e.data.unlocked) ? e.data.unlocked : [];
      unlocked.forEach((a, i) =>
        setTimeout(() => say(`Succès débloqué : ${a.name}${TIER_NAMES[a.tier] ? " · " + TIER_NAMES[a.tier] : ""}`, "trophy", 4000, LUCIDE[a.icon] ? a.icon : "trophy"), 3000 + i * 4000)
      );
    }
  });

  function findVideo() {
    const v = [...document.querySelectorAll("video")].find((v) => v.duration > MIN_EPISODE);
    if (v && v !== video) {
      if (video) {
        video.removeEventListener("timeupdate", update);
        video.removeEventListener("ended", update);
      }
      video = v;
      video.addEventListener("timeupdate", update);
      video.addEventListener("ended", update);
    }
    return video;
  }

  // What the pill should show right now, or null.
  // tone: skip (orange) | mark (neutral) | rec (red) | saved (green) | error
  function current() {
    if (pending) {
      const what = share ? "partage sur AniSkip" : "enregistrement";
      return { tone: "saved", icon: "check", text: `Enregistré · ${what} dans ${pending.left} s`, alt: ["Annuler", cancelPending] };
    }
    if (recording) {
      const t = Math.max(0, video.currentTime - recording.start);
      return {
        tone: "rec",
        icon: "square",
        text: `Fin de ${NAMES[recording.type]} · ${clock(t)}`,
        run: markEnd,
        alt: ["Annuler", cancelRecording],
      };
    }
    if (redo)
      return {
        tone: "mark",
        icon: "flag",
        text: `Début de ${NAMES[redo.type]}`,
        run: () => markStart(redo.type),
        alt: ["Annuler", cancelRedo],
      };
    if (countdown)
      return {
        tone: "next",
        icon: "skip-forward",
        text: `Épisode suivant dans ${countdown.left} s`,
        run: goNext,
        alt: ["Annuler", cancelNext],
      };
    if (notice && Date.now() < notice.until) return { tone: notice.tone, icon: notice.icon, text: notice.text };
    if (!video || !segments) return null;

    const t = video.currentTime;
    const d = video.duration;
    const seg = segments.find((s) => t >= s.start && t < s.end - 1);
    if (seg)
      return dismissed.has(seg.start)
        ? null
        : {
            key: seg.start,
            tone: "skip",
            icon: "skip-forward",
            text: `Passer ${NAMES[seg.type] || "le générique"}`,
            run: () => (video.currentTime = seg.end),
            alt: NAMES[seg.type] && ["Refaire", () => startRedo(seg.type)],
          };

    // Unknown for this episode: let the viewer mark it.
    const known = (type) => segments.some((s) => s.type === type);
    if (!known("op") && !dismissed.has("op") && t > 1 && t < OP_UNTIL)
      return { key: "op", tone: "mark", icon: "flag", text: "Début de l'opening", run: () => markStart("op") };
    if (!known("ed") && !dismissed.has("ed") && t > d - ED_FROM && t < d - 30)
      return { key: "ed", tone: "mark", icon: "flag", text: "Début de l'ending", run: () => markStart("ed") };
    return null;
  }

  // Forget the known interval of this type and offer to mark it again, wherever we are.
  function startRedo(type) {
    if (recording || pending) return;
    const old = segments.find((s) => s.type === type) || (redo && redo.old);
    if (old) segments.splice(segments.indexOf(old), 1);
    redo = { type, old };
    notice = null;
    update();
  }

  function cancelRedo() {
    if (redo.old) segments.push(redo.old);
    redo = null;
    say("Annulé, l'ancien est conservé", "mark");
  }

  function markStart(type) {
    recording = { type, start: Math.max(0, video.currentTime - REACTION), old: (redo && redo.old) || toReplace[type] };
    redo = null;
    update();
  }

  function markEnd() {
    const { type, start, old } = recording;
    const end = Math.min(video.currentTime - REACTION, video.duration);
    recording = null;
    const len = end - start;
    if (len < MIN_SONG || len > MAX_SONG) {
      if (old) redo = { type, old }; // still redoing: offer "Début de…" again
      return say(
        len < MIN_SONG ? `Trop court (${clock(Math.max(0, len))}), recommence` : `Trop long (${clock(len)}), recommence`,
        "error"
      );
    }
    const seg = { type, start, end };
    segments.push(seg);
    pending = { seg, old, left: UNDO };
    pending.timer = setInterval(() => {
      if (--pending.left > 0) return update();
      clearInterval(pending.timer);
      const replaces = old && old.skipId;
      window.top.postMessage({ vaSkip: "submit", ...seg, episodeLength: video.duration, replaces }, "*");
      pending = null;
      update();
    }, 1000);
    update();
  }

  function cancelRecording() {
    if (recording.old) segments.push(recording.old);
    recording = null;
    say("Marquage annulé", "mark");
  }

  function cancelPending() {
    clearInterval(pending.timer);
    segments.splice(segments.indexOf(pending.seg), 1);
    if (pending.old) segments.push(pending.old);
    pending = null;
    say("Annulé, rien n'est enregistré", "mark");
  }

  function say(text, tone, ms = 3000, icon = tone === "error" ? "x" : "check") {
    notice = { text, tone, icon, until: Date.now() + ms };
    update();
    setTimeout(update, ms + 100);
  }

  function clock(s) {
    s = Math.round(s);
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  }

  // ---- Autoplay ----

  // The ending starts (or the video ends, when the ending isn't known): the episode is watched,
  // and the next one starts after a short countdown.
  function checkEnd() {
    if (!auto.on || autoDone || !video || !segments || recording || pending || redo) return;
    const d = video.duration;
    if (!d || d < MIN_EPISODE) return;
    const ed = segments.find((s) => s.type === "ed");
    const t = video.currentTime;
    if (!(video.ended || t >= d - 1 || (ed && t >= ed.start - 0.5))) return;
    autoDone = true;
    window.top.postMessage({ vaAuto: "watched" }, "*");
    if (!auto.next) return say("Épisode marqué comme vu · c'était le dernier sorti", "saved", 5000);
    countdown = { left: NEXT_IN };
    countdown.timer = setInterval(() => {
      if (--countdown.left <= 0) return goNext();
      update();
    }, 1000);
  }

  function goNext() {
    if (countdown) clearInterval(countdown.timer);
    countdown = null;
    window.top.postMessage({ vaAuto: "next" }, "*");
    say("Épisode suivant…", "next", 15000, "skip-forward");
  }

  function cancelNext() {
    clearInterval(countdown.timer);
    countdown = null;
    say("Épisode suivant annulé", "mark");
  }

  // "Télécharger" shortcut of the app: click the player's own download arrow (Moon...), which opens
  // the site's download page. The player builds its controls late, so keep looking for a while.
  // JW Player listens to pointer events, not only "click": send the whole sequence
  function press(el) {
    const r = el.getBoundingClientRect();
    const at = { bubbles: true, cancelable: true, composed: true, view: window, button: 0, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
    for (const t of ["pointerover", "mouseover", "pointerdown", "mousedown", "pointerup", "mouseup", "click"])
      el.dispatchEvent(new (t.startsWith("pointer") ? PointerEvent : MouseEvent)(t, { ...at, pointerType: "mouse", isPrimary: true }));
  }

  let caught = false; // the player tried to open something after the arrow was clicked
  function clickDownload() {
    const SELECTORS = [
      '[class*="download" i]:not(a[href=""])',
      '[aria-label*="download" i]',
      '[aria-label*="télécharg" i]',
      '[title*="download" i]',
      '[title*="télécharg" i]',
      '[data-original-title*="download" i]',
      'a[href*="/download/"]',
    ].join(",");
    let tries = 0;
    let waited = 0;
    const look = setInterval(() => {
      // Moon's start screen ("click play to verify you're human"): clicked for the viewer, as they
      // asked. If the player ignores a scripted click, the notice asks them to do it.
      const gate = document.querySelector(".captcha-gate__play, .captcha-gate button");
      if (gate) {
        tries = 0;
        if (!gate.dataset.vaClicked || Date.now() - Number(gate.dataset.vaClicked) > 4000) {
          gate.dataset.vaClicked = Date.now();
          gate.click();
        }
        return say("Clique sur Play si le lecteur ne démarre pas, puis le téléchargement se lance", "mark", 1500, "flag");
      }
      // The download arrow is greyed out until the episode plays: start it first (JW Player's
      // big play button / API), then wait for a couple of seconds of video.
      const vid = findVideo() || document.querySelector("video");
      if ((!vid || vid.paused || vid.currentTime < 2) && waited < 12) {
        tries = Math.max(0, tries - 1); // waiting for playback doesn't use up the search time
        waited++;
        // Chrome only lets a video start alone when it is muted (the background tab is silent anyway)
        if (vid) vid.muted = true;
        document.documentElement.setAttribute("data-va-mute", "1");
        document.dispatchEvent(new CustomEvent("va-play"));
        const big = document.querySelector(".jw-display-icon-display, .jw-icon-display, .jw-icon-playback");
        if (big && !(vid && !vid.paused) && waited % 3 === 1) press(big);
        return;
      }
      // (Still not playing after 12 s: the arrow is tried anyway.)
      // JW Player's download control: <div class="jw-icon jw-icon-download"> holding the "Download" tooltip
      const tip = document.querySelector(".jw-tooltip-download");
      const found =
        document.querySelector(".jw-icon-download") ||
        (tip && (tip.closest(".jw-icon, [role=button], button") || tip.parentElement)) ||
        [...document.querySelectorAll(SELECTORS)].find((e) => !host || !host.contains(e));
      if (found) {
        clearInterval(look);
        document.documentElement.setAttribute("data-va-dl", "1"); // see player-main.js
        press(found);
        const cls = (found.className && found.className.toString().split(/\s+/).slice(0, 3).join(".")) || "";
        say(`Flèche cliquée (${found.tagName.toLowerCase()}${cls ? "." + cls : ""})`, "saved", 6000);
        setTimeout(() => {
          if (!caught) say("Le lecteur n'a rien ouvert après le clic", "error", 8000);
        }, 2500);
        console.log("VA Tracker: flèche de téléchargement cliquée", found);
        return;
      }
      if (++tries > 15 && document.querySelector("video")) {
        clearInterval(look);
        say("Pas de flèche de téléchargement dans ce lecteur", "error", 5000);
      } else if (tries > 15) clearInterval(look);
    }, 1000);
  }

  // Next episode opened by autoplay: start it without a click (retried while the player loads)
  function startPlaying() {
    let tries = 0;
    const go = setInterval(() => {
      const v = findVideo();
      if ((v && !v.paused) || ++tries > 25) return clearInterval(go);
      document.dispatchEvent(new CustomEvent("va-play"));
    }, 1000);
  }

  function update() {
    checkEnd();
    const action = current();
    if (!action) return host && (host.hidden = true);
    if (!host) build();
    placeHost();
    if (btn.dataset.icon !== action.icon) {
      btn.querySelector("svg")?.remove();
      btn.prepend(lucide(action.icon, 16));
      btn.dataset.icon = action.icon;
    }
    host.dataset.key = action.key ?? "";
    pill.className = "pill " + action.tone;
    label.textContent = action.text;
    btn.onclick = action.run || null;
    btn.disabled = !action.run;
    cancel.hidden = !action.alt;
    if (action.alt) {
      cancel.textContent = action.alt[0];
      cancel.onclick = action.alt[1];
    }
    close.hidden = action.key === undefined; // only offers can be hidden, not a step in progress
    host.hidden = false;
  }

  // In fullscreen only the fullscreen element is drawn: the button must live inside it.
  function placeHost() {
    const fs = document.fullscreenElement || document.webkitFullscreenElement;
    const parent = fs && fs.tagName !== "VIDEO" ? fs : document.body || document.documentElement;
    if (host.parentNode !== parent) parent.appendChild(host);
  }

  function build() {
    host = document.createElement("div");
    host.style.cssText = "position:fixed;right:24px;bottom:72px;z-index:2147483647;";
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `
      <style>
        :host { all: initial; }
        :host([hidden]) { display: none; }
        [hidden] { display: none !important; }
        .pill {
          display: flex; align-items: center; gap: 4px; padding: 4px;
          background: rgba(20, 11, 6, .55);
          backdrop-filter: blur(18px) saturate(170%);
          -webkit-backdrop-filter: blur(18px) saturate(170%);
          border: 1px solid rgba(255,255,255,.16); border-radius: 999px;
          box-shadow: inset 0 1px 0 rgba(255,255,255,.22), 0 10px 30px rgba(0,0,0,.4);
          font: 600 14px/1 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
          animation: in .3s cubic-bezier(.2,.9,.3,1.2);
        }
        @keyframes in { from { transform: translateY(12px); opacity: 0; } }
        svg { display: block; flex-shrink: 0; }
        button { font: inherit; cursor: pointer; border: 0; padding: 0; }
        button:disabled { cursor: default; }
        .main {
          display: inline-flex; align-items: center; gap: 8px;
          padding: 10px 16px 10px 12px; border-radius: 999px; color: #fff;
          box-shadow: inset 0 1px 0 rgba(255,255,255,.35);
          transition: filter .2s, background .3s;
          font-variant-numeric: tabular-nums;
        }
        .main:not(:disabled):hover { filter: brightness(1.1); }
        /* AniSkip / saved interval: skip it */
        .skip .main { background: linear-gradient(145deg, rgba(251,146,60,.95), rgba(234,88,12,.95)); }
        /* Unknown: mark the start */
        .mark .main { color: #fff7f0; background: rgba(255,255,255,.12); box-shadow: inset 0 0 0 1px rgba(255,255,255,.28); }
        /* Between the two clicks */
        .rec .main { background: linear-gradient(145deg, rgba(248,113,113,.95), rgba(220,38,38,.95)); }
        .rec .main svg { animation: blink 1s ease-in-out infinite; fill: currentColor; }
        @keyframes blink { 50% { opacity: .35; } }
        /* Saved */
        .saved .main { background: linear-gradient(145deg, rgba(74,222,128,.95), rgba(22,163,74,.95)); }
        /* Autoplay: next episode */
        .next .main { background: linear-gradient(145deg, rgba(251,146,60,.95), rgba(234,88,12,.95)); box-shadow: inset 0 1px 0 rgba(255,255,255,.35), 0 0 22px rgba(249,115,22,.5); }
        .error .main { background: rgba(127,29,29,.9); }
        /* Achievement unlocked */
        .trophy .main {
          color: #422006;
          background: linear-gradient(145deg, rgba(253,224,71,.97), rgba(234,179,8,.97));
          box-shadow: inset 0 1px 0 rgba(255,255,255,.5), 0 0 24px rgba(250,204,21,.45);
        }
        .cancel {
          padding: 10px 14px; border-radius: 999px; color: #fff7f0;
          background: rgba(255,255,255,.1); box-shadow: inset 0 0 0 1px rgba(255,255,255,.2);
        }
        .cancel:hover { background: rgba(255,255,255,.2); }
        .close {
          display: grid; place-items: center; width: 28px; height: 28px; border-radius: 50%;
          background: none; color: rgba(255,237,222,.6);
        }
        .close:hover { background: rgba(255,255,255,.14); color: #fff; }
      </style>
      <div class="pill">
        <button class="main"><span></span></button>
        <button class="cancel">Annuler</button>
        <button class="close" title="Masquer"></button>
      </div>`;
    pill = root.querySelector(".pill");
    btn = root.querySelector(".main");
    label = root.querySelector(".main span");
    cancel = root.querySelector(".cancel");
    close = root.querySelector(".close");
    close.append(lucide("x", 14));
    close.addEventListener("click", () => {
      const key = host.dataset.key;
      dismissed.add(key === "op" || key === "ed" ? key : Number(key));
      host.hidden = true;
    });
    // Clicks on the pill must not reach the player (play/pause on click).
    for (const type of ["click", "mousedown", "mouseup", "pointerdown", "pointerup", "dblclick"])
      host.addEventListener(type, (e) => e.stopPropagation());
    document.addEventListener("fullscreenchange", placeHost);
    document.addEventListener("webkitfullscreenchange", placeHost);
  }

  // ---- Ad click-catchers ----
  // Some players lay invisible layers over the video (empty divs, a transparent image), each
  // opening an ad on the first tap and then going away: 3 layers = 3 taps before the episode
  // starts. They are made to let taps through, so the first tap reaches the player.
  setInterval(unblockPlayer, 700);

  function unblockPlayer() {
    const v = document.querySelector("video");
    if (!v) return;
    const box = v.getBoundingClientRect();
    if (box.width < 50 || box.height < 50) return;
    const x = Math.min(Math.max(box.left + box.width / 2, 0), innerWidth - 1);
    const y = Math.min(Math.max(box.top + box.height / 2, 0), innerHeight - 1);
    // Top to bottom; layers already let through are not listed again
    for (const e of document.elementsFromPoint(x, y)) {
      if (e === v || e.contains(v) || inPlayer(e, v)) return; // reached the player and its controls
      if (host && host.contains(e)) continue;
      if (isCatcher(e, box)) e.style.setProperty("pointer-events", "none", "important");
    }
  }

  // Part of the player (controls, play button): shares a container with the video below <body>
  function inPlayer(e, v) {
    for (let a = e.parentElement; a && a !== document.body && a !== document.documentElement; a = a.parentElement)
      if (a.contains(v)) return true;
    return false;
  }

  // Empty (an empty div or a lone image), positioned, and covering most of the video. Real
  // buttons have something inside (icon, text), and are left alone.
  function isCatcher(e, box) {
    if (e.children.length || e.textContent.trim()) return false;
    const cs = getComputedStyle(e);
    if (cs.position !== "absolute" && cs.position !== "fixed") return false;
    const r = e.getBoundingClientRect();
    const w = Math.min(r.right, box.right) - Math.max(r.left, box.left);
    const h = Math.min(r.bottom, box.bottom) - Math.max(r.top, box.top);
    return w > 0 && h > 0 && w * h >= 0.5 * box.width * box.height;
  }
})();
