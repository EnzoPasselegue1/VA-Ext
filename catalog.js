// The whole anime catalogue (AniList) and the "À voir" list (WATCH, anilist.js):
// - "À voir" tab of the list: the series to watch, with where to watch them on voiranime;
// - Explorer screen: trending, this season, popular, best rated, by genre, or a search, as a
//   grid of posters loaded page by page;
// - series sheet: summary (in French from voiranime when it has one), "À voir", releases
//   subscription, play on voiranime;
// - under the home search: matches from the catalogue, to add them in one click.
// Uses the popup helpers (el, lucide, section, empty, screen…) from popup.js and calendar.js.

const exploreEl = document.getElementById("explore");
const exploreBody = document.getElementById("explore-body");
const mediaEl = document.getElementById("media");
const mediaBody = document.getElementById("media-body");
let mediaFrom = "home"; // screen the sheet's "back" returns to

document.getElementById("open-explore").addEventListener("click", () => showExplore());
document.getElementById("explore-back").addEventListener("click", () => showHome());
document.getElementById("media-back").addEventListener("click", () =>
  mediaFrom === "explore" ? showExplore() : mediaFrom === "quiz" ? showQuiz() : mediaFrom === "friends" ? showFriends() : mediaFrom === "chat" && chat ? showChat(chat.friend) : showHome()
);

// ---- Matching the catalogue with my series ----

// Comparable title of a voiranime series ("… VOSTFR" / "(VF)" dropped)
const titleKey = (t) => AL.words(t.replace(/\s*\(?\b(VF|VOSTFR)\b\)?\s*$/i, ""));

async function myIndex() {
  const index = new Map();
  for (const a of await VA.all()) {
    index.set("slug:" + a.slug, a);
    index.set(titleKey(a.title), a);
  }
  return index;
}

// My series for an AniList one (null when I haven't started it)
function mineOf(m, index, slug) {
  if (slug && index.get("slug:" + slug)) return index.get("slug:" + slug);
  for (const t of [m.title?.english, m.title?.romaji, m.t, m.r]) if (t && index.has(titleKey(t))) return index.get(titleKey(t));
  return null;
}

// "Ajouter à À voir" toggle. label: with text (series sheet)
function watchButton(m, ids, { label = false, onChange } = {}) {
  const b = el("button", "wl-btn" + (label ? " wide" : ""));
  const render = () => {
    const on = ids.has(m.id);
    b.classList.toggle("on", on);
    b.title = on ? "Retirer de « À voir »" : "Ajouter à « À voir »";
    b.replaceChildren(lucide(on ? "bookmark-check" : "bookmark-plus", label ? 15 : 14));
    if (label) b.append(on ? "Dans « À voir »" : "À voir");
  };
  b.addEventListener("click", async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (ids.has(m.id)) {
      ids.delete(m.id);
      await WATCH.remove(m.id);
    } else {
      ids.add(m.id);
      await WATCH.add(m);
      b.classList.remove("pop");
      void b.offsetWidth;
      b.classList.add("pop");
      navigator.vibrate?.(10);
    }
    render();
    onChange?.();
  });
  render();
  return b;
}

const score = (m) => (m.averageScore ? (m.averageScore / 10).toFixed(1).replace(".", ",") : "");
const kindYear = (m) => [AL.FORMATS[m.format] || "", m.seasonYear || ""].filter(Boolean).join(" · ");

function noMatch(text) {
  const n = el("div", "no-match");
  n.textContent = text;
  return n;
}

// ---- "À voir" tab ----

