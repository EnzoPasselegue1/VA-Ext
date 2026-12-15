const homeEl = document.getElementById("home");
const detailEl = document.getElementById("detail");
const listEl = document.getElementById("list");
const detailBody = document.getElementById("detail-body");
const searchEl = document.getElementById("search");
const statsEl = document.getElementById("stats");
const statsBody = document.getElementById("stats-body");
const achEl = document.getElementById("ach");
const achBody = document.getElementById("ach-body");
const filtersEl = document.getElementById("filters");
let tab = "progress";
let filter = "all"; // "all" | "fav" | "tag:<name>"
let detailFrom = "home"; // screen the "back" button of the detail screen returns to

// Static icons declared in popup.html with data-icon="name"
document.querySelectorAll("[data-icon]").forEach((n) =>
  n.prepend(lucide(n.dataset.icon, Number(n.dataset.size) || 16))
);

document.querySelectorAll(".tabs button").forEach((btn) =>
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tabs button").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    tab = btn.dataset.tab;
    // The setting, under "En cours" only (in the app, it is in the Réglages sheet)
    if (!autoplayRow.closest(".m-sheet")) autoplayRow.hidden = tab !== "progress";
    renderHome();
  })
);
searchEl.addEventListener("input", renderHome);
clearable(searchEl.closest(".search"));
document.getElementById("back").addEventListener("click", () =>
  detailFrom === "stats" ? showStats() : showHome()
);
document.getElementById("open-stats").addEventListener("click", showStats);
document.getElementById("stats-back").addEventListener("click", showHome);
document.getElementById("open-ach").addEventListener("click", showAchievements);
document.getElementById("ach-back").addEventListener("click", showHome);

// Show one screen (the <section>s of popup.html), hide the others
function screen(node) {
  for (const s of document.querySelectorAll("body > section")) s.hidden = s !== node;
}

// ---- Screen 1: series list ----

function showHome() {
  screen(homeEl);
  renderHome();
}

async function renderHome() {
  // Calendrier tab: upcoming releases instead of the list (calendar.js)
  const cal = tab === "calendar";
  document.querySelector("#home .search").hidden = cal;
  if (cal) {
    filtersEl.hidden = true;
    return renderCalendar(listEl);
  }
  const q = searchEl.value.trim().toLowerCase();
  // À voir tab: the series to watch (catalog.js)
  if (tab === "towatch") {
    filtersEl.hidden = true;
    await renderToWatch(listEl, q);
    return catalogHint(q);
  }
  const all = await VA.all();
  renderFilters(all);
  const animes = all
    .filter((a) => (tab === "finished" ? a.finished : !a.finished))
    .filter((a) => !q || a.title.toLowerCase().includes(q))
    .filter(matchesFilter)
    // Favorites first, then most recent activity
    .sort((a, b) => !!b.favorite - !!a.favorite || b.updatedAt - a.updatedAt);

  listEl.replaceChildren();
  if (!animes.length) {
    if (q) {
      listEl.append(noMatch("Pas dans ta liste."));
      return catalogHint(q);
    }
    listEl.append(
      empty(
        q ? "search" : filter !== "all" ? "tag" : tab === "finished" ? "circle-check-big" : "popcorn",
        q
          ? "Aucun résultat."
          : filter !== "all"
            ? "Aucun anime dans ce filtre."
            : tab === "finished"
              ? "Aucun anime terminé pour l'instant."
              : "Ouvre un épisode sur voiranime.cx pour commencer."
      )
    );
    // Nothing started yet: help choosing
    if (!q && filter === "all" && tab === "progress") listEl.lastChild.append(quizButton());
    return;
  }
  animes.forEach((a) => listEl.append(row(a)));
  catalogHint(q);
}

function matchesFilter(anime) {
  if (filter === "fav") return !!anime.favorite;
  if (filter.startsWith("tag:")) return (anime.tags || []).includes(filter.slice(4));
  return true;
}

// Chip row: Tous / Favoris / one chip per custom filter. Hidden until there is something to filter on.
function renderFilters(all) {
  const tags = VA.tags(all);
  if (filter.startsWith("tag:") && !tags.includes(filter.slice(4))) filter = "all";
  const hasFav = all.some((a) => a.favorite);
  filtersEl.hidden = !hasFav && !tags.length && filter === "all";
  filtersEl.replaceChildren();
  const chip = (value, label, icon) => {
    const c = el("button", "chip" + (filter === value ? " active" : ""));
    if (icon) c.append(lucide(icon, 13));
    c.append(label);
    c.addEventListener("click", () => {
      filter = filter === value && value !== "all" ? "all" : value;
      renderHome();
    });
    return c;
  };
  filtersEl.append(chip("all", "Tous"), chip("fav", "Favoris", "star"));
  tags.forEach((t) => filtersEl.append(chip("tag:" + t, t, "tag")));
}

function row(anime) {
  const root = el("div", "anime");
  const info = el("div", "info");
  const title = el("div", "title");
  title.textContent = anime.title;
  info.append(title, meta(anime));
  const chevron = el("span", "chevron");
  chevron.append(lucide("chevron-right", 18));
  const side = el("div", "side");
  side.append(favButton(anime, renderHome), chevron);

  root.append(cover(anime, 18), info, side);
  root.addEventListener("click", () => showDetail(anime.slug, "home"));
  return root;
}

function meta(anime) {
  const seen = VA.seenCount(anime);
  const last = VA.lastWatched(anime);
  const m = el("div", "meta");
  const lang = el("span", "pill");
  lang.textContent = anime.lang;
  const txt = el("span");
  if (last) {
    txt.append("Dernier vu ");
    const b = el("b");
    b.textContent = "ép. " + last;
    txt.append(b, ` · ${seen} vu${seen > 1 ? "s" : ""}`);
  } else {
    txt.textContent = "Aucun épisode marqué";
  }
  m.append(lang, txt);
  return m;
}

// ---- Screen 2: one series ----

async function showDetail(slug, from = detailFrom) {
  detailFrom = from;
  const anime = await VA.get(slug);
  if (!anime) return showHome();
  screen(detailEl);
  detailBody.replaceChildren(detail(anime));
  window.scrollTo(0, 0);
}

