// Runs on voiranime.cx episode pages: /anime/<anime-slug>/<episode-slug>/
// On arrival, asks whether the previously opened episode of this anime was finished.

(async () => {
  const parts = location.pathname.split("/").filter(Boolean);
  if (parts[0] !== "anime" || parts.length < 3) return; // not an episode page

  const slug = parts[1];
  let current; // { num } of the episode on screen (changes when autoplay opens the next one)
  let anime;
  let pillHost = null; // the bottom-right button / question, replaced on the next episode
  let renderPill = null; // (seen) → redraws the "Marquer l'ép. N comme vu" button

  // Autoplay setting (popup): episodes marked as watched at the ending, then the next one opens
  // by itself, in the same page (the player is swapped: full screen and sound stay).
  const AUTO = "opt:autoplay";
  let autoOn = !!(await chrome.storage.sync.get(AUTO))[AUTO];
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "sync" && changes[AUTO]) autoOn = !!changes[AUTO].newValue;
  });
  let autostart = false; // the player on screen was opened by autoplay: start it without a click
  let sources = null; // players of the episode opened by autoplay (the page's own list is the old one)
  setupAutoplay();
  // Chromecast (Android app, Caster.java): the TV plays the video, so the app follows its
  // progress and asks this page for the skip times, the marking and the next episode.
  if (typeof VAPage !== "undefined")
    window.vaCast = {
      state: () =>
        JSON.stringify({
          num: current ? current.num : null,
          segments: VASkip.segments,
          autoplay: autoOn,
          hasNext: !!document.querySelector("a.next_page"),
        }),
      watched: () => current && markWatched(),
      next: () => goNext(),
    };
  // The player's download arrow tried to open something (player-main.js): open it in a background tab
  window.addEventListener("message", (e) => {
    const d = e.data && e.data.vaDl;
    if (!d || !e.source || e.source === window || location.hash !== "#va-dl") return;
    e.source.postMessage({ vaSkip: "dlcaught", host: new URL(d.url).host + new URL(d.url).pathname.slice(0, 30) }, "*");
    // In the Android app there is no background tab: the page itself goes to the download page
    if (typeof VAPage !== "undefined") setTimeout(() => (location.href = d.url), 1500);
    else chrome.runtime.sendMessage({ va: "open-bg", url: d.url });
  });

  await enterEpisode();

  async function enterEpisode() {
    const epSlug = location.pathname.split("/").filter(Boolean)[2];
    current = readEpisode(epSlug);
    if (!current) return;

    // Opening/ending skip button in the player iframe (see skip.js / player.js), and autoplay
    VASkip.serve({ slug, title: readTitle() || slug, num: current.num }, () => ({
      autoplay: autoOn,
      hasNext: !!document.querySelector("a.next_page"),
      autostart,
      // Opened from the app's "Télécharger" shortcut: the player clicks its own download arrow
      download: location.hash === "#va-dl",
    }));

    anime = (await VA.get(slug)) || {
      slug,
      title: "",
      url: location.origin + "/anime/" + slug + "/",
      cover: "",
      lang: "",
      finished: false,
      lastVisited: null,
      watched: {},
    };

    // Refresh metadata from the page every visit.
    anime.title = readTitle() || anime.title || slug;
    const coverUrl = readCover();
    if (coverUrl && (coverUrl !== anime.coverUrl || !anime.cover)) {
      // The site blocks its images outside its own pages (hotlink protection),
      // so download the cover here and keep a small copy as a data URL.
      const thumb = await makeThumbnail(coverUrl);
      if (thumb) {
        anime.cover = thumb;
        anime.coverUrl = coverUrl;
      }
    }
    anime.lang = /-vf\/?$/i.test(location.pathname) ? "VF" : "VOSTFR";

    // Which episode should we ask about?
    // 1. The episode opened just before this one (any navigation: next button, selector, new day...)
    // 2. Otherwise (first visit of this anime), the previous episode linked on the page.
    // A long series started late (episode 1102 of One Piece): the question is about all the
    // episodes before it, marked as seen before at once ("upTo").
    let candidate = null;
    let range = false;
    // (only an earlier episode: going back to episode 74 after opening 387 isn't a question about 387)
    if (anime.lastVisited && parseFloat(anime.lastVisited.num) < parseFloat(current.num)) {
      candidate = anime.lastVisited;
    } else if (!anime.lastVisited) {
      const prev = document.querySelector("a.prev_page");
      if (prev && prev.title) candidate = { num: normalizeNum(prev.title.trim()), url: prev.href };
      range = !!candidate && parseFloat(candidate.num) > 1 && !VA.seenCount(anime);
    }

    // Remember where we are, with the link to the next episode (used by the "Continuer" button).
    const next = document.querySelector("a.next_page");
    anime.lastVisited = { num: current.num, url: location.href, nextUrl: next ? next.href : null };
    await VA.save(anime);

    if (!candidate || anime.finished || VA.seen(anime, candidate.num)) return showPill();

    showPrompt(anime, candidate, range, async (yes) => {
      if (yes && range) {
        const fresh = (await VA.get(slug)) || anime;
        fresh.upTo = Math.floor(parseFloat(candidate.num));
        await VA.save(fresh);
      } else if (yes) {
        const fresh = (await VA.get(slug)) || anime;
        fresh.watched[candidate.num] = {
          url: candidate.url,
          // The episode right after the candidate: if we came from it in order, it's the current page.
          nextUrl: candidate.nextUrl || location.href,
          at: Date.now(),
        };
        await VA.save(fresh);
      }
      showPill();
    });
  }

  // ---------------------------------------------------------------------------
  // Autoplay: messages from the player (player.js / player-main.js)

  function setupAutoplay() {
    // Full screen of the frame around the player (see player-main.js): kept when the player is swapped
    const style = document.createElement("style");
    style.textContent = `
      #chapter-video-frame:fullscreen { display: flex; align-items: center; justify-content: center; background: #000; }
      #chapter-video-frame:fullscreen p { margin: 0; width: 100%; height: 100%; }
      #chapter-video-frame:fullscreen iframe { width: 100% !important; height: 100% !important; border: 0; }`;
    document.documentElement.appendChild(style);

    window.addEventListener("message", (e) => {
      if (!e.data || !e.source || e.source === window || !autoOn) return;
      const box = document.getElementById("chapter-video-frame");
      if (e.data.vaFs === "toggle") {
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
        else if (box) box.requestFullscreen().catch((err) => console.warn("VA Tracker: full screen", err));
      } else if (e.data.vaFs === "exit") {
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      } else if (e.data.vaAuto === "watched") {
        markWatched();
      } else if (e.data.vaAuto === "next") {
        goNext();
      }
    });

    // After a swap, the site's player list (thisChapterSources) is the previous episode's:
    // changing the player uses the new episode's list instead.
    window.addEventListener(
      "change",
      (e) => {
        if (!sources || !e.target.matches || !e.target.matches("select.host-select")) return;
        const src = playerSrc(sources, e.target.value);
        if (!src) return;
        e.stopImmediatePropagation();
        for (const sel of document.querySelectorAll("select.host-select")) sel.value = e.target.value;
        const frame = document.querySelector("#chapter-video-frame iframe");
        if (frame) frame.src = src;
      },
      true
    );
    // Back after a swap: the address changed but not the page, reload it
    window.addEventListener("popstate", () => sources && location.reload());
  }

  async function markWatched() {
    const fresh = (await VA.get(slug)) || anime;
    if (!VA.seen(fresh, current.num)) {
      const next = document.querySelector("a.next_page");
      fresh.watched[current.num] = { url: location.href, nextUrl: next ? next.href : null, at: Date.now() };
      await VA.save(fresh);
    }
    if (renderPill) renderPill(true);
  }

  // The next episode in this page: its player replaces the current one (same player site if
  // it has one), so full screen and sound stay. Anything unexpected: plain page load.
  async function goNext() {
    const link = document.querySelector("a.next_page");
    if (!link) return;
    const url = link.href;
    try {
      const html = await (await fetch(url, { credentials: "include" })).text();
      const doc = new DOMParser().parseFromString(html, "text/html");
      const m = html.match(/var\s+thisChapterSources\s*=\s*(\{.*?\});/s);
      const list = m ? JSON.parse(m[1]) : null;
      const sel = document.querySelector("select.host-select");
      const src = list && playerSrc(list, sel && sel.value);
      const old = document.querySelector("#chapter-video-frame iframe");
      if (!src || !old) throw new Error("player not found");

      sources = list;
      autostart = true;
      history.pushState({ va: "autoplay" }, "", url);
      document.title = doc.title;
      syncNav(doc);
      const frame = document.createElement("iframe");
      for (const a of old.attributes) frame.setAttribute(a.name, a.value);
      frame.setAttribute("allow", "autoplay; fullscreen"); // play without a click, with sound
      frame.src = src;
      const entered = enterEpisode(); // serves the new episode's skip times before the player asks
      old.replaceWith(frame);
      await entered;
    } catch (err) {
      console.warn("VA Tracker: autoplay", err);
      location.href = url;
    }
  }

  // Player address for a player name ("LECTEUR VOE"), else the first one
  function playerSrc(list, name) {
    const code = list[name] || Object.values(list)[0];
    if (!code) return null;
    const frame = new DOMParser().parseFromString(code, "text/html").querySelector("iframe");
    return frame ? frame.getAttribute("src") : null;
  }

  // Links and selectors of the page, from the next episode's page
  function syncNav(doc) {
    for (const cls of ["next_page", "prev_page"]) {
      const fresh = doc.querySelector("a." + cls);
      for (const a of document.querySelectorAll("a." + cls)) {
        if (!fresh) a.remove();
        else {
          a.href = fresh.getAttribute("href");
          a.title = fresh.title;
        }
      }
    }
    for (const cls of ["single-chapter-select", "host-select"]) {
      const fresh = doc.querySelector("select." + cls);
      if (!fresh) continue;
      for (const sel of document.querySelectorAll("select." + cls)) {
        const keep = cls === "host-select" ? sel.value : null; // same player site as before
        sel.innerHTML = fresh.innerHTML;
        if (keep && [...sel.options].some((o) => o.value === keep)) sel.value = keep;
      }
    }
    const chap = document.getElementById("wp-manga-current-chap");
    const freshChap = doc.getElementById("wp-manga-current-chap");
    if (chap && freshChap) {
      chap.value = freshChap.value;
      chap.dataset.id = freshChap.dataset.id;
    }
  }

  function readEpisode(epSlug) {
    // Prefer the selected entry of the episode dropdown (exact number as shown by the site).
    const sel = document.querySelector("select.single-chapter-select option[selected]");
    if (sel && sel.textContent.trim()) return { num: normalizeNum(sel.textContent.trim()) };
    // Fallback: "...-13-vostfr" / "...-12-5-vf"
    const m = epSlug.match(/-(\d+(?:[.-]\d+)?)-(?:vostfr|vf)$/i) || epSlug.match(/-(\d+)$/);
    return m ? { num: normalizeNum(m[1].replace("-", ".")) } : null;
  }

  function normalizeNum(s) {
    const n = parseFloat(s.replace(",", "."));
    return isNaN(n) ? s : String(n);
  }

  function readTitle() {
    const crumbs = document.querySelectorAll(".breadcrumb li a");
    if (crumbs.length >= 2) return crumbs[1].textContent.trim();
    return "";
  }

  function readCover() {
    const og = document.querySelector('meta[property="og:image"]');
    return og ? og.content : "";
  }

  async function makeThumbnail(url) {
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const bmp = await createImageBitmap(await res.blob());
      const w = 160;
      const h = Math.round((bmp.height / bmp.width) * w);
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      canvas.getContext("2d").drawImage(bmp, 0, 0, w, h);
      return canvas.toDataURL("image/jpeg", 0.8);
    } catch {
      return null;
    }
  }

  // Small button to mark the episode on screen as watched right away
  // (e.g. the latest episode out: there is no "next" page to trigger the question).
  async function showPill() {
    if (pillHost) pillHost.remove();
    const host = document.createElement("div");
    pillHost = host;
    host.style.cssText = "position:fixed;right:20px;bottom:20px;z-index:2147483647;";
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `
      <style>
        :host { all: initial; }
        .pill {
          display: flex; align-items: center; gap: 2px; padding: 4px;
          background: rgba(20, 11, 6, .55);
          backdrop-filter: blur(18px) saturate(170%);
          -webkit-backdrop-filter: blur(18px) saturate(170%);
          border: 1px solid rgba(255,255,255,.16); border-radius: 999px;
          box-shadow: inset 0 1px 0 rgba(255,255,255,.22), 0 10px 30px rgba(0,0,0,.4);
          font: 600 13px/1 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
          animation: in .3s cubic-bezier(.2,.9,.3,1.2);
        }
        @keyframes in { from { transform: translateY(16px); opacity: 0; } }
        svg { display: block; flex-shrink: 0; }
        button { font: inherit; cursor: pointer; border: 0; padding: 0; }
        .mark {
          display: inline-flex; align-items: center; gap: 7px;
          padding: 8px 14px 8px 10px; border-radius: 999px;
          color: #fff7f0; background: rgba(255,255,255,.08);
          transition: background .2s, filter .2s;
        }
        .mark:hover { background: rgba(255,255,255,.16); }
        .mark.done {
          color: #fff;
          background: linear-gradient(145deg, rgba(251,146,60,.95), rgba(234,88,12,.95));
          box-shadow: inset 0 1px 0 rgba(255,255,255,.35);
        }
        .mark.done:hover { filter: brightness(1.08); }
        .close {
          display: grid; place-items: center; width: 26px; height: 26px; border-radius: 50%;
          background: none; color: rgba(255,237,222,.6);
        }
        .close:hover { background: rgba(255,255,255,.14); color: #fff; }
      </style>
      <div class="pill">
        <button class="mark"></button>
        <button class="close" title="Masquer"></button>
      </div>`;
    const mark = root.querySelector(".mark");
    root.querySelector(".close").append(lucide("x", 14));
    root.querySelector(".close").addEventListener("click", () => host.remove());

    let before = false; // in the episodes seen before: changed in the popup only
    const render = (seen) => {
      mark.className = "mark" + (seen ? " done" : "");
      mark.title = before
        ? `Compris dans les épisodes 1 à ${anime.upTo} déjà vus (modifiable dans la popup)`
        : seen
          ? "Retirer des épisodes vus"
          : "Ajouter l'anime à ta liste et marquer cet épisode comme vu";
      mark.replaceChildren(
        lucide(seen ? "circle-check-big" : "circle-plus", 16),
        seen ? `Épisode ${current.num} vu` : `Marquer l'ép. ${current.num} comme vu`
      );
    };
    mark.addEventListener("click", async () => {
      const fresh = (await VA.get(slug)) || anime;
      if (!fresh.watched[current.num] && VA.seen(fresh, current.num)) return;
      const seen = !!fresh.watched[current.num];
      if (seen) delete fresh.watched[current.num];
      else {
        const next = document.querySelector("a.next_page");
        fresh.watched[current.num] = { url: location.href, nextUrl: next ? next.href : null, at: Date.now() };
      }
      await VA.save(fresh);
      render(!seen);
    });

    renderPill = render;
    const fresh = (await VA.get(slug)) || anime;
    before = !fresh.watched[current.num] && VA.seen(fresh, current.num);
    if (before) anime.upTo = fresh.upTo;
    render(VA.seen(fresh, current.num));
    document.body.appendChild(host);
  }

  // range: about the episodes 1 to ep (seen before), not ep alone
  function showPrompt(anime, ep, range, onAnswer) {
    if (pillHost) pillHost.remove();
    const host = document.createElement("div");
    pillHost = host;
    host.style.cssText = "position:fixed;right:20px;bottom:20px;z-index:2147483647;";
    const root = host.attachShadow({ mode: "open" });

    root.innerHTML = `
      <style>
        :host { all: initial; }
        .card {
          position: relative; overflow: hidden;
          display: flex; gap: 14px; align-items: center;
          width: 350px; padding: 14px;
          color: #fff7f0;
          background:
            radial-gradient(circle at 0% 0%, rgba(249,115,22,.35), transparent 55%),
            radial-gradient(circle at 100% 100%, rgba(194,65,12,.35), transparent 55%),
            rgba(20, 11, 6, .45);
          backdrop-filter: blur(22px) saturate(170%);
          -webkit-backdrop-filter: blur(22px) saturate(170%);
          border: 1px solid rgba(255,255,255,.16);
          border-radius: 22px;
          box-shadow: inset 0 1px 0 rgba(255,255,255,.25), 0 16px 44px rgba(0,0,0,.45);
          font: 14px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
          animation: in .35s cubic-bezier(.2,.9,.3,1.2);
        }
        @keyframes in { from { transform: translateY(24px) scale(.97); opacity: 0; } }
        svg { display: block; flex-shrink: 0; }
        .cover {
          width: 64px; height: 90px; object-fit: cover; border-radius: 14px; flex-shrink: 0;
          display: grid; place-items: center; color: rgba(255,237,222,.62);
          background: rgba(255,255,255,.08);
          box-shadow: 0 6px 18px rgba(0,0,0,.4), 0 0 0 1px rgba(255,255,255,.14);
        }
        .body { flex: 1; min-width: 0; }
        .title { font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding-right: 22px; text-shadow: 0 1px 8px rgba(0,0,0,.4); }
        .meta { display: flex; align-items: center; gap: 6px; color: rgba(255,237,222,.7); font-size: 12px; margin: 4px 0 8px; }
        .pill {
          padding: 1px 8px; border-radius: 999px; font-size: 11px; font-weight: 700;
          background: rgba(249,115,22,.22); color: #fed7aa; border: 1px solid rgba(251,146,60,.35);
        }
        .q { margin-bottom: 10px; }
        .q b { color: #fed7aa; }
        .btns { display: flex; gap: 8px; }
        button { font: inherit; cursor: pointer; border: 0; }
        .yes, .no {
          flex: 1; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
          padding: 8px 0; border-radius: 999px; font-weight: 700; transition: filter .2s, background .2s;
        }
        .yes {
          color: #fff;
          background: linear-gradient(145deg, rgba(251,146,60,.95), rgba(234,88,12,.95));
          box-shadow: inset 0 1px 0 rgba(255,255,255,.35), 0 6px 16px rgba(234,88,12,.45);
        }
        .yes:hover { filter: brightness(1.08); }
        .no {
          color: #fff7f0; background: rgba(255,255,255,.1);
          border: 1px solid rgba(255,255,255,.16); box-shadow: inset 0 1px 0 rgba(255,255,255,.2);
        }
        .no:hover { background: rgba(255,255,255,.18); }
        .close {
          position: absolute; top: 10px; right: 10px;
          display: grid; place-items: center; width: 24px; height: 24px; border-radius: 50%;
          background: none; color: rgba(255,237,222,.7); padding: 0;
        }
        .close:hover { background: rgba(255,255,255,.14); color: #fff; }
      </style>
      <div class="card">
        <button class="close" title="Fermer"></button>
        <div class="cover"></div>
        <div class="body">
          <div class="title"></div>
          <div class="meta"><span class="pill"></span><span class="count"></span></div>
          <div class="q">As-tu fini l'<b></b> ?</div>
          <div class="btns">
            <button class="yes">Oui</button>
            <button class="no">Non</button>
          </div>
        </div>
      </div>`;

    const coverEl = root.querySelector(".cover");
    if (anime.cover) {
      const img = document.createElement("img");
      img.className = "cover";
      img.src = anime.cover;
      coverEl.replaceWith(img);
    } else {
      coverEl.append(lucide("tv-minimal-play", 24));
    }
    root.querySelector(".title").textContent = anime.title;
    root.querySelector(".pill").textContent = anime.lang;
    const count = VA.seenCount(anime);
    root.querySelector(".count").textContent = `${count} épisode${count > 1 ? "s" : ""} vu${count > 1 ? "s" : ""}`;
    if (range) {
      const b = document.createElement("b");
      b.textContent = `épisodes 1 à ${Math.floor(parseFloat(ep.num))}`;
      root.querySelector(".q").replaceChildren("As-tu déjà vu les ", b, " ?");
    } else root.querySelector(".q b").textContent = `épisode ${ep.num}`;
    root.querySelector(".yes").prepend(lucide("check", 16, 2.5));
    root.querySelector(".no").prepend(lucide("x", 16, 2.5));
    root.querySelector(".close").append(lucide("x", 14));

    const close = (answer) => {
      host.remove();
      onAnswer(answer);
    };
    root.querySelector(".yes").addEventListener("click", () => close(true));
    root.querySelector(".no").addEventListener("click", () => close(false));
    root.querySelector(".close").addEventListener("click", () => close(false));

    document.body.appendChild(host);
  }
})();