async function renderToWatch(root, q) {
  const [list, index] = await Promise.all([WATCH.all(), myIndex()]);
  // Started since then: it is in "En cours" now
  const left = list.filter((w) => {
    if (!mineOf(w, index, w.s)) return true;
    WATCH.remove(w.id);
    return false;
  });
  const shown = left.filter((w) => !q || w.t.toLowerCase().includes(q) || (w.r || "").toLowerCase().includes(q));
  if (tab !== "towatch") return;
  root.replaceChildren();
  if (!left.length) {
    const e = empty("bookmark", "Rien à voir pour l'instant. Ajoute des animes depuis l'Explorer ou avec la recherche.");
    const go = el("button", "btn primary");
    go.append(lucide("compass", 14), "Explorer le catalogue");
    go.addEventListener("click", () => showExplore());
    e.append(go, quizButton());
    return root.append(e);
  }
  if (!shown.length) root.append(noMatch("Pas dans « À voir »."));
  shown.forEach((w, i) => root.append(watchRow(w, i)));
  // Where to watch them: one voiranime search at a time, for the ones not looked up yet
  for (const w of shown.filter((w) => !WATCH.looked(w))) {
    try {
      Object.assign(w, { s: await WATCH.locate(w), v: VOIR.SEARCH });
    } catch {
      continue;
    }
    const old = root.querySelector(`[data-wl="${w.id}"]`);
    if (!old || tab !== "towatch") return;
    old.replaceWith(watchRow(w, 0, true));
  }
}

function watchRow(w, i, still = false) {
  const row = el("div", "anime wl-row" + (still ? " still" : ""));
  row.dataset.wl = w.id;
  row.style.setProperty("--i", i);
  let pic;
  if (w.c) {
    pic = el("img", "cover");
    pic.src = w.c;
    pic.alt = "";
  } else {
    pic = el("span", "cover placeholder");
    pic.append(lucide("tv-minimal-play", 18));
  }
  const info = el("div", "info");
  const title = el("div", "title");
  title.textContent = w.t;
  const meta = el("div", "meta");
  const where = el("span", "wl-where");
  if (!WATCH.looked(w)) where.textContent = "Recherche sur voiranime…";
  else if (w.s) where.append(lucide("play", 10), "VOSTFR dispo"), where.classList.add("ok");
  else where.textContent = "Pas encore sur voiranime";
  const facts = el("span");
  facts.textContent = [w.n ? `${w.n} ép.` : "", w.y || ""].filter(Boolean).join(" · ");
  meta.append(where, facts);
  info.append(title, meta);
  const play = el("a", "wl-play");
  play.href = WATCH.url(w);
  play.target = "_blank";
  play.title = w.s ? "Commencer sur voiranime" : "Chercher sur voiranime";
  play.append(lucide(w.s ? "play" : "search", 14));
  play.addEventListener("click", (e) => e.stopPropagation());
  const side = el("div", "side");
  side.append(play);
  row.append(pic, info, side);
  row.addEventListener("click", () => showMedia(w.id, "home"));
  return row;
}

// ---- Under the home search: the catalogue ----

let hintTimer = null;
let hintToken = 0;

function catalogHint(q) {
  clearTimeout(hintTimer);
  const mine = ++hintToken;
  if (q.length < 2) return;
  const box = el("div", "cat-hint");
  const h = section("Dans le catalogue");
  h.firstChild.prepend(lucide("compass", 13));
  const list = el("div", "cat-hint-list");
  list.append(dots());
  box.append(h, list);
  listEl.append(box);
  hintTimer = setTimeout(async () => {
    try {
      const [r, ids, index] = await Promise.all([AL.browse({ search: q }), WATCH.ids(), myIndex()]);
      if (mine !== hintToken) return;
      const items = r.items.filter((m) => !mineOf(m, index)).slice(0, 5);
      list.replaceChildren(...(items.length ? items.map((m) => hintRow(m, ids)) : [noMatch("Rien de plus dans le catalogue.")]));
      if (r.items.length > 5) {
        const more = el("button", "cat-more");
        more.append("Voir tout dans l'Explorer", lucide("chevron-right", 14));
        more.addEventListener("click", () => showExplore(q));
        list.append(more);
      }
    } catch {
      if (mine === hintToken) list.replaceChildren(noMatch("AniList ne répond pas, réessaie dans un moment."));
    }
  }, 350);
}