function detail(anime) {
  const eps = VA.sortedEpisodes(anime);
  const last = VA.lastWatched(anime);
  const root = el("div");

  // Cover + title + "Anime terminé" toggle
  const hero = el("div", "hero");
  const heroInfo = el("div", "hero-info");
  const title = el("div", "hero-title");
  const link = el("a");
  link.href = anime.url;
  link.target = "_blank";
  link.title = "Ouvrir la page de l'anime sur le site";
  link.textContent = anime.title;
  title.append(link, favButton(anime, () => showDetail(anime.slug)));

  const done = el("label", "done" + (anime.finished ? " checked" : ""));
  const check = el("input");
  check.type = "checkbox";
  check.checked = !!anime.finished;
  const box = el("span", "box");
  box.append(lucide("check", 14, 3));
  done.append(check, box, document.createTextNode("Anime terminé"));
  check.addEventListener("change", async () => {
    anime.finished = check.checked;
    await VA.save(anime);
    showDetail(anime.slug);
  });

  heroInfo.append(title, meta(anime), done);
  hero.append(cover(anime, 28), heroInfo);

  // Continue / delete
  const actions = el("div", "actions");
  // Episode links aren't synced: on another computer, fall back to the last visited page, or
  // (episodes marked as seen before) to the next episode's link on the series' page
  const lv = anime.lastVisited;
  const nextUrl = VA.nextUrl(anime);
  if ((nextUrl || anime.upTo) && !anime.finished) {
    const cont = el("a", "btn primary");
    cont.href = nextUrl || anime.url;
    cont.target = "_blank";
    cont.append(lucide("play", 14), last ? "Continuer" : "Reprendre");
    actions.append(cont);
    if (!nextUrl) {
      VOIR.episodeUrl(anime.slug, Math.floor(parseFloat(last)) + 1)
        .then((url) => url && (cont.href = url))
        .catch(() => {});
    }
  }
  // "Télécharger" + episode list, on Moon in a background tab (see catalog.js)
  {
    const nextN = last ? Math.floor(parseFloat(last)) + 1 : 1;
    actions.append(downloadControl(VOIR.page(anime.slug).then((p) => p.eps), nextN));
  }
  // To friends (friends.js): the series found on AniList when clicked
  actions.append(
    recommendButton(async () => {
      const m = await AL.find(anime.title);
      return m && { id: m.id, title: AL.title(m), cover: m.coverImage?.large };
    }, { label: !actions.childElementCount })
  );
  const del = el("button", "btn danger");
  del.title = "Supprimer cet anime et son historique";
  del.append(lucide("trash-2", 14), "Supprimer");
  del.addEventListener("click", async () => {
    if (!confirm(`Supprimer « ${anime.title} » et tout son historique ?`)) return;
    await VA.remove(anime.slug);
    showHome();
  });
  actions.append(del);
  // "M'abonner aux sorties" while the series is airing (calendar.js)
  detailBell(anime).then((b) => b && actions.after(b));

  // Custom filters: toggle existing ones, or create a new one
  const tagsH = section("Filtres");
  const tagsBox = el("div", "chips tag-editor");
  VA.all().then((all) => {
    const mine = anime.tags || [];
    VA.tags(all).forEach((t) => {
      const c = el("button", "chip" + (mine.includes(t) ? " active" : ""));
      c.append(lucide("tag", 13), t);
      c.title = mine.includes(t) ? "Retirer ce filtre" : "Ajouter ce filtre";
      c.addEventListener("click", () => setTags(anime, mine.includes(t) ? mine.filter((x) => x !== t) : [...mine, t]));
      tagsBox.append(c);
    });
    const add = el("button", "chip add");
    add.append(lucide("plus", 13), "Nouveau");
    add.addEventListener("click", () => {
      const input = el("input", "chip-input");
      input.placeholder = "Nom du filtre…";
      input.maxLength = 24;
      add.replaceWith(input);
      input.focus();
      let closed = false; // Enter/Escape re-render, which can also fire "blur"
      const commit = (save) => {
        if (closed) return;
        closed = true;
        const name = input.value.trim();
        if (save && name && !mine.includes(name)) setTags(anime, [...mine, name]);
        else showDetail(anime.slug);
      };
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") commit(true);
        if (e.key === "Escape") commit(false);
      });
      input.addEventListener("blur", () => commit(true));
    });
    tagsBox.append(add);
  });

  // Watched episodes, most recent first
  const h2 = el("h2");
  const h2txt = el("span");
  h2txt.textContent = "Épisodes vus";
  const count = el("span", "pill");
  count.textContent = VA.seenCount(anime);
  h2.append(h2txt, count);

  const list = el("div", "eps");
  // Last opened episode not marked yet (e.g. latest episode out, no "next" page to trigger the question)
  const pendingLv = VA.pendingVisit(anime);
  if (pendingLv) {
    const mark = el("button", "mark-last");
    mark.title = "Dernier épisode ouvert sur le site";
    mark.append(lucide("circle-plus", 16), `Marquer l'ép. ${pendingLv.num} comme vu`);
    mark.addEventListener("click", async () => {
      anime.watched[pendingLv.num] = { url: pendingLv.url, nextUrl: pendingLv.nextUrl, at: Date.now() };
      await VA.save(anime);
      showDetail(anime.slug);
    });
    list.append(mark);
  }
  // One by one, after the episodes seen before (shown as one line at the end)
  const shown = eps.filter((n) => !(parseFloat(n) <= (anime.upTo || 0)));
  if (!shown.length && !anime.upTo) {
    const none = el("div", "no-eps");
    none.textContent = "Aucun épisode marqué comme vu.";
    list.append(none);
  }
  const missing = [];
  shown.reverse().forEach((num) => {
    const item = el("div", "ep");
    const ok = el("span", "ok");
    ok.append(lucide("circle-check-big", 16));
    const a = el("a");
    // Links of episodes aren't synced: the ones missing are found on the series' page below
    a.href = anime.watched[num].url || anime.url;
    a.target = "_blank";
    if (!anime.watched[num].url) missing.push({ num, a });
    a.textContent = "Épisode " + num;
    const date = el("span", "date");
    date.append(lucide("calendar", 12), new Date(anime.watched[num].at).toLocaleDateString("fr-FR"));
    const x = el("button", "remove");
    x.title = "Retirer des épisodes vus";
    x.append(lucide("x", 14));
    x.addEventListener("click", async () => {
      delete anime.watched[num];
      await VA.save(anime);
      showDetail(anime.slug);
    });
    const skips = el("span", "skips");
    // Shortcut: opens the episode and clicks the player's download arrow (see player.js)
    const dl = downloadLink(anime.watched[num].url || "", "dl");
    if (!anime.watched[num].url) missing[missing.length - 1].dl = dl;
    item.append(ok, a, skips, date, dl, x);
    list.append(item);
    skipBadges(skips, anime.slug, num);
  });

  if (missing.length) {
    VOIR.page(anime.slug)
      .then((p) => {
        for (const { num, a, dl } of missing) {
          const url = p.eps[Math.floor(parseFloat(num))];
          if (!url) continue;
          a.href = url;
          if (dl) (dl.dataset.url = url), (dl.href = downloadUrl(url));
        }
      })
      .catch(() => {});
  }

  list.append(seenBefore(anime));

  root.append(hero, actions, tagsH, tagsBox, h2, list);
  return root;
}

