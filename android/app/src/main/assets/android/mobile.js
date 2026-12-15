// Phone interface of the Android app, on top of the extension's popup (popup.js stays as is):
// - bottom navigation bar (Ma liste, Explorer, Calendrier, Conversations, Récap) and a lighter header;
//   "Ma liste" keeps the popup's En cours / À voir / Finis tabs at the top;
// - Réglages sheet (Google Drive, Exporter, Importer) instead of the footer;
// - "Reprendre" card: the last series watched, with a button to play the next episode;
// - covers from AniList when there is none (they aren't synced), grid view of posters;
// - gestures: pull down to sync, swipe the list sideways to go En cours ⇄ À voir ⇄ Finis,
//   vibrations, screen transitions.
// Run once by Web.java's app script, after popup.js. Replaces some of popup.js's functions
// (renderHome, row, cover) by wrappers: popup.js calls them by name.

function vaMobile() {
  const $ = (s, r = document) => r.querySelector(s);
  const buzz = (ms = 8) => navigator.vibrate && navigator.vibrate(ms);
  document.documentElement.classList.add("mobile");

  Object.assign(LUCIDE, {
    "folder-play":
      '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" /> <polygon points="10 10 16 13 10 16 10 10" />',
    "circle-check": '<circle cx="12" cy="12" r="10" /> <path d="m9 12 2 2 4-4" />',
    settings:
      '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" /> <circle cx="12" cy="12" r="3" />',
    "layout-grid":
      '<rect width="7" height="7" x="3" y="3" rx="1" /> <rect width="7" height="7" x="14" y="3" rx="1" /> <rect width="7" height="7" x="14" y="14" rx="1" /> <rect width="7" height="7" x="3" y="14" rx="1" />',
    list: '<path d="M3 12h.01" /> <path d="M3 18h.01" /> <path d="M3 6h.01" /> <path d="M8 12h13" /> <path d="M8 18h13" /> <path d="M8 6h13" />',
  });

  const files = vaFiles();
  const sections = { files: files.el, home: homeEl, detail: detailEl, stats: statsEl, ach: achEl, explore: exploreEl, media: mediaEl, quiz: quizEl, friends: friendsEl, chat: chatEl, profile: profileEl };
  const LISTS = ["progress", "towatch", "finished"];
  let view = localStorage.getItem("va:view") || "list"; // "list" | "grid"

  // ---- Header: logo + title, voiranime and Réglages buttons ----

  const brand = $("#home .brand");
  const site = el("a", "icon-btn m-head-btn");
  site.href = "https://voiranime.cx/";
  site.target = "_blank";
  site.title = "Ouvrir voiranime";
  site.append(lucide("tv", 19));
  const gear = el("button", "icon-btn m-head-btn");
  gear.title = "Réglages";
  gear.append(lucide("settings", 19));
  // Succès: up here (Amis has its place in the bottom bar). The popup's trophy button, which
  // popup.js marks when a coin is waiting.
  const trophyBtn = document.getElementById("open-ach");
  trophyBtn.classList.remove("brand-btn");
  trophyBtn.classList.add("m-head-btn");
  trophyBtn.replaceChildren(lucide("trophy", 19));
  // Récap: up here too (popup's chart button)
  const statsBtn = document.getElementById("open-stats");
  statsBtn.classList.remove("brand-btn");
  statsBtn.classList.add("m-head-btn");
  statsBtn.replaceChildren(lucide("chart-column", 19));
  brand.append(site, statsBtn, trophyBtn, gear);

  // Search + list/grid toggle on one line
  const search = $("#home .search");
  const tools = el("div", "m-tools");
  search.before(tools);
  const toggle = el("button", "icon-btn m-view");
  const drawToggle = () => {
    toggle.replaceChildren(lucide(view === "grid" ? "list" : "layout-grid", 18));
    toggle.title = view === "grid" ? "Afficher en liste" : "Afficher en grille";
  };
  drawToggle();
  toggle.addEventListener("click", () => {
    buzz();
    view = view === "grid" ? "list" : "grid";
    localStorage.setItem("va:view", view);
    drawToggle();
    renderHome();
  });
  tools.append(search, toggle);

  // ---- Bottom navigation ----

  const nav = el("nav", "m-nav");
  const ind = el("span", "m-ind");
  nav.append(ind);
  const TABS = [
    ["progress", "tv-minimal-play", "Ma liste"],
    ["explore", "compass", "Explorer"],
    ["calendar", "calendar", "Calendrier"],
    ["friends", "send", "Conversations"],
    ["files", "folder-play", "Fichiers"],
  ];
  const navBtn = {};
  for (const [id, icon, label] of TABS) {
    const b = el("button", "m-tab");
    const t = el("span");
    t.textContent = label;
    b.append(lucide(icon, 21), t);
    b.addEventListener("click", () => go(id));
    navBtn[id] = b;
    nav.append(b);
  }
  document.body.append(nav);

  function go(id) {
    buzz();
    if (id === "friends") {
      if (!friendsEl.hidden) return window.scrollTo({ top: 0, behavior: "smooth" });
      return showFriends();
    }
    if (id === "files") {
      if (!files.el.hidden) return window.scrollTo({ top: 0, behavior: "smooth" });
      screen(files.el);
      files.show();
      return window.scrollTo(0, 0);
    }
    if (id === "explore") {
      if (!exploreEl.hidden) return window.scrollTo({ top: 0, behavior: "smooth" });
      return showExplore();
    }
    // Ma liste: back to the list tab it was on (En cours, À voir or Finis)
    if (id === "progress" && LISTS.includes(tab)) {
      if (!homeEl.hidden) return window.scrollTo({ top: 0, behavior: "smooth" });
      showHome();
      return window.scrollTo(0, 0);
    }
    if (!homeEl.hidden && tab === id) return window.scrollTo({ top: 0, behavior: "smooth" });
    screen(homeEl);
    document.querySelector(`.tabs button[data-tab="${id}"]`).click(); // sets tab, renders
    window.scrollTo(0, 0);
  }

  function current() {
    if (!files.el.hidden) return "files";
    if (!friendsEl.hidden || !chatEl.hidden || (!mediaEl.hidden && ["friends", "chat"].includes(mediaFrom))) return "friends";
    if (!achEl.hidden || !profileEl.hidden || !statsEl.hidden || (!detailEl.hidden && detailFrom === "stats")) return null;
    if (!exploreEl.hidden || !quizEl.hidden || (!mediaEl.hidden && ["explore", "quiz"].includes(mediaFrom))) return "explore";
    return tab === "calendar" && !homeEl.hidden ? "calendar" : "progress";
  }

  function syncNav() {
    const on = navBtn[current()];
    for (const b of Object.values(navBtn)) b.classList.toggle("active", b === on);
    ind.style.opacity = on ? "" : "0"; // Succès: a screen of the header, no tab
    // A conversation: full screen, the input at the bottom
    document.documentElement.classList.toggle("in-chat", !chatEl.hidden);
    if (on) ind.style.transform = `translateX(${on.offsetLeft + on.offsetWidth / 2 - 28}px)`;
  }
  new ResizeObserver(syncNav).observe(nav);

  // Friend request or message waiting: dot on Amis (friends.js marks the popup's Amis button)
  const friendsBtn = document.getElementById("open-friends");
  const syncDot = () => navBtn.friends.classList.toggle("dot", friendsBtn.classList.contains("has-new"));
  new MutationObserver(syncDot).observe(friendsBtn, { attributes: true, attributeFilter: ["class"] });
  syncDot();

  // Screen changes: nav state + entrance animation
  let shown = "home";
  new MutationObserver(() => {
    const now = Object.keys(sections).find((k) => !sections[k].hidden) || "home";
    if (now !== shown) {
      const sec = sections[now];
      sec.classList.remove("m-in", "m-in-side");
      void sec.offsetWidth;
      sec.classList.add(now === "detail" || now === "media" ? "m-in-side" : "m-in");
      shown = now;
    }
    syncNav();
  }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["hidden"] });
  document.querySelectorAll(".tabs button").forEach((b) => b.addEventListener("click", () => setTimeout(syncNav)));

  // ---- Réglages sheet (the footer's buttons move there) ----

  const sheet = el("div", "m-sheet");
  const panel = el("div", "m-panel");
  const grip = el("div", "m-grip");
  const h = el("div", "m-sheet-title");
  h.textContent = "Réglages";
  panel.append(grip, h);
  const group = (title, desc, ...nodes) => {
    const g = el("div", "m-group");
    const t = el("div", "m-group-title");
    t.textContent = title;
    const d = el("div", "m-group-desc");
    d.textContent = desc;
    const row = el("div", "m-group-row");
    row.append(...nodes);
    g.append(t, d, row);
    panel.append(g);
  };
  // Profile (profile.js): my photo and pseudo, opens the Profil screen
  const me = el("button", "m-profile");
  const drawMe = (p) => {
    const t = el("span", "m-profile-text");
    const n = el("b");
    n.textContent = p ? p.name : "Mon profil";
    const d = el("small");
    d.textContent = p ? "Photo, pseudo, anime préféré" : "Se connecter pour discuter avec tes amis";
    t.append(n, d);
    me.replaceChildren(p ? avatarEl(p.name, 46, SB.photo(p)) : lucide("circle-user", 30), t, lucide("chevron-right", 18));
  };
  onProfile(drawMe);
  me.addEventListener("click", () => {
    closeSheet();
    showProfile();
  });
  group("Profil", "", me);
  me.closest(".m-group").querySelector(".m-group-desc").remove();
  const footer = $("#home footer");
  group(
    "Sauvegarde",
    "Toutes les données dans un fichier (dossier Téléchargements).",
    document.getElementById("export"),
    document.getElementById("import").closest("label")
  );
  // Autoplay switch (popup.html), moved here
  const autoplayRow = document.getElementById("autoplay-opt");
  autoplayRow.querySelector(".opt-text small").textContent =
    "À l'ending, l'épisode est marqué comme vu et le suivant se lance tout seul, en plein écran.";
  group("Lecture", "", autoplayRow);
  autoplayRow.closest(".m-group").querySelector(".m-group-desc").remove();

  // voiranime blocked by the internet provider: the help window (popup.js, Android version)
  const dnsOpen = el("button", "ghost");
  dnsOpen.append(lucide("globe", 14), "Voir comment faire");
  dnsOpen.addEventListener("click", () => dnsHelp());
  group("voiranime ne s'ouvre pas ?", "Ton opérateur bloque peut-être le site : la solution en une minute (DNS Cloudflare).", dnsOpen);

  const about = el("div", "m-about");
  about.textContent = "VA Tracker · appli Android";
  panel.append(about);
  footer.remove();
  sheet.append(panel);
  document.body.append(sheet);
  const openSheet = () => {
    buzz();
    sheet.classList.add("open");
  };
  const closeSheet = () => sheet.classList.remove("open");
  gear.addEventListener("click", openSheet);
  sheet.addEventListener("click", (e) => e.target === sheet && closeSheet());
  // Drag the panel down to close
  let sy = null;
  panel.addEventListener("touchstart", (e) => (sy = panel.scrollTop > 0 ? null : e.touches[0].clientY), { passive: true });
  panel.addEventListener("touchmove", (e) => {
    if (sy === null) return;
    const dy = Math.max(0, e.touches[0].clientY - sy);
    panel.style.transition = "none";
    panel.style.transform = `translateY(${dy}px)`;
  }, { passive: true });
  panel.addEventListener("touchend", (e) => {
    if (sy === null) return; // scrolling the content, not dragging
    const dy = e.changedTouches[0].clientY - (sy ?? 0);
    panel.style.transition = panel.style.transform = "";
    sy = null;
    if (dy > 90) closeSheet();
  });

  // Android back: the sheet first
  const back = vaBack;
  vaBack = () => {
    if (sheet.classList.contains("open")) {
      closeSheet();
      return true;
    }
    if (!exploreEl.hidden || !files.el.hidden) {
      go("progress");
      return true;
    }
    return back();
  };

  // ---- Covers: AniList when the series has none (covers aren't synced) ----

  const coverCache = new Map();
  const coverKnown = new Map(); // slug → URL, once found: drawn at once, without waiting
  let queue = Promise.resolve();
  function alCover(anime) {
    const key = "mcover:" + anime.slug;
    if (!coverCache.has(key)) {
      coverCache.set(key, (async () => {
        const c = (await chrome.storage.local.get(key))[key];
        if (c && (c.url || Date.now() - c.at < 7 * 86400e3)) return coverKnown.set(anime.slug, c.url), c.url;
        // One AniList request at a time (rate limit)
        const job = queue.then(async () => {
          try {
            const m = await AL.find(anime.title);
            const url = (m && m.coverImage && m.coverImage.large) || "";
            await chrome.storage.local.set({ [key]: { url, at: Date.now() } });
            coverKnown.set(anime.slug, url);
            return url;
          } catch {
            return "";
          }
        });
        queue = job.catch(() => {});
        return job;
      })());
    }
    return coverCache.get(key);
  }
  const coverUrl = (anime) => (anime.cover && anime.cover.startsWith("data:") ? Promise.resolve(anime.cover) : alCover(anime));
  const coverNow = (anime) => (anime.cover && anime.cover.startsWith("data:") ? anime.cover : coverKnown.get(anime.slug));

  const baseCover = cover;
  cover = function (anime, size) {
    const node = baseCover(anime, size);
    if (node.tagName !== "IMG" && coverKnown.get(anime.slug)) {
      const img = el("img", node.className.replace("placeholder", "").trim());
      img.src = coverKnown.get(anime.slug);
      return img;
    }
    if (node.tagName !== "IMG") {
      alCover(anime).then((url) => {
        if (!url) return;
        const img = el("img", node.className.replace("placeholder", "").trim());
        img.src = url;
        img.onload = () => node.replaceWith(img);
      });
    }
    return node;
  };

  // ---- List: Reprendre card, grid, swipes ----

  let renderToken = 0;
  const baseRender = renderHome;
  // popup.js already started drawing the list, in its extension layout (no grid, no
  // "Reprendre"): hidden until the phone version below is ready, instead of flashing
  listEl.style.visibility = "hidden";
  let resumeShown = false; // the card's entrance animation, the first time only
  renderHome = async function () {
    const mine = ++renderToken;
    // Read before drawing: the "Reprendre" card goes in with the list, in the same frame
    // (added afterwards, it pushed the list down a moment after it appeared)
    const all = await VA.all();
    await baseRender();
    if (mine !== renderToken) return;
    const lists = LISTS.includes(tab);
    document.documentElement.classList.toggle("m-cal", tab === "calendar");
    tools.classList.toggle("no-toggle", tab === "calendar");
    moveTabsInd();
    listEl.classList.toggle("m-grid", lists && view === "grid");
    if (tab !== "progress" || searchEl.value.trim() || filter !== "all") return;
    const next = all.filter((a) => !a.finished).sort((a, b) => b.updatedAt - a.updatedAt)[0];
    if (!next) return;
    listEl.querySelector(".m-resume")?.remove();
    const card = resumeCard(next);
    if (resumeShown) card.style.animation = "none";
    resumeShown = true;
    listEl.prepend(card);
  };
  // Changing list tab: the old list stays hidden until the new one is drawn (else "En cours" and
  // its "Reprendre" card showed a moment in "À voir"), then the new one slides in from its side
  const baseWrapped = renderHome;
  let shownTab = tab;
  renderHome = async function () {
    const from = shownTab;
    const swap = from !== tab && LISTS.includes(from) && LISTS.includes(tab);
    shownTab = tab;
    if (swap) listEl.style.opacity = "0";
    await baseWrapped();
    listEl.style.visibility = listEl.style.opacity = "";
    if (!swap) return;
    listEl.classList.remove("m-from-left", "m-from-right", "m-back");
    void listEl.offsetWidth;
    listEl.classList.add(LISTS.indexOf(tab) > LISTS.indexOf(from) ? "m-from-right" : "m-from-left");
  };
  searchEl.addEventListener("input", () => setTimeout(() => listEl.classList.toggle("m-grid", LISTS.includes(tab) && view === "grid")));

  function resumeCard(a) {
    const last = VA.lastWatched(a);
    const lv = a.lastVisited;
    const nextUrl = VA.nextUrl(a);
    const pending = VA.pendingVisit(a)?.num || null; // opened, not finished
    const card = el("div", "m-resume");
    const bg = el("div", "m-resume-bg");
    const poster = el("div", "m-resume-cover");
    const setCover = (url) => {
      if (!url) return;
      bg.style.backgroundImage = poster.style.backgroundImage = `url("${url}")`;
      card.classList.add("has-cover");
    };
    if (coverNow(a)) setCover(coverNow(a));
    else coverUrl(a).then(setCover);
    const body = el("div", "m-resume-body");
    const kicker = el("div", "m-kicker");
    kicker.append(lucide("play", 11), "Reprendre");
    const title = el("div", "m-resume-title");
    title.textContent = a.title;
    const info = el("div", "m-resume-meta");
    info.textContent = (last ? `Ép. ${last} vu` : "Pas encore d'épisode vu") + (a.updatedAt ? " · " + ago(a.updatedAt) : "");
    const play = el("a", "m-play");
    play.href = nextUrl || a.url;
    play.target = "_blank";
    const label = pending ? `Reprendre l'ép. ${pending}` : (nextUrl || a.upTo) && last ? `Épisode ${nextNum(last)}` : "Ouvrir la série";
    play.append(lucide("play", 16), label);
    // Only episodes seen before: the next one's link from the series' page
    const dl = downloadLink(play.href, "m-dl");
    if (!nextUrl && !pending && a.upTo) VOIR.episodeUrl(a.slug, nextNum(last)).then((u) => u && ((play.href = u), (dl.dataset.url = u), (dl.href = downloadUrl(u)))).catch(() => {});
    dl.addEventListener("click", (e) => {
      e.stopPropagation();
      buzz(12);
    });
    play.addEventListener("click", (e) => {
      e.stopPropagation();
      buzz(12);
    });
    const row = el("div", "m-play-row");
    row.append(play, dl);
    body.append(kicker, title, info, row);
    card.append(bg, poster, body);
    card.addEventListener("click", () => showDetail(a.slug, "home"));
    return card;
  }

  const nextNum = (n) => (Number.isInteger(parseFloat(n)) ? parseFloat(n) + 1 : Math.floor(parseFloat(n)) + 1);

  function ago(ms) {
    const min = Math.round((Date.now() - ms) / 60000);
    if (min < 60) return min <= 1 ? "à l'instant" : `il y a ${min} min`;
    if (min < 1440) return `il y a ${Math.round(min / 60)} h`;
    const d = Math.round(min / 1440);
    return d === 1 ? "hier" : `il y a ${d} j`;
  }

  const baseRow = row;
  row = function (anime) {
    return view === "grid" ? posterCard(anime) : baseRow(anime);
  };

  // "À voir" (catalog.js) in the same grid as En cours / Finis
  const baseWatchRow = watchRow;
  watchRow = function (w, i, still) {
    if (view !== "grid") return baseWatchRow(w, i, still);
    const card = el("div", "m-poster");
    card.dataset.wl = w.id;
    if (still) card.style.animation = "none";
    const art = el("div", "m-poster-art");
    if (w.c) {
      const img = el("img", "cover");
      img.src = w.c;
      art.append(img);
    } else art.append(baseCover({}, 26));
    const badge = el("span", "m-poster-ep" + (w.s ? " ok" : ""));
    badge.textContent = !("s" in w) ? "…" : w.s ? "VOSTFR" : "Pas dispo";
    art.append(badge);
    const t = el("div", "m-poster-title");
    t.textContent = w.t;
    card.append(art, t);
    card.addEventListener("click", () => showMedia(w.id, "home"));
    return card;
  };

  function posterCard(a) {
    const card = el("div", "m-poster");
    const art = el("div", "m-poster-art");
    art.append(cover(a, 26));
    const last = VA.lastWatched(a);
    if (last) {
      const badge = el("span", "m-poster-ep");
      badge.textContent = "ép. " + last;
      art.append(badge);
    }
    art.append(favButton(a, renderHome));
    const t = el("div", "m-poster-title");
    t.textContent = a.title;
    card.append(art, t);
    card.addEventListener("click", () => showDetail(a.slug, "home"));
    return card;
  }

  // ---- Swipe the list sideways: En cours ⇄ À voir ⇄ Finis ----

  // Sliding pill under the active tab (instead of each button lighting up), follows the finger
  const tabsBar = $(".tabs");
  const tabsInd = el("span", "m-tabs-ind");
  tabsBar.prepend(tabsInd);
  function moveTabsInd(drag = 0) {
    const b = tabsBar.querySelector(`button[data-tab="${LISTS.includes(tab) ? tab : "progress"}"]`);
    if (!b || !b.offsetWidth) return;
    const x = b.offsetLeft - Math.max(-1, Math.min(1, drag / innerWidth)) * b.offsetWidth;
    tabsInd.style.width = b.offsetWidth + "px";
    tabsInd.style.transform = `translateX(${x}px)`;
    tabsInd.classList.toggle("drag", !!drag);
  }
  new ResizeObserver(() => moveTabsInd()).observe(tabsBar);
  tabsBar.addEventListener("click", () => setTimeout(() => moveTabsInd()));

  let tx = null, ty = 0, tdx = 0, tmode = null;
  // On the whole screen: a short list leaves empty space below it
  document.addEventListener("touchstart", (e) => {
    // Not on what scrolls sideways itself (carousels, filter chips), the search field, the bars
    const own = e.target.closest(".hl-row, .chips, input, .m-sheet, .m-nav");
    tx = homeEl.hidden || !LISTS.includes(tab) || own ? null : e.touches[0].clientX;
    ty = e.touches[0].clientY;
    tdx = 0;
    tmode = null;
  }, { passive: true });
  document.addEventListener("touchmove", (e) => {
    if (tx === null) return;
    const dx = e.touches[0].clientX - tx, dy = e.touches[0].clientY - ty;
    if (!tmode) tmode = Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.4 ? "x" : Math.abs(dy) > 10 ? "y" : null;
    if (tmode !== "x") return;
    const i = LISTS.indexOf(tab);
    const edge = (dx > 0 && i === 0) || (dx < 0 && i === LISTS.length - 1);
    tdx = edge ? dx * 0.2 : dx; // resistance at the first and last tab
    listEl.classList.remove("m-back", "m-from-left", "m-from-right");
    listEl.classList.add("m-drag");
    listEl.style.transform = `translateX(${tdx * 0.6}px)`;
    listEl.style.opacity = 1 - Math.min(0.5, Math.abs(tdx) / 600);
    moveTabsInd(tdx);
  }, { passive: true });
  const endSwipe = () => {
    if (tx === null) return;
    tx = null;
    if (tmode !== "x") return;
    listEl.classList.remove("m-drag");
    const i = LISTS.indexOf(tab);
    const to = tdx < -70 ? i + 1 : tdx > 70 ? i - 1 : i;
    listEl.style.transform = listEl.style.opacity = "";
    if (to === i || to < 0 || to >= LISTS.length) {
      moveTabsInd();
      return listEl.classList.add("m-back");
    }
    buzz();
    document.querySelector(`.tabs button[data-tab="${LISTS[to]}"]`).click(); // sets tab, renders (and slides in)
  };
  document.addEventListener("touchend", endSwipe);
  document.addEventListener("touchcancel", endSwipe);
  listEl.addEventListener("animationend", () => listEl.classList.remove("m-from-left", "m-from-right"));

  // ---- Pull down to sync ----

  const ptr = el("div", "m-ptr");
  ptr.append(lucide("refresh-cw", 18));
  document.body.append(ptr);
  let py = null, pull = 0;
  window.addEventListener("touchstart", (e) => {
    py = homeEl.hidden || window.scrollY > 0 || sheet.classList.contains("open") || e.target.closest(".hl-row") ? null : e.touches[0].clientY;
    pull = 0;
  }, { passive: true });
  window.addEventListener("touchmove", (e) => {
    if (py === null) return;
    const dy = e.touches[0].clientY - py;
    if (dy <= 0 || window.scrollY > 0) {
      pull = 0;
      ptr.style.transform = "";
      return;
    }
    pull = Math.min(dy * 0.5, 110);
    ptr.classList.toggle("ready", pull > 70);
    ptr.style.opacity = Math.min(1, pull / 60);
    ptr.style.transform = `translate(-50%, ${pull}px) rotate(${pull * 3}deg)`;
  }, { passive: true });
  window.addEventListener("touchend", async () => {
    if (py === null) return;
    py = null;
    if (pull <= 70) {
      ptr.style.transform = "";
      ptr.style.opacity = 0;
      return;
    }
    buzz(15);
    ptr.classList.add("spin");
    ptr.style.transform = "translate(-50%, 70px)";
    try {
      if ((await cloudState()).on) await cloudRun("sync");
      if (tab === "calendar") await renderCalendar(listEl);
      else await renderHome();
    } finally {
      ptr.classList.remove("spin", "ready");
      ptr.style.transform = "";
      ptr.style.opacity = 0;
    }
  });

  renderHome();
  syncNav();
}