function hintRow(m, ids) {
  const row = el("div", "sub-row result cat-row");
  const thumb = el("span", "cal-thumb");
  thumb.style.backgroundImage = `url("${m.coverImage.large}")`;
  const body = el("div", "cal-ep-body");
  const t = el("div", "cal-ep-title");
  t.textContent = AL.title(m);
  const meta = el("div", "cal-ep-meta");
  meta.textContent = [kindYear(m), m.episodes ? `${m.episodes} ép.` : "", score(m) ? `★ ${score(m)}` : ""].filter(Boolean).join(" · ");
  body.append(t, meta);
  row.append(thumb, body, watchButton(m, ids));
  row.addEventListener("click", () => showMedia(m.id, "home"));
  return row;
}

function dots() {
  const d = el("div", "cat-dots");
  d.append(el("i"), el("i"), el("i"));
  return d;
}

// "Trouver quoi regarder": the questionnaire (quiz.js), offered where the lists are empty
function quizButton() {
  const b = el("button", "btn quiz-cta");
  b.append(lucide("sparkles", 14), "Trouver quoi regarder");
  b.addEventListener("click", () => showQuiz());
  return b;
}

// ---- Explorer ----

const EX_FILTERS = [
  ["trending", "Tendances", "flame", () => ({ sort: "TRENDING_DESC" })],
  ["season", "Cette saison", "calendar", () => ({ sort: "POPULARITY_DESC", ...AL.season() })],
  ["popular", "Populaires", "star", () => ({ sort: "POPULARITY_DESC" })],
  ["top", "Mieux notés", "award", () => ({ sort: "SCORE_DESC" })],
  ...Object.entries(AL.GENRES).map(([g, label]) => ["genre:" + g, label, null, () => ({ sort: "POPULARITY_DESC", genre: g })]),
];

let ex = null; // the Explorer, built on first opening and kept (filter, scroll…)

// query: open on this search (from the home search)
function showExplore(query) {
  screen(exploreEl);
  if (!ex) buildExplore();
  if (typeof query === "string" && query !== ex.input.value) {
    ex.input.value = query;
    exSet({ query });
    return window.scrollTo(0, 0);
  }
  window.scrollTo(0, ex.scroll || 0);
  exRefreshMarks();
}

function buildExplore() {
  const search = el("label", "search ex-search");
  const input = el("input");
  input.type = "search";
  input.placeholder = "Chercher dans tout le catalogue…";
  search.append(lucide("search", 15), input);
  clearable(search);
  const chips = el("div", "ex-chips");
  // "Pour toi": the questionnaire and its recommendations (quiz.js), not a filter of the grid
  const forYou = el("button", "chip for-you");
  forYou.append(lucide("sparkles", 12), "Pour toi");
  forYou.addEventListener("click", () => showQuiz());
  chips.append(forYou);
  for (const [id, label, icon] of EX_FILTERS) {
    const c = el("button", "chip" + (id.startsWith("genre:") ? " genre" : ""));
    c.dataset.f = id;
    if (icon) c.append(lucide(icon, 12));
    c.append(label);
    c.addEventListener("click", () => {
      input.value = "";
      exSet({ filter: id });
      c.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
    });
    chips.append(c);
  }
  const head = el("div", "ex-head");
  head.append(search, chips);
  const grid = el("div", "ex-grid");
  const more = el("div", "ex-more");
  more.append(dots());
  exploreBody.replaceChildren(head, grid, more);
  ex = { input, chips, grid, more, filter: "trending", query: "", page: 0, hasMore: true, loading: false, token: 0, scroll: 0, ids: new Set(), index: new Map() };
  let timer;
  input.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => exSet({ query: input.value.trim() }), 400);
  });
  new IntersectionObserver((e) => e[0].isIntersecting && exLoad()).observe(more);
  exSet({ filter: "trending" });
}

function exSet({ filter = ex.filter, query = "" }) {
  ex.filter = filter;
  ex.query = query.length >= 2 ? query : "";
  for (const c of ex.chips.querySelectorAll("[data-f]")) c.classList.toggle("active", !ex.query && c.dataset.f === ex.filter);
  ex.token++;
  ex.page = 0;
  ex.hasMore = true;
  ex.loading = false;
  ex.grid.replaceChildren();
  ex.grid.classList.remove("in");
  exLoad();
}