// Episodes seen before (a long series started late, e.g. One Piece at episode 1102): one line
// "Épisodes 1 à 1101 · déjà vus", or a button to say so. Both open a field for the last one.
function seenBefore(anime) {
  const upTo = anime.upTo || 0;
  let row;
  const edit = async () => {
    const form = el("form", "before-form");
    const label = el("span");
    label.textContent = "Déjà vus : épisodes 1 à";
    const ok = el("button", "btn primary");
    ok.type = "submit";
    ok.append(lucide("check", 14), "OK");
    const cancel = el("button", "remove");
    cancel.type = "button";
    cancel.title = "Annuler";
    cancel.append(lucide("x", 14));
    cancel.addEventListener("click", () => form.replaceWith(seenBefore(anime)));
    const wait = dots();
    form.append(label, wait, ok, cancel);
    row.replaceWith(form);

    // The series' episodes on voiranime, else 1 to the furthest one known
    let nums = [];
    try {
      nums = Object.keys((await VOIR.page(anime.slug)).eps).map(Number).filter(Number.isInteger).sort((a, b) => a - b);
    } catch {}
    const lv = Math.floor(parseFloat(anime.lastVisited?.num)) || 0;
    if (!nums.length) {
      const known = Math.max(upTo, lv, Math.floor(parseFloat(VA.lastWatched(anime))) || 0, 1);
      nums = Array.from({ length: known }, (_, i) => i + 1);
    }
    // Suggested: the current value, else the episodes before the last one opened
    let chosen = upTo || (nums.includes(lv - 1) ? lv - 1 : null);
    ok.disabled = !chosen;
    const pick = episodeSelect(nums, chosen, (n) => {
      chosen = n;
      ok.disabled = false;
    });
    wait.replaceWith(pick);
    pick.querySelector("button").focus();
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!chosen) return;
      anime.upTo = chosen;
      await VA.save(anime);
      showDetail(anime.slug);
    });
  };

  if (!upTo) {
    // Nothing before the first episode: no question to ask when the series was started at episode 1
    const known = [...Object.keys(anime.watched || {}), anime.lastVisited?.num].map(parseFloat).filter((n) => !isNaN(n));
    if (known.length && Math.min(...known) <= 1) return document.createComment("");
    row = el("button", "mark-last before-add");
    row.title = "Pour une série commencée en cours de route : marquer d'un coup tous les épisodes d'avant";
    row.append(lucide("circle-plus", 16), "J'ai déjà vu des épisodes avant");
    row.addEventListener("click", edit);
    return row;
  }
  row = el("div", "ep before");
  const ok = el("span", "ok");
  ok.append(lucide("circle-check-big", 16));
  const text = el("button", "before-text");
  text.title = "Modifier";
  text.textContent = upTo > 1 ? `Épisodes 1 à ${upTo}` : "Épisode 1";
  text.addEventListener("click", edit);
  const note = el("span", "date");
  note.textContent = "déjà vus";
  const x = el("button", "remove");
  x.title = "Retirer les épisodes déjà vus";
  x.append(lucide("x", 14));
  x.addEventListener("click", async () => {
    anime.upTo = 0;
    await VA.save(anime);
    showDetail(anime.slug);
  });
  row.append(ok, text, note, x);
  return row;
}

// Opening/ending of an episode (saved by skip.js on the episode page): one small badge per
// known song. Clicking it asks to mark it again next time the episode is played.
const SKIP_NAMES = { op: ["OP", "Opening", "l'opening"], ed: ["ED", "Ending", "l'ending"] };

async function skipBadges(box, slug, num) {
  const key = `skip:${slug}:${num}`;
  let ep = (await chrome.storage.local.get(key))[key];
  if (!ep) return;
  if (Array.isArray(ep)) ep = { mine: ep };
  ep = { mine: [], known: [], redo: [], ...ep };

  const clock = (s) => Math.floor(s / 60) + ":" + String(Math.round(s) % 60).padStart(2, "0");
  box.replaceChildren(
    ...["op", "ed"].map((type) => {
      const seg = ep.known.find((s) => s.type === type) || ep.mine.find((s) => s.type === type);
      const redo = ep.redo.includes(type);
      if (!seg && !redo) return "";
      const [short, name, the] = SKIP_NAMES[type];
      const b = el("button", "skip-badge " + (redo ? "redo" : seg.source === "aniskip" ? "aniskip" : "mine"));
      b.append(lucide(redo ? "rotate-ccw" : "check", 11, 2.5), short);
      const where = seg ? ` (${clock(seg.start)} → ${clock(seg.end)})` : "";
      const by = seg && seg.source === "aniskip" ? "trouvé sur AniSkip" : "enregistré par toi";
      b.title = redo
        ? `${name} à refaire : le lecteur te proposera de le marquer au prochain visionnage. Clique pour annuler.`
        : `${name} ${by}${where}. Mal placé ? Clique pour le refaire au prochain visionnage.`;
      b.addEventListener("click", async () => {
        ep.redo = redo ? ep.redo.filter((t) => t !== type) : [...ep.redo, type];
        await chrome.storage.local.set({ [key]: ep });
        skipBadges(box, slug, num);
      });
      return b;
    })
  );
}

// ---- Screen 3: recap ----

const MIN_PER_EPISODE = 23; // typical anime episode length, used for the time estimate
const DAY = 86400000;

async function showStats() {
  const animes = await VA.all();
  screen(statsEl);
  statsBody.replaceChildren(stats(animes), await syncInfo(animes));
  window.scrollTo(0, 0);
}

function stats(animes) {
  const root = el("div");
  const views = animes.flatMap((a) => Object.values(a.watched || {}).map((w) => w.at).filter(Boolean));
  const totalEps = animes.reduce((n, a) => n + Object.keys(a.watched || {}).length, 0);
  const finished = animes.filter((a) => a.finished).length;
  const today = dayStart(Date.now());

  // Episodes per day, last 14 days (index 13 = today)
  const perDay = new Array(14).fill(0);
  views.forEach((at) => {
    const i = 13 - Math.round((today - dayStart(at)) / DAY);
    if (i >= 0 && i < 14) perDay[i]++;
  });
  const week = perDay.slice(7).reduce((a, b) => a + b, 0);

  // Streak: consecutive days with at least one episode, ending today (or yesterday)
  const days = new Set(views.map(dayStart));
  let streak = 0;
  for (let d = days.has(today) ? today : today - DAY; days.has(d); d -= DAY) streak++;

  const tiles = el("div", "tiles");
  tiles.append(
    tile("tv", animes.length - finished, "En cours"),
    tile("circle-check-big", finished, "Finis"),
    tile("play", totalEps, totalEps > 1 ? "Épisodes vus" : "Épisode vu"),
    tile("clock", duration(totalEps * MIN_PER_EPISODE), "Temps estimé"),
    tile("calendar", week, "Cette semaine"),
    tile("flame", streak, streak > 1 ? "Jours d'affilée" : "Jour d'affilée")
  );
  root.append(tiles);

  if (!animes.length) {
    root.append(empty("popcorn", "Ouvre un épisode sur voiranime.cx pour commencer."));
    return root;
  }

  root.append(section("Activité · 14 derniers jours"), activity(perDay, today));

  const top = animes
    .map((a) => ({ a, n: Object.keys(a.watched || {}).length }))
    .filter((t) => t.n)
    .sort((x, y) => y.n - x.n)
    .slice(0, 5);
  if (top.length) {
    root.append(section("Les plus regardés"));
    const list = el("div", "top");
    top.forEach(({ a, n }) => {
      const item = el("div", "top-item");
      item.title = "Voir les épisodes";
      const name = el("div", "top-name");
      const t = el("span");
      t.textContent = a.title;
      const c = el("b");
      c.textContent = n + " ép.";
      name.append(t, c);
      const track = el("div", "track");
      const bar = el("div", "fill");
      bar.style.width = (n / top[0].n) * 100 + "%";
      track.append(bar);
      item.append(cover(a, 14), el("div", "top-body"));
      item.lastChild.append(name, track);
      item.addEventListener("click", () => showDetail(a.slug, "stats"));
      list.append(item);
    });
    root.append(list);
  }
  return root;
}

