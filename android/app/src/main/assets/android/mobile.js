// Phone interface of the Android app, on top of the extension's popup (popup.js stays as is):
// - bottom navigation bar (En cours, Finis, Calendrier, Succès, Récap) and a lighter header;
// - Réglages sheet (Google Drive, Exporter, Importer) instead of the footer;
// - "Reprendre" card: the last series watched, with a button to play the next episode;
// - covers from AniList when there is none (they aren't synced), grid view of posters;
// - gestures: pull down to sync, swipe a series (right: favorite, left: finished), vibrations,
//   screen transitions.
// Run once by Web.java's app script, after popup.js. Replaces some of popup.js's functions
// (renderHome, row, cover) by wrappers: popup.js calls them by name.

function vaMobile() {
  const $ = (s, r = document) => r.querySelector(s);
  const buzz = (ms = 8) => navigator.vibrate && navigator.vibrate(ms);
  document.documentElement.classList.add("mobile");

  Object.assign(LUCIDE, {
    settings:
      '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" /> <circle cx="12" cy="12" r="3" />',
    "layout-grid":
      '<rect width="7" height="7" x="3" y="3" rx="1" /> <rect width="7" height="7" x="14" y="3" rx="1" /> <rect width="7" height="7" x="14" y="14" rx="1" /> <rect width="7" height="7" x="3" y="14" rx="1" />',
    list: '<path d="M3 12h.01" /> <path d="M3 18h.01" /> <path d="M3 6h.01" /> <path d="M8 12h13" /> <path d="M8 18h13" /> <path d="M8 6h13" />',
  });

  const sections = { home: homeEl, detail: detailEl, stats: statsEl, ach: achEl };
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
  brand.append(site, gear);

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
    ["progress", "tv-minimal-play", "En cours"],
    ["finished", "circle-check-big", "Finis"],
    ["calendar", "calendar", "Calendrier"],
    ["ach", "trophy", "Succès"],
    ["stats", "chart-column", "Récap"],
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
    if (id === "ach") return showAchievements();
    if (id === "stats") return showStats();
    if (!homeEl.hidden && tab === id) return window.scrollTo({ top: 0, behavior: "smooth" });
    if (homeEl.hidden) {
      detailEl.hidden = statsEl.hidden = achEl.hidden = true;
      homeEl.hidden = false;
    }
    document.querySelector(`.tabs button[data-tab="${id}"]`).click(); // sets tab, renders
    window.scrollTo(0, 0);
  }

  function current() {
    if (!achEl.hidden) return "ach";
    if (!statsEl.hidden) return "stats";
    if (!detailEl.hidden && detailFrom === "stats") return "stats";
    return tab;
  }

  function syncNav() {
    const on = navBtn[current()];
    for (const b of Object.values(navBtn)) b.classList.toggle("active", b === on);
    if (on) ind.style.transform = `translateX(${on.offsetLeft + on.offsetWidth / 2 - 28}px)`;
  }
  new ResizeObserver(syncNav).observe(nav);

  // Coin to discover: dot on Succès (popup.js marks the header trophy button)
  const trophy = document.getElementById("open-ach");
  const syncDot = () => navBtn.ach.classList.toggle("dot", trophy.classList.contains("has-new"));
  new MutationObserver(syncDot).observe(trophy, { attributes: true, attributeFilter: ["class"] });
  syncDot();

  // Screen changes: nav state + entrance animation
  let shown = "home";
  new MutationObserver(() => {
    const now = Object.keys(sections).find((k) => !sections[k].hidden) || "home";
    if (now !== shown) {
      const sec = sections[now];
      sec.classList.remove("m-in", "m-in-side");
      void sec.offsetWidth;
      sec.classList.add(now === "detail" ? "m-in-side" : "m-in");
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
  const footer = $("#home footer");
  group("Synchro Google Drive", "Ta liste, tes abonnements et tes succès, sur tous tes appareils.", document.getElementById("cloud"));
  group(
    "Sauvegarde",
    "Toutes les données dans un fichier (dossier Téléchargements).",
    document.getElementById("export"),
    document.getElementById("import").closest("label")
  );
  // voiranime blocked by the internet provider: Android's private DNS on Cloudflare
  // (the extension's version, for browsers, is replaced)
  document.getElementById("dns-box").remove();
  const dnsOpen = el("button", "ghost");
  dnsOpen.append(lucide("external-link", 14), "Ouvrir les paramètres réseau");
  dnsOpen.addEventListener("click", () => chrome.tabs.create({ url: "va:network-settings" }));
  group(
    "voiranime ne s'ouvre pas ?",
    "Ton opérateur ou ta box bloque peut-être le site. Passe le téléphone sur le DNS de Cloudflare :",
    dnsOpen
  );
  const steps = el("ol", "m-steps");
  for (const html of [
    "Paramètres → <b>Réseau et Internet</b> (Samsung : <b>Connexions → Autres paramètres de connexion</b>).",
    "<b>DNS privé</b> → <b>Nom d'hôte du fournisseur de DNS privé</b>.",
    "Écris <b>one.one.one.one</b> puis <b>Enregistrer</b>.",
    "Reviens ici et rouvre voiranime. Ça marche en Wi-Fi comme en 4G/5G.",
  ]) {
    const li = el("li");
    li.innerHTML = html;
    steps.append(li);
  }
  panel.lastElementChild.querySelector(".m-group-desc").after(steps);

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
    return back();
  };

  // ---- Covers: AniList when the series has none (covers aren't synced) ----

  const coverCache = new Map();
  let queue = Promise.resolve();
  function alCover(anime) {
    const key = "mcover:" + anime.slug;
    if (!coverCache.has(key)) {
      coverCache.set(key, (async () => {
        const c = (await chrome.storage.local.get(key))[key];
        if (c && (c.url || Date.now() - c.at < 7 * 86400e3)) return c.url;
        // One AniList request at a time (rate limit)
        const job = queue.then(async () => {
          try {
            const m = await AL.find(anime.title);
            const url = (m && m.coverImage && m.coverImage.large) || "";
            await chrome.storage.local.set({ [key]: { url, at: Date.now() } });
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

  const baseCover = cover;
  cover = function (anime, size) {
    const node = baseCover(anime, size);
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
  renderHome = async function () {
    const mine = ++renderToken;
    await baseRender();
    if (mine !== renderToken) return;
    const lists = tab !== "calendar";
    tools.classList.toggle("no-toggle", !lists);
    listEl.classList.toggle("m-grid", lists && view === "grid");
    if (tab !== "progress" || searchEl.value.trim() || filter !== "all") return;
    const next = (await VA.all()).filter((a) => !a.finished).sort((a, b) => b.updatedAt - a.updatedAt)[0];
    if (!next || mine !== renderToken) return;
    listEl.querySelector(".m-resume")?.remove();
    listEl.prepend(resumeCard(next));
  };
  searchEl.addEventListener("input", () => setTimeout(() => listEl.classList.toggle("m-grid", tab !== "calendar" && view === "grid")));

  function resumeCard(a) {
    const last = VA.lastWatched(a);
    const lv = a.lastVisited;
    const nextUrl = (last && a.watched[last].nextUrl) || (lv && ((lv.num === last && lv.nextUrl) || lv.url));
    const pending = lv && !a.watched[lv.num] ? lv.num : null; // opened, not finished
    const card = el("div", "m-resume");
    const bg = el("div", "m-resume-bg");
    const poster = el("div", "m-resume-cover");
    coverUrl(a).then((url) => {
      if (!url) return;
      bg.style.backgroundImage = poster.style.backgroundImage = `url("${url}")`;
      card.classList.add("has-cover");
    });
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
    const label = pending ? `Reprendre l'ép. ${pending}` : nextUrl && last ? `Épisode ${nextNum(last)}` : "Ouvrir la série";
    play.append(lucide("play", 16), label);
    play.addEventListener("click", (e) => {
      e.stopPropagation();
      buzz(12);
    });
    body.append(kicker, title, info, play);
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
    return view === "grid" ? posterCard(anime) : swipeable(baseRow(anime), anime);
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

  // Swipe right: favorite, swipe left: finished / back to "en cours"
  function swipeable(node, a) {
    const wrap = el("div", "m-swipe");
    const fav = el("div", "m-act m-act-fav");
    fav.append(lucide("star", 20), a.favorite ? "Retirer" : "Favori");
    const done = el("div", "m-act m-act-done");
    done.append(a.finished ? "En cours" : "Terminé", lucide(a.finished ? "rotate-ccw" : "circle-check-big", 20));
    wrap.append(fav, done, node);
    let x0 = 0, y0 = 0, dx = 0, mode = null, armed = false;
    node.addEventListener("touchstart", (e) => {
      x0 = e.touches[0].clientX;
      y0 = e.touches[0].clientY;
      dx = 0;
      mode = null;
      armed = false;
      node.style.transition = "none";
    }, { passive: true });
    node.addEventListener("touchmove", (e) => {
      const mx = e.touches[0].clientX - x0, my = e.touches[0].clientY - y0;
      if (!mode) mode = Math.abs(mx) > 12 && Math.abs(mx) > Math.abs(my) * 1.4 ? "x" : Math.abs(my) > 10 ? "y" : null;
      if (mode !== "x") return;
      e.preventDefault();
      dx = mx;
      node.style.transform = `translateX(${dx}px)`;
      wrap.classList.toggle("right", dx > 0);
      wrap.classList.toggle("left", dx < 0);
      const now = Math.abs(dx) > 90;
      if (now !== armed) {
        armed = now;
        wrap.classList.toggle("armed", armed);
        if (armed) buzz(15);
      }
    }, { passive: false });
    node.addEventListener("touchend", async () => {
      node.style.transition = "";
      if (mode !== "x") return;
      // no click after a swipe
      node.addEventListener("click", (e) => e.stopPropagation(), { capture: true, once: true });
      if (!armed) {
        node.style.transform = "";
        return;
      }
      node.style.transform = `translateX(${dx > 0 ? "110%" : "-110%"})`;
      if (dx > 0) a.favorite = !a.favorite;
      else a.finished = !a.finished;
      await VA.save(a, dx < 0);
      setTimeout(renderHome, 220);
    });
    return wrap;
  }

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