async function exLoad() {
  if (!ex.hasMore || ex.loading) return;
  const mine = ex.token;
  ex.loading = true;
  ex.more.hidden = false;
  try {
    const opts = ex.query ? { search: ex.query } : EX_FILTERS.find((f) => f[0] === ex.filter)[3]();
    const [r, ids, index] = await Promise.all([AL.browse({ ...opts, page: ex.page + 1 }), WATCH.ids(), myIndex()]);
    if (mine !== ex.token) return;
    ex.ids = ids;
    ex.index = index;
    ex.page++;
    ex.hasMore = r.more && ex.page < 20;
    r.items.forEach((m, i) => ex.grid.append(exCard(m, i)));
    if (!ex.grid.children.length) ex.grid.append(empty("search", "Aucun anime trouvé."));
  } catch {
    if (mine !== ex.token) return;
    ex.hasMore = false;
    if (!ex.grid.children.length) ex.grid.append(empty("cloud-off", "Impossible de joindre AniList pour l'instant. Réessaie dans un moment."));
  } finally {
    if (mine === ex.token) {
      ex.loading = false;
      ex.more.hidden = !ex.hasMore;
      // Still at the bottom (short page): next one
      if (ex.hasMore && !exploreEl.hidden && ex.more.getBoundingClientRect().top < innerHeight + 200) setTimeout(exLoad, 50);
    }
  }
}

function exCard(m, i) {
  const card = el("div", "ex-card");
  card.dataset.id = m.id;
  card.style.setProperty("--i", i % 24);
  const art = el("div", "ex-art");
  art.style.backgroundImage = `url("${m.coverImage.large}")`;
  art.style.setProperty("--c", m.coverImage.color || "#f97316");
  if (score(m)) {
    const s = el("span", "ex-score");
    s.append(lucide("star", 9), score(m));
    art.append(s);
  }
  art.append(exMark(m));
  const t = el("div", "ex-title");
  t.textContent = AL.title(m);
  const sub = el("div", "ex-sub");
  sub.textContent = kindYear(m);
  card.append(art, t, sub);
  card.addEventListener("click", () => showMedia(m.id, "explore"));
  card._m = m;
  return card;
}

// On a poster: "En cours" / "Fini" when it is in my list, else the "À voir" toggle
function exMark(m) {
  const a = mineOf(m, ex.index);
  if (!a) return watchButton(m, ex.ids);
  const b = el("span", "ex-mine");
  b.textContent = a.finished ? "Fini" : "En cours";
  return b;
}

// Back on the Explorer: the "À voir" marks may have changed on the sheet
async function exRefreshMarks() {
  [ex.ids, ex.index] = await Promise.all([WATCH.ids(), myIndex()]);
  for (const card of ex.grid.querySelectorAll(".ex-card")) card.querySelector(".wl-btn, .ex-mine")?.replaceWith(exMark(card._m));
}

// ---- Series sheet ----

let mediaToken = 0;

async function showMedia(id, from) {
  if (from === "explore") ex.scroll = window.scrollY;
  mediaFrom = from;
  screen(mediaEl);
  window.scrollTo(0, 0);
  const mine = ++mediaToken;
  const wait = el("div", "cal-loading");
  wait.append(dots());
  mediaBody.replaceChildren(wait);
  let m, ids, index, subs;
  try {
    [m, ids, index, subs] = await Promise.all([AL.details(id), WATCH.ids(), myIndex(), SUBS.all()]);
  } catch {
    if (mine === mediaToken) mediaBody.replaceChildren(empty("cloud-off", "Impossible de joindre AniList pour l'instant. Réessaie dans un moment."));
    return;
  }
  if (mine !== mediaToken) return;
  mediaBody.replaceChildren(mediaSheet(m, ids, index, subs, () => mine === mediaToken));
}