// Sync status: quota used, and animes too big to sync (kept on this computer only)
async function syncInfo(animes) {
  const box = el("div", "sync-info");
  const { used, total } = await VA.syncUsage();
  const line = el("div");
  line.append(lucide("cloud", 13), `Synchro Google : ${Math.ceil(used / 1024)} Ko / ${Math.round(total / 1024)} Ko`);
  const track = el("div", "track");
  const bar = el("div", "fill");
  bar.style.width = Math.min((used / total) * 100, 100) + "%";
  track.append(bar);
  box.append(line, track);
  const unsynced = animes.filter((a) => a.unsynced);
  if (unsynced.length) {
    const warn = el("div", "sync-warn");
    warn.append(
      lucide("cloud-off", 13),
      `Pas synchronisé (trop gros) : ${unsynced.map((a) => a.title).join(", ")}. Gardé sur cet ordi uniquement.`
    );
    box.append(warn);
  }
  return box;
}

function tile(icon, value, label) {
  const t = el("div", "tile");
  const i = el("span", "tile-icon");
  i.append(lucide(icon, 15));
  const v = el("div", "tile-value");
  v.textContent = value;
  const l = el("div", "tile-label");
  l.textContent = label;
  t.append(i, v, l);
  return t;
}

function section(text) {
  const h = el("h2");
  const s = el("span");
  s.textContent = text;
  h.append(s);
  return h;
}

function activity(perDay, today) {
  const max = Math.max(...perDay);
  const box = el("div", "chart");
  const bars = el("div", "bars");
  const tip = el("div", "tip");
  tip.hidden = true;
  perDay.forEach((n, i) => {
    const date = new Date(today - (13 - i) * DAY);
    const col = el("div", "col");
    const bar = el("div", "bar" + (n ? "" : " zero"));
    bar.style.height = max ? Math.max((n / max) * 100, n ? 6 : 0) + "%" : "0";
    col.append(bar);
    col.addEventListener("mouseenter", () => {
      tip.textContent =
        date.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" }) +
        " · " + n + " épisode" + (n > 1 ? "s" : "");
      tip.hidden = false;
      // Center on the bar, but keep the tooltip inside the chart
      const half = tip.offsetWidth / 2;
      const x = col.offsetLeft + col.offsetWidth / 2;
      tip.style.left = Math.min(Math.max(x, half + 4), box.clientWidth - half - 4) + "px";
      col.classList.add("hover");
    });
    col.addEventListener("mouseleave", () => {
      tip.hidden = true;
      col.classList.remove("hover");
    });
    bars.append(col);
  });
  const axis = el("div", "axis");
  [13, 6, 0].forEach((back) => {
    const s = el("span");
    s.textContent = back ? new Date(today - back * DAY).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }) : "Auj.";
    axis.append(s);
  });
  const peak = el("div", "peak");
  peak.textContent = max ? "max " + max : "Aucun épisode sur la période";
  box.append(peak, bars, tip, axis);
  return box;
}