function mediaSheet(m, ids, index, subs, current) {
  const root = el("div", "ms");
  root.style.setProperty("--c", m.coverImage.color || "#f97316");
  if (m.bannerImage) {
    const banner = el("div", "ms-banner");
    banner.style.backgroundImage = `url("${m.bannerImage}")`;
    root.append(banner);
  }

  const hero = el("div", "hero ms-hero");
  const pic = el("img", "cover");
  pic.src = m.coverImage.large;
  pic.alt = "";
  const info = el("div", "hero-info");
  const title = el("div", "hero-title");
  const link = el("a");
  link.href = m.siteUrl;
  link.target = "_blank";
  link.title = "Voir la fiche sur AniList";
  link.textContent = AL.title(m);
  title.append(link);
  info.append(title);
  if (m.title.romaji && m.title.romaji !== AL.title(m)) {
    const alt = el("div", "ms-alt");
    alt.textContent = m.title.romaji;
    info.append(alt);
  }
  const facts = el("div", "ms-facts");
  const fact = (icon, text) => {
    if (!text) return;
    const f = el("span");
    if (icon) f.append(lucide(icon, 11));
    f.append(String(text));
    facts.append(f);
  };
  fact(null, kindYear(m));
  fact(null, m.episodes ? `${m.episodes} ép.` : "");
  fact("star", score(m));
  fact(null, m.studios?.nodes?.[0]?.name);
  const status = el("span", "ms-status " + (m.status || "").toLowerCase());
  status.textContent = AL.STATUS[m.status] || "";
  info.append(facts, status);
  hero.append(pic, info);

  // Genres: to the Explorer, filtered on it
  const genres = el("div", "chips ms-genres");
  for (const g of m.genres || []) {
    const c = el("button", "chip");
    c.textContent = AL.GENRES[g] || g;
    if (AL.GENRES[g]) {
      c.title = "Explorer ce genre";
      c.addEventListener("click", () => {
        showExplore();
        ex.input.value = "";
        exSet({ filter: "genre:" + g });
        ex.chips.querySelector(`[data-f="genre:${g}"]`)?.scrollIntoView({ block: "nearest", inline: "center" });
        window.scrollTo(0, 0);
      });
    } else c.disabled = true;
    genres.append(c);
  }

  // Watch / À voir, or "already in my list"
  const actions = el("div", "actions");
  const where = el("div", "ms-where");
  where.append(dots());
  const mineNow = mineOf(m, index);
  const play = el("a", "btn primary");
  play.target = "_blank";
  play.href = SUBS.url({ t: AL.title(m), s: "" });
  play.append(lucide("search", 14), "Chercher sur voiranime");
  if (mineNow) {
    const open = el("button", "btn primary");
    open.append(lucide("tv-minimal-play", 14), mineNow.finished ? "Dans tes animes finis" : "Dans tes animes en cours");
    open.addEventListener("click", () => showDetail(mineNow.slug, "home"));
    actions.append(open);
  } else actions.append(play, watchButton(m, ids, { label: true }));
  // To friends (friends.js)
  actions.append(recommendButton({ id: m.id, title: AL.title(m), cover: m.coverImage?.large }, { label: !!mineNow }));

  // Releases (while airing)
  let bell = null;
  if (["RELEASING", "NOT_YET_RELEASED"].includes(m.status)) {
    bell = el("div", "detail-bell");
    const b = bellButton(m, subs);
    const text = el("span", "detail-bell-cta");
    const sync = () => (text.textContent = subs[m.id] ? "Abonné aux sorties" : "M'abonner aux sorties");
    sync();
    b.addEventListener("click", () => setTimeout(sync, 0));
    const next = el("div", "detail-bell-text");
    const n = m.nextAiringEpisode;
    next.textContent = n ? `Ép. ${n.episode} ${dayLabel(n.airingAt).toLowerCase()} à ${timeLabel(n.airingAt)}` : "Date du prochain épisode inconnue";
    bell.append(b, el("div"));
    bell.lastChild.append(text, next);
    bell.addEventListener("click", (e) => e.target === bell && b.click());
  }

  const sumH = section("Résumé");
  const sum = el("div", "ms-summary");
  const english = (m.description || "").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "").replace(/\n{2,}/g, "\n").trim();
  sum.textContent = english || "Pas de résumé.";
  sum.addEventListener("click", () => sum.classList.toggle("open"));

  root.append(hero, genres, actions, where);
  if (bell) root.append(bell);
  root.append(sumH, sum);

  // On voiranime: where to watch, and its French summary
  (async () => {
    const slug = await sheetSlug(m);
    if (!current()) return;
    const platforms = AL.platforms(m);
    where.replaceChildren();
    if (!slug) {
      where.classList.add("none");
      where.append(lucide("circle-plus", 13), "Pas encore trouvé sur voiranime" + (platforms.length ? ` · en France : ${platforms.join(", ")}` : ""));
      return;
    }
    let page = null;
    try {
      page = await VOIR.page(slug);
    } catch {}
    if (!current()) return;
    where.classList.add("ok");
    const eps = page?.last ? ` · ${page.last.n} épisode${page.last.n > 1 ? "s" : ""}` : "";
    where.append(lucide("circle-check-big", 13), "Disponible en VOSTFR sur voiranime" + eps);
    play.href = page?.first?.url || `${VOIR.ORIGIN}/anime/${slug}/`;
    play.replaceChildren(lucide("play", 14), page?.first ? `Regarder l'ép. ${page.first.n}` : "Regarder sur voiranime");
    // (watchFrom moves the button into its box: the box takes its place, first in the row)
    if (!mineNow && page?.last?.n > page?.first?.n) actions.prepend(watchFrom(m, slug, page, play));
    if (page?.first) actions.append(downloadControl(page.eps, page.first.n));
    if (page?.summary) sum.textContent = page.summary;
  })();
  if (english) {
    // Tagged as English until voiranime gives a French one
    const tag = el("span", "pill ms-lang");
    tag.textContent = "EN";
    sumH.append(tag);
    const obs = new MutationObserver(() => sum.textContent !== english && (tag.remove(), obs.disconnect()));
    obs.observe(sum, { childList: true, characterData: true, subtree: true });
  }
  return root;
}

// "▶ Regarder [Ép. 1 ▾]": the first episode, or any other one for a long series started late
// (One Piece at episode 1102). Then the series is added to the ones in progress with the
// episodes before it seen, and that episode opens.
function watchFrom(m, slug, page, play) {
  const box = el("div", "play-from");
  const nums = Object.keys(page.eps).map(Number).filter(Number.isInteger).sort((a, b) => a - b);
  const note = el("div", "ms-start-msg");
  let chosen = nums[0];
  play.replaceChildren(lucide("play", 14), "Regarder");
  const pick = episodeSelect(nums, chosen, (n) => {
    chosen = n;
    play.href = page.eps[n];
    note.textContent = n > nums[0] ? `Les ép. ${nums[0]} à ${n - 1} seront marqués comme vus` : "";
  });
  play.addEventListener("click", async (e) => {
    if (!(chosen > nums[0])) return; // the first episode: a plain link, as before
    e.preventDefault();
    const url = page.eps[chosen];
    await VA.save({
      slug,
      title: AL.title(m),
      url: `${VOIR.ORIGIN}/anime/${slug}/`,
      cover: "",
      coverUrl: "",
      lang: "VOSTFR",
      finished: false,
      favorite: false,
      tags: [],
      lastVisited: { num: String(chosen), url, nextUrl: page.eps[chosen + 1] || null },
      watched: {},
      upTo: chosen - 1,
    });
    chrome.tabs.create({ url });
  });
  box.append(play, pick, note);
  return box;
}

// ---- Download shortcut ----
// "Télécharger": the episode opens in a background tab (muted) on the Moon player, and
// player.js (page "#va-dl") clicks the player's own download arrow there. Nothing is shown.
function downloadUrl(url) {
  const u = new URL(url);
  u.searchParams.set("host", "LECTEUR MOON");
  u.hash = "va-dl";
  return u.href;
}

// Moon's download page of an episode: the player's address (/e/<id>, in the episode page) with
// /dwn/<id> instead. It asks the viewer for a reCAPTCHA, then counts down and downloads.
async function moonDownloadPage(url) {
  const html = await VOIR.get(url);
  const m = html.match(/var\s+thisChapterSources\s*=\s*(\{.*?\});/s);
  const code = m && JSON.parse(m[1])["LECTEUR MOON"];
  const src = code && new DOMParser().parseFromString(code, "text/html").querySelector("iframe")?.getAttribute("src");
  if (!src || !/\/e\/[\w-]+/.test(src)) return null;
  return src.replace(/\/e\/([\w-]+)/, "/dwn/$1");
}