function dayStart(t) {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function duration(min) {
  if (min < 60) return min + " min";
  const h = Math.floor(min / 60);
  if (h < 48) return h + " h" + (min % 60 ? " " + String(min % 60).padStart(2, "0") : "");
  return Math.round(h / 24) + " j";
}

// ---- Screen 4: achievements (definitions in achievements.js, coins in coins.js) ----
//
// A newly unlocked achievement first shows as a mystery coin ("?", wobbling, glowing) with
// "Clique pour découvrir". Clicking it plays the reveal: the coin shakes harder and harder, a
// flash, light rays, confetti, and the real coin spins in. Only then is it marked as seen
// (chrome.storage.local "ach:seen").

const TIER_ORDER = ["bronze", "silver", "gold", "platinum", "legend"];
const SEEN_KEY = "ach:seen";
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;

async function showAchievements() {
  const list = await ACH.progress(await VA.all());
  screen(achEl);

  const seen = (await chrome.storage.local.get(SEEN_KEY))[SEEN_KEY] || [];
  const fresh = new Set(list.filter((a) => a.done && !seen.includes(a.id)).map((a) => a.id));

  const done = list.filter((a) => a.done).length;
  const head = el("div", "ach-head");
  const big = el("div", "ach-count");
  const num = el("span");
  big.append(lucide("trophy", 20), num, ` / ${list.length}`);
  countUp(num, done);
  const track = el("div", "track");
  const fill = el("div", "fill");
  track.append(fill);
  requestAnimationFrame(() => requestAnimationFrame(() => (fill.style.width = (done / list.length) * 100 + "%")));
  const sub = el("div", "ach-sub");
  sub.textContent = done === list.length
    ? "Vitrine complète. Respect."
    : "Marque les génériques des épisodes que tu regardes : ça les rend passables pour tout le monde sur AniSkip.";

  const tiers = el("div", "ach-tiers");
  TIER_ORDER.forEach((t) => {
    const items = list.filter((a) => a.tier === t);
    const chip = el("div", "tier-chip");
    chip.append(coinEl({ tier: t, done: items.some((a) => a.done), emblem: "" }, 18));
    const label = el("span");
    label.textContent = `${TIERS[t]} ${items.filter((a) => a.done).length}/${items.length}`;
    chip.append(label);
    tiers.append(chip);
  });
  head.append(big, track, sub, tiers);

  // "N nouvelles pièces à découvrir" banner: opens the first one
  const banner = el("button", "new-banner");
  const renderBanner = () => {
    const n = [...fresh].length;
    banner.hidden = !n;
    banner.replaceChildren(
      lucide("sparkles", 16),
      n > 1 ? `${n} nouvelles pièces à découvrir !` : "Une nouvelle pièce à découvrir !",
      lucide("chevron-right", 16)
    );
  };
  renderBanner();
  banner.addEventListener("click", () => {
    const first = achBody.querySelector(".trophy-card.mystery-card");
    if (first) first.click();
  });

  const byTier = (a, b) => TIER_ORDER.indexOf(a.tier) - TIER_ORDER.indexOf(b.tier);
  let n = 0;
  const groups = [
    ["contrib", "Participation"],
    ["watch", "Visionnage"],
  ].flatMap(([g, title]) => {
    const items = list.filter((a) => a.group === g).sort(byTier);
    const h = section(title);
    const count = el("span", "pill");
    count.textContent = `${items.filter((a) => a.done).length} / ${items.length}`;
    h.append(count);
    const grid = el("div", "vitrine");
    items.forEach((a, i) => {
      const order = n++;
      const make = (isFresh) => {
        const card = achCard(a, i, order, isFresh);
        if (isFresh)
          card.onclick = () =>
            revealCoin(a, async () => {
              fresh.delete(a.id);
              const now = (await chrome.storage.local.get(SEEN_KEY))[SEEN_KEY] || [];
              await chrome.storage.local.set({ [SEEN_KEY]: [...new Set([...now, a.id])] });
              const plain = make(false);
              plain.classList.add("just-revealed");
              card.replaceWith(plain);
              renderBanner();
              achDot();
            });
        return card;
      };
      grid.append(make(fresh.has(a.id)));
    });
    return [h, grid];
  });

  achBody.replaceChildren(head, banner, ...groups);
  window.scrollTo(0, 0);
}

function achCard(a, i, order, isFresh) {
  const card = el("button", "trophy-card" + (a.done ? " unlocked" : "") + (isFresh ? " mystery-card" : ""));
  card.style.setProperty("--i", order);
  const coin = coinEl(a, 70, (i % 3) * 0.9 + Math.floor(i / 3) * 0.4);
  if (isFresh) coin.classList.add("mystery");
  card.append(coin);
  const name = el("div", "trophy-name");
  name.textContent = isFresh ? "Nouvelle pièce\u00a0!" : a.name;
  card.append(name);
  if (isFresh) {
    const hint = el("div", "tap-hint");
    hint.append(lucide("sparkles", 11), "Clique pour découvrir");
    card.append(hint);
  } else if (a.done) {
    const tier = el("div", "trophy-tier t-" + a.tier);
    tier.textContent = TIERS[a.tier];
    card.append(tier);
  } else {
    card.append(progressRow(a));
  }
  if (!isFresh) card.onclick = () => achModal(a);
  tilt(card);
  return card;
}

function progressRow(a, sep = "/") {
  const row = el("div", "achv-progress");
  const track = el("div", "track");
  const fill = el("div", "fill");
  fill.style.width = Math.min(a.value / a.goal, 1) * 100 + "%";
  track.append(fill);
  const n = el("span");
  n.textContent = `${Math.min(a.value, a.goal)}${sep}${a.goal}`;
  row.append(track, n);
  return row;
}

// The card leans toward the mouse.
function tilt(card) {
  if (REDUCED) return;
  card.addEventListener("mousemove", (e) => {
    const r = card.getBoundingClientRect();
    card.style.setProperty("--ry", ((e.clientX - r.left) / r.width - 0.5) * 18 + "deg");
    card.style.setProperty("--rx", -((e.clientY - r.top) / r.height - 0.5) * 18 + "deg");
  });
  card.addEventListener("mouseleave", () => {
    card.style.removeProperty("--rx");
    card.style.removeProperty("--ry");
  });
}

function countUp(node, target) {
  if (REDUCED || !target) return (node.textContent = target);
  const t0 = performance.now();
  const step = (t) => {
    const k = Math.min((t - t0) / 900, 1);
    node.textContent = Math.round(target * (1 - Math.pow(1 - k, 3)));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// Big spinning coin with the details
function achModal(a) {
  const overlay = el("div", "ach-modal");
  const box = el("div", "ach-modal-box tier-bg-" + a.tier + (a.done ? " has-rays" : ""));
  const rays = el("div", "rays");
  const coin = coinEl(a, 150);
  coin.classList.add("showcase");
  const tier = el("div", "trophy-tier t-" + a.tier);
  tier.textContent = TIERS[a.tier];
  const name = el("div", "ach-modal-name");
  name.textContent = a.name;
  const desc = el("div", "ach-modal-desc");
  desc.textContent = a.desc;
  box.append(rays, coin, tier, name, desc);
  if (!a.done) box.append(progressRow(a, " / "));
  const close = el("button", "icon-btn ach-modal-close");
  close.title = "Fermer";
  close.append(lucide("x", 16));
  box.append(close);
  overlay.append(box);
  const remove = () => overlay.remove();
  overlay.addEventListener("click", (e) => e.target === overlay && remove());
  close.addEventListener("click", remove);
  document.body.append(overlay);
}

// Reveal of a new coin, staged like a gacha pull: the higher the rarity, the longer the build-up
// and the bigger the show. While charging, the aura climbs through the tier colours
// (white → copper → silver → gold → ice → rainbow) and stops on the coin's tier.
//   bronze    short shake, puff of dust, one turn
//   silver    + flash, slow rays, burst of stars, two turns
//   gold      + light motes sucked into the coin, shockwave, screen shake, raining coins, three turns
//   platinum  + spotlight from above, double shockwave, ice shards, four turns
//   legend    + blackout and heartbeat, light leaking out of the coin, triple shockwave, fireworks,
//             aurora, rainbow title letter by letter, six turns
const REVEAL = {
  bronze: { charge: 800, spins: 1, spin: 1.1, title: "Pièce de bronze" },
  silver: { charge: 1300, spins: 2, spin: 1.4, title: "Pièce d'argent !" },
  gold: { charge: 1900, spins: 3, spin: 1.7, title: "Pièce en or !" },
  platinum: { charge: 2600, spins: 4, spin: 2, title: "Platine !!" },
  legend: { charge: 3600, spins: 6, spin: 2.6, title: "LÉGENDAIRE" },
};

function revealCoin(a, onSeen) {
  const cfg = REVEAL[a.tier] || REVEAL.bronze;
  const rank = TIER_ORDER.indexOf(a.tier); // 0..4
  const overlay = el("div", `reveal tier-bg-${a.tier} r-${a.tier}`);
  overlay.style.setProperty("--charge", (REDUCED ? 0 : cfg.charge) + "ms");
  overlay.style.setProperty("--spins", cfg.spins);
  overlay.style.setProperty("--spin", cfg.spin + "s");

  const title = el("div", "reveal-title");
  title.textContent = "Nouvelle pièce !";
  const stage = el("div", "reveal-stage");
  const fx = el("div", "fx"); // everything behind the coin
  const aura = el("div", "charge-aura");
  const rays = el("div", "rays");
  const leak = el("div", "rays leak");
  const coin = coinEl(a, 160);
  coin.classList.add("mystery");
  const burst = el("div", "burst");
  fx.append(aura, rays, leak);
  stage.append(fx, coin, burst);

  const text = el("div", "reveal-text");
  const tier = el("div", "trophy-tier t-" + a.tier);
  tier.textContent = TIERS[a.tier];
  const name = el("div", "ach-modal-name");
  name.textContent = a.name;
  const desc = el("div", "ach-modal-desc");
  desc.textContent = a.desc;
  const ok = el("button", "btn primary reveal-ok");
  ok.append(lucide("check", 14), "Génial !");
  text.append(tier, name, desc, ok);

  const tapHint = el("div", "tap-hint big");
  tapHint.append(lucide("sparkles", 13), "Clique sur la pièce !");
  const spot = el("div", "spotlight");
  const aurora = el("div", "aurora");
  overlay.append(aurora, spot, title, stage, tapHint, text);
  document.body.append(overlay);

  let state = "waiting";
  const open = () => {
    if (state !== "waiting") return;
    state = "opening";
    tapHint.remove();
    overlay.classList.add("charging");
    if (rank >= 2 && !REDUCED) motes(fx, cfg.charge, rank);
    setTimeout(burstOut, REDUCED ? 0 : cfg.charge);
  };

  const burstOut = () => {
    overlay.classList.remove("charging");
    overlay.classList.add("revealed");
    const flash = el("div", "flash");
    overlay.append(flash);
    setTimeout(() => flash.remove(), 1500);
    coin.classList.remove("mystery");
    coin.classList.add("revealing");
    title.replaceChildren(...titleLetters(cfg.title, a.tier === "legend"));
    if (!REDUCED) {
      if (rank >= 1) shockwaves(stage, rank - 1); // 0, 1, 2 or 3 rings
      particles(burst, a.tier);
      if (a.tier === "gold") coinRain(overlay);
      if (a.tier === "legend") [350, 800, 1300, 1900].forEach((d) => setTimeout(() => firework(overlay), d));
    }
    setTimeout(() => {
      coin.classList.remove("revealing");
      coin.classList.add("showcase");
    }, cfg.spin * 1000);
    state = "open";
    onSeen();
  };

  coin.addEventListener("click", open);
  overlay.addEventListener("click", (e) => {
    if (state === "waiting") return open();
    if (state === "open" && (e.target === overlay || ok.contains(e.target))) overlay.remove();
  });
}

// Title, letter by letter for the legend (each letter pops in turn).
function titleLetters(text, perLetter) {
  if (!perLetter) {
    const t = el("span", "title-pop");
    t.textContent = text;
    return [t];
  }
  return [...`✦ ${text} ✦`].map((ch, i) => {
    const l = el("span", "letter");
    l.textContent = ch === " " ? " " : ch;
    l.style.setProperty("--i", i);
    return l;
  });
}

// Light motes sucked into the coin during the build-up (gold and up).
function motes(box, duration, rank) {
  const count = [0, 0, 14, 22, 34][rank];
  const colors = ["#fde68a", "#fff", "#bae6fd", "#f0abfc"];
  for (let i = 0; i < count; i++) {
    const m = el("i", "mote");
    const angle = Math.random() * Math.PI * 2;
    const dist = 130 + Math.random() * 70;
    m.style.setProperty("--x", Math.cos(angle) * dist + "px");
    m.style.setProperty("--y", Math.sin(angle) * dist + "px");
    m.style.setProperty("--c", colors[i % (rank + 1 > 4 ? 4 : rank)]);
    m.style.setProperty("--d", (Math.random() * duration * 0.7).toFixed(0) + "ms");
    m.style.setProperty("--t", (500 + Math.random() * 500).toFixed(0) + "ms");
    box.append(m);
  }
  setTimeout(() => box.querySelectorAll(".mote").forEach((m) => m.remove()), duration + 200);
}

function shockwaves(stage, n) {
  for (let i = 0; i < n; i++) {
    const r = el("div", "shock");
    r.style.animationDelay = i * 0.22 + "s";
    stage.append(r);
    setTimeout(() => r.remove(), 1600 + i * 220);
  }
}

// The burst itself: a different material per tier.
const PARTICLES = {
  bronze: { count: 16, kind: "dust", dist: [40, 90], colors: ["#c27a43", "#8a4b22", "#f8cfa6", "#a16207"] },
  silver: { count: 26, kind: "star", dist: [70, 150], colors: ["#ffffff", "#e2e8f0", "#cbd5e1", "#bfdbfe"] },
  gold: { count: 48, kind: "confetti", dist: [90, 200], colors: ["#fde047", "#facc15", "#f97316", "#fff7d6"] },
  platinum: { count: 56, kind: "shard", dist: [100, 220], colors: ["#e0f2fe", "#93c5fd", "#ffffff", "#c4b5fd"] },
  legend: { count: 90, kind: "confetti", dist: [110, 260], colors: ["#f472b6", "#a78bfa", "#60a5fa", "#34d399", "#facc15", "#fb923c"] },
};

function particles(box, tier, at = null) {
  const p = PARTICLES[tier] || PARTICLES.gold;
  const count = at ? 28 : p.count; // fireworks: smaller bursts
  for (let i = 0; i < count; i++) {
    const kind = p.kind === "confetti" && i % 3 === 0 ? "round" : p.kind;
    const c = el("i", "confetto " + kind);
    const angle = Math.random() * Math.PI * 2;
    const dist = p.dist[0] + Math.random() * (p.dist[1] - p.dist[0]);
    c.style.setProperty("--x", Math.cos(angle) * dist + "px");
    c.style.setProperty("--y", Math.sin(angle) * dist - (kind === "dust" ? 10 : 40) + "px");
    c.style.setProperty("--r", (Math.random() * 720 - 360).toFixed(0) + "deg");
    c.style.setProperty("--c", p.colors[i % p.colors.length]);
    c.style.setProperty("--t", (0.9 + Math.random() * 0.9).toFixed(2) + "s");
    if (at) c.style.setProperty("--g", "30px");
    box.append(c);
  }
  setTimeout(() => box.replaceChildren(), 2200);
}

// Gold: little coins falling from the top.
function coinRain(overlay) {
  const rain = el("div", "coin-rain");
  for (let i = 0; i < 22; i++) {
    const c = el("i");
    c.style.left = Math.random() * 100 + "%";
    c.style.setProperty("--d", (Math.random() * 0.9).toFixed(2) + "s");
    c.style.setProperty("--t", (1.2 + Math.random() * 0.8).toFixed(2) + "s");
    rain.append(c);
  }
  overlay.append(rain);
  setTimeout(() => rain.remove(), 3200);
}

// Legend: fireworks bursting around.
function firework(overlay) {
  const box = el("div", "burst firework");
  box.style.left = 15 + Math.random() * 70 + "%";
  box.style.top = 12 + Math.random() * 45 + "%";
  overlay.append(box);
  particles(box, "legend", true);
  setTimeout(() => box.remove(), 2300);
}

// Dot (and wiggle) on the trophy button when there is a coin to discover.
async function achDot() {
  const btn = document.getElementById("open-ach");
  const list = await ACH.progress(await VA.all());
  const seen = (await chrome.storage.local.get(SEEN_KEY))[SEEN_KEY] || [];
  const n = list.filter((a) => a.done && !seen.includes(a.id)).length;
  btn.classList.toggle("has-new", n > 0);
  btn.title = n ? `Succès : ${n} nouvelle${n > 1 ? "s" : ""} pièce${n > 1 ? "s" : ""} à découvrir !` : "Succès";
}
achDot();

// ---- Google Drive sync (cloud.js, run by background.js) ----
// Turned on by the sign-in (social.js SB.login, same Google account), off by "Se déconnecter".
// Its state and "sync now" are in the Profil screen (profile.js shows cloudBox there).

const cloudBox = document.getElementById("cloud");

async function cloudAsk(va) {
  return chrome.runtime.sendMessage({ va });
}

function renderCloud(st, busy = false) {
  const b = el("button", "ghost");
  const label = el("span");
  if (busy) {
    b.classList.add("busy");
    b.append(lucide("refresh-cw", 14));
    label.textContent = "Synchro…";
  } else if (!st.on) {
    b.append(lucide("cloud", 14));
    label.textContent = "Activer la synchro";
    b.title = "Synchroniser avec ton compte Google (autres PC, appli Android)";
  } else if (st.error === "auth") {
    b.classList.add("err");
    b.append(lucide("cloud-off", 14));
    label.textContent = "Reconnecter";
    b.title = "La connexion à Google a expiré : clique pour te reconnecter";
  } else if (st.error) {
    b.classList.add("err");
    b.append(lucide("cloud-off", 14));
    label.textContent = "Hors ligne";
    b.title = "Synchro impossible pour l'instant : clique pour réessayer";
  } else {
    b.classList.add("on");
    b.append(lucide("cloud-check", 14));
    label.textContent = st.at ? syncAgo(st.at) : "Synchronisé";
    b.title = "Synchronisé avec Google Drive : clique pour synchroniser maintenant";
  }
  b.append(label);
  b.disabled = busy;
  b.addEventListener("click", () => cloudRun(!st.on || st.error === "auth" ? "connect" : "sync"));
  cloudBox.replaceChildren(b);
}

function syncAgo(at) {
  const min = Math.round((Date.now() - at) / 60000);
  if (min < 1) return "À l'instant";
  if (min < 60) return `Il y a ${min} min`;
  if (min < 1440) return `Il y a ${Math.round(min / 60)} h`;
  return `Il y a ${Math.round(min / 1440)} j`;
}

async function cloudRun(va) {
  const before = await syncSnapshot();
  renderCloud({}, true);
  const st = await cloudAsk(va).catch((e) => ({ on: true, error: "network", msg: String(e) }));
  if (st && st.error && typeof st.error === "string" && !["auth", "network"].includes(st.error)) {
    // connect() failed: consent window closed, or the Google project refused the account
    alert("Connexion à Google impossible : " + st.error);
  }
  renderCloud(st && "on" in st ? st : await cloudState());
  // Something came from Drive: redraw (the calendar redraws itself on its own)
  if (before !== (await syncSnapshot()) && tab !== "calendar") renderHome();
}

async function cloudState() {
  return (await chrome.storage.local.get("cloud:state"))["cloud:state"] || { on: false };
}

async function syncSnapshot() {
  return JSON.stringify(await chrome.storage.sync.get(null));
}

// On opening: show the state, and sync in the background if connected
cloudState().then((st) => {
  renderCloud(st);
  if (st.on) cloudRun("sync");
});
// Signed in or out (from here or the background): redraw
chrome.storage.onChanged.addListener((ch, area) => {
  if (area === "local" && ch["cloud:state"] && !cloudBox.classList.contains("busy")) renderCloud(ch["cloud:state"].newValue || { on: false });
});

// ---- Autoplay setting (content.js / player.js) ----

const autoplayBox = document.getElementById("autoplay");
const autoplayRow = document.getElementById("autoplay-opt");
chrome.storage.sync.get("opt:autoplay").then((o) => (autoplayBox.checked = !!o["opt:autoplay"]));
autoplayBox.addEventListener("change", () => chrome.storage.sync.set({ "opt:autoplay": autoplayBox.checked }));

// ---- Backup: export / import all data as JSON ----

// Full backup: everything the extension keeps (progress, subscriptions, achievements, marked
// openings, release tracking...), synced and local. Older backups were the anime list only:
// still accepted by the import.
document.getElementById("export").addEventListener("click", async () => {
  const data = {
    app: "va-tracker",
    v: 2,
    at: new Date().toISOString(),
    sync: await chrome.storage.sync.get(null),
    local: await chrome.storage.local.get(null),
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const a = el("a");
  a.href = URL.createObjectURL(blob);
  a.download = `va-tracker-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
});

// DNS help: voiranime blocked by the internet provider → Cloudflare's DNS. In a window, with
// the steps for the browser (extension) or for Android's private DNS (app, html.mobile).
document.getElementById("dns-help").addEventListener("click", () => dnsHelp());

function dnsHelp() {
  const phone = document.documentElement.classList.contains("mobile");
  const overlay = el("div", "ach-modal dns-modal");
  const box = el("div", "ach-modal-box");
  const icon = el("div", "invite-icon");
  icon.append(lucide("globe", 32));
  const name = el("div", "ach-modal-name");
  name.textContent = "voiranime ne s'ouvre pas ?";
  const desc = el("div", "invite-text");
  desc.textContent = phone
    ? "L'appli contourne déjà le blocage des opérateurs toute seule. Si voiranime ne s'ouvre toujours pas, passe ton téléphone sur le DNS gratuit de Cloudflare : ça prend une minute, en Wi-Fi comme en 4G/5G."
    : "Ton opérateur ou ta box bloque sûrement le site. Passe ton navigateur sur le DNS gratuit de Cloudflare : ça prend une minute.";

  const steps = el("ol", "dns-steps");
  const value = phone ? "one.one.one.one" : "1.1.1.1";
  const list = phone
    ? [
        "Ouvre les <b>paramètres réseau</b> (bouton ci-dessous). Samsung : <b>Connexions → Autres paramètres de connexion</b>.",
        "Touche <b>DNS privé</b>, puis <b>Nom d'hôte du fournisseur de DNS privé</b>.",
        "Écris l'adresse ci-dessous, puis <b>Enregistrer</b> :",
        "Reviens ici et rouvre voiranime.",
      ]
    : [
        "Ouvre les <b>réglages de sécurité</b> du navigateur (bouton ci-dessous).",
        "Active <b>Utiliser un DNS sécurisé</b>.",
        "Dans la liste, choisis <b>Cloudflare (1.1.1.1)</b>.",
        "Recharge voiranime.",
      ];
  list.forEach((html, i) => {
    const li = el("li");
    const n = el("span", "dns-n");
    n.textContent = i + 1;
    const t = el("span");
    t.innerHTML = html;
    li.append(n, t);
    if (phone && i === 2) t.append(copyChip(value));
    steps.append(li);
  });

  const close = el("button", "btn ghost");
  close.textContent = "Fermer";
  const open = el("button", "btn primary");
  open.append(lucide("external-link", 14), phone ? "Paramètres réseau" : "Ouvrir les réglages");
  const btns = el("div", "invite-btns");
  btns.append(close, open);
  box.append(icon, name, desc, steps, btns);
  if (!phone) {
    const note = el("div", "dns-note");
    note.innerHTML = "Edge : <b>Paramètres → Confidentialité, recherche et services → Sécurité</b>. "
      + "Pour tout l'ordinateur : DNS <b>1.1.1.1</b> et <b>1.0.0.1</b> dans les réglages réseau de Windows ou du Mac.";
    box.append(note);
  }
  overlay.append(box);
  const remove = () => overlay.remove();
  overlay.addEventListener("click", (e) => e.target === overlay && remove());
  close.addEventListener("click", remove);
  open.addEventListener("click", () =>
    // chrome:// also opens the settings in Edge, Brave and Opera; va: is the app's (Bridge.java)
    chrome.tabs.create({ url: phone ? "va:network-settings" : "chrome://settings/security" })
  );
  document.body.append(overlay);
}

// The value to type, with a button that copies it
function copyChip(text) {
  const chip = el("button", "dns-copy");
  const code = el("code");
  code.textContent = text;
  const label = el("span", "dns-copy-lbl");
  const show = (done) => {
    label.replaceChildren(lucide(done ? "check" : "copy", 13), done ? "Copié" : "Copier");
    chip.classList.toggle("done", done);
  };
  show(false);
  chip.append(code, label);
  chip.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(text);
      show(true);
      setTimeout(() => show(false), 2000);
    } catch {
      // no clipboard: select the text so it can be copied by hand
      getSelection().selectAllChildren(code);
    }
  });
  return chip;
}

document.getElementById("import").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (data && data.app === "va-tracker" && data.sync && data.local) {
      const n = Object.keys(data.sync).filter((k) => k.startsWith("s:")).length;
      if (!confirm(`Restaurer cette sauvegarde du ${new Date(data.at).toLocaleDateString("fr-FR")} (${n} anime${n > 1 ? "s" : ""}, abonnements, succès…) ? Les données actuelles portant les mêmes noms seront remplacées.`)) return;
      await chrome.storage.local.set(data.local);
      await chrome.storage.sync.set(data.sync);
      location.reload();
      return;
    }
    if (!Array.isArray(data)) throw new Error("format");
    for (const a of data) if (a && a.slug) await VA.save(a, false);
    renderHome();
  } catch {
    alert("Fichier invalide.");
  } finally {
    e.target.value = "";
  }
});

// ---- Helpers ----

function cover(anime, iconSize) {
  // Only data: URLs work here (the site blocks direct image loading).
  if (anime.cover && anime.cover.startsWith("data:")) {
    const img = el("img", "cover");
    img.src = anime.cover;
    return img;
  }
  const ph = el("span", "cover placeholder");
  ph.append(lucide("tv-minimal-play", iconSize));
  return ph;
}

function favButton(anime, refresh) {
  const b = el("button", "fav" + (anime.favorite ? " on" : ""));
  b.title = anime.favorite ? "Retirer des favoris" : "Ajouter aux favoris";
  b.append(lucide("star", 17));
  b.addEventListener("click", async (e) => {
    e.stopPropagation(); // don't open the series when clicking the star in the list
    anime.favorite = !anime.favorite;
    await VA.save(anime, false);
    refresh();
  });
  return b;
}

async function setTags(anime, tags) {
  anime.tags = tags;
  await VA.save(anime, false);
  showDetail(anime.slug);
}

function empty(icon, text) {
  const box = el("div", "empty");
  const bubble = el("span", "bubble");
  bubble.append(lucide(icon, 24));
  const p = el("div");
  p.textContent = text;
  box.append(bubble, p);
  return box;
}

// Episode picker in the app's style (a <select> opens a list drawn by the system, white on
// Windows and Linux): a button, and a scrolling list under it (or above, near the bottom).
// Keyboard: arrows, Enter, Escape, and typing a number jumps to that episode.
// nums: episode numbers in order; value: the chosen one or null; onChange(n)
function episodeSelect(nums, value, onChange, placeholder = "Choisir") {
  const box = el("div", "ep-select");
  const btn = el("button", "ep-select-btn");
  btn.type = "button";
  btn.setAttribute("aria-haspopup", "listbox");
  const label = el("span");
  btn.append(label, lucide("chevron-down", 14));
  const list = el("div", "ep-select-list");
  list.setAttribute("role", "listbox");
  list.hidden = true;
  // The options are drawn when the list is first opened: 1100 of them (One Piece) made every
  // fiche slow to open, and the bubble slow to answer
  const opts = new Map();
  const build = () => {
    if (opts.size || !nums.length) return;
    const frag = document.createDocumentFragment();
    for (const n of nums) {
      const o = el("div", "ep-select-opt");
      o.setAttribute("role", "option");
      o.dataset.n = n;
      o.textContent = `Ép. ${n}`;
      opts.set(n, o);
      frag.append(o);
    }
    list.append(frag);
  };
  box.append(btn, list);

  let active = null; // highlighted while the list is open
  const show = () => {
    label.textContent = value == null ? placeholder : `Ép. ${value}`;
    btn.classList.toggle("empty", value == null);
  };
  const opt = (n) => opts.get(n);
  const highlight = (n, center = false) => {
    opt(active)?.classList.remove("active");
    active = n;
    const o = opt(n);
    if (!o) return;
    o.classList.add("active");
    if (center) list.scrollTop = o.offsetTop - list.clientHeight / 2 + o.offsetHeight / 2;
    else o.scrollIntoView({ block: "nearest" });
  };
  const outside = (e) => !box.contains(e.target) && close();
  const open = () => {
    const r = btn.getBoundingClientRect();
    box.classList.toggle("up", innerHeight - r.bottom < 250 && r.top > innerHeight - r.bottom);
    build();
    list.hidden = false;
    box.classList.add("open");
    opt(value)?.classList.add("chosen");
    highlight(value ?? nums[nums.length - 1], true);
    document.addEventListener("pointerdown", outside, true);
  };
  const close = () => {
    list.hidden = true;
    box.classList.remove("open");
    document.removeEventListener("pointerdown", outside, true);
  };
  const pick = (n) => {
    opt(value)?.classList.remove("chosen");
    value = n;
    show();
    close();
    btn.focus();
    onChange(n);
  };

  btn.addEventListener("click", () => (list.hidden ? open() : close()));
  list.addEventListener("click", (e) => {
    const o = e.target.closest(".ep-select-opt");
    if (o) pick(Number(o.dataset.n));
  });
  let typed = "";
  let typedAt = 0;
  box.addEventListener("keydown", (e) => {
    const i = nums.indexOf(active);
    if (e.key === "Escape" && !list.hidden) {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (list.hidden) return open();
      const j = Math.min(nums.length - 1, Math.max(0, i + (e.key === "ArrowDown" ? 1 : -1)));
      highlight(nums[j]);
    } else if (e.key === "Enter" && !list.hidden) {
      e.preventDefault();
      if (active != null) pick(active);
    } else if (/^[0-9]$/.test(e.key)) {
      // "1101" typed: jump to episode 1101 (or the first one starting with these digits)
      typed = (Date.now() - typedAt < 900 ? typed : "") + e.key;
      typedAt = Date.now();
      if (list.hidden) open();
      const n = nums.find((x) => String(x) === typed) ?? nums.find((x) => String(x).startsWith(typed));
      if (n != null) highlight(n, true);
    }
  });
  show();
  return box;
}

// The search fields' "×": in the app's colors (not the browser's blue one), shown as soon as
// there is text, and usable without being in the field
function clearable(label) {
  const input = label.querySelector("input");
  const x = el("button", "search-clear");
  x.type = "button";
  x.title = "Effacer";
  x.append(lucide("x", 14, 2.5));
  x.addEventListener("pointerdown", (e) => e.preventDefault()); // keep the focus where it is
  x.addEventListener("click", (e) => {
    e.preventDefault();
    input.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  input.after(x);
  return label;
}

function el(tag, cls) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  return n;
}

renderHome();