async function downloadHidden(url, btn) {
  // The message replaces the label without changing the button's size: the row of buttons
  // (Continuer, Télécharger | Ép. N) used to jump around
  const old = btn && btn.innerHTML;
  const say = (text, ms) => {
    if (!btn) return;
    if (!btn.dataset.w) {
      btn.dataset.w = "1";
      btn.style.width = btn.offsetWidth + "px";
      btn.style.flexShrink = "0";
      btn.style.whiteSpace = "nowrap";
      btn.style.overflow = "hidden";
    }
    btn.textContent = text;
    if (ms)
      setTimeout(() => {
        btn.innerHTML = old;
        btn.style.width = btn.style.flexShrink = btn.style.whiteSpace = btn.style.overflow = "";
        delete btn.dataset.w;
      }, ms);
  };
  say("Préparation…");
  let page = null;
  try {
    page = await moonDownloadPage(url);
  } catch {}
  if (!page) return say("Pas de Moon", 3000);
  try {
    await chrome.tabs.create({ url: page, active: true });
  } catch {
    window.open(page, "_blank");
  }
  say("Ouvert", 1200);
}

// A single episode: an arrow link
function downloadLink(url, cls = "") {
  const a = document.createElement("a");
  a.className = cls;
  a.href = url ? downloadUrl(url) : "#"; // no link yet: found later (fiche of an anime)
  a.title = "Télécharger cet épisode (Moon, en arrière-plan)";
  a.append(lucide("download", 14));
  a.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    downloadHidden(a.dataset.url || url);
  });
  return a;
}

// "Télécharger" + its episode list: eps = { n: url } (or a promise of it), first = episode chosen at first
function downloadControl(eps, first) {
  const box = el("div", "dl-split");
  const btn = el("button", "btn dl-btn");
  btn.type = "button";
  btn.append(lucide("download", 14), "Télécharger");
  // Shown at once with the episode it will take, the list comes when the series' page is read
  const picker = el("span", "dl-pick");
  const wait = el("button", "ep-select-btn");
  wait.type = "button";
  wait.disabled = true;
  wait.append(el("span"), lucide("chevron-down", 14));
  wait.firstChild.textContent = `Ép. ${first}`;
  picker.append(wait);
  box.append(btn, picker);
  let table = null;
  let chosen = first;
  const ready = Promise.resolve(eps).then((e) => (table = e || {}));
  btn.addEventListener("click", async () => {
    const url = (table || (await ready.catch(() => ({}))))[chosen];
    if (url) downloadHidden(url, btn);
  });
  ready
    .then((e) => {
      const nums = Object.keys(e).map(Number).filter(Number.isInteger).sort((a, b) => a - b);
      if (!nums.length) return box.remove();
      if (!(chosen in e)) chosen = nums[nums.length - 1];
      picker.replaceChildren(episodeSelect(nums, chosen, (n) => (chosen = n)));
    })
    .catch(() => box.remove());
  return box;
}

// voiranime slug of a catalogue series: from "À voir" when looked up already, else searched
// (kept 3 days in chrome.storage.local "vs:<id>")
async function sheetSlug(m) {
  const w = (await chrome.storage.sync.get(WATCH.key(m.id)))[WATCH.key(m.id)];
  if (w && WATCH.looked(w)) return w.s;
  const key = "vs:" + m.id;
  const c = (await chrome.storage.local.get(key))[key];
  if (c && Date.now() - c.at < 3 * 86400e3 && (c.s || c.v >= VOIR.SEARCH)) return c.s;
  let s = "";
  try {
    s = (await VOIR.findSlug({ t: AL.title(m), r: m.title.romaji })) || "";
  } catch {
    return "";
  }
  await chrome.storage.local.set({ [key]: { s, at: Date.now(), v: VOIR.SEARCH } });
  return s;
}
