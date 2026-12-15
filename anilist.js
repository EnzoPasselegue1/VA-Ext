// AniList GraphQL client (https://anilist.co, free, no key): airing schedule of the next
// episodes, new series/seasons, title search. Used by the popup (Calendrier tab) and
// background.js (release notifications). Rate limit: ~30-90 requests per minute.

const AL = {
  URL: "https://graphql.anilist.co",

  async gql(query, variables = {}) {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(AL.URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ query, variables }),
      });
      if (res.status === 429 && attempt < 2) {
        await new Promise((r) => setTimeout(r, (Number(res.headers.get("Retry-After")) || 5) * 1000));
        continue;
      }
      if (!res.ok) throw new Error("AniList " + res.status);
      const json = await res.json();
      if (json.errors) throw new Error("AniList " + json.errors.map((e) => e.message).join(", "));
      return json.data;
    }
  },

  MEDIA: `id isAdult format status episodes popularity countryOfOrigin siteUrl
    title { romaji english }
    externalLinks { site type }
    coverImage { large color }
    nextAiringEpisode { airingAt episode }
    relations { edges { relationType } }`,

  // Episodes of these series airing between two dates (seconds).
  async schedule(ids, from, to) {
    if (!ids.length) return [];
    const out = [];
    for (let page = 1; page <= 4; page++) {
      const d = await AL.gql(
        `query($ids:[Int],$from:Int,$to:Int,$page:Int){Page(page:$page,perPage:50){pageInfo{hasNextPage}
          airingSchedules(mediaId_in:$ids, airingAt_greater:$from, airingAt_lesser:$to, sort:TIME){
            airingAt episode media{ id title{romaji english} coverImage{large color} episodes }}}}`,
        { ids, from, to, page }
      );
      out.push(...d.Page.airingSchedules);
      if (!d.Page.pageInfo.hasNextPage) break;
    }
    return out;
  },

  // First episodes (new series and new seasons) between two dates, most popular first.
  async premieres(from, to) {
    const out = [];
    for (let page = 1; page <= 4; page++) {
      const d = await AL.gql(
        `query($from:Int,$to:Int,$page:Int){Page(page:$page,perPage:50){pageInfo{hasNextPage}
          airingSchedules(episode:1, airingAt_greater:$from, airingAt_lesser:$to, sort:TIME){
            airingAt media{ ${AL.MEDIA} }}}}`,
        { from, to, page }
      );
      out.push(...d.Page.airingSchedules);
      if (!d.Page.pageInfo.hasNextPage) break;
    }
    return out
      .filter((s) => {
        const m = s.media;
        return !m.isAdult && m.countryOfOrigin === "JP" && ["TV", "TV_SHORT", "ONA"].includes(m.format);
      })
      .map((s) => ({ airingAt: s.airingAt, media: s.media, sequel: AL.isSequel(s.media) }))
      .sort((a, b) => b.media.popularity - a.media.popularity);
  },

  isSequel(m) {
    return (m.relations?.edges || []).some((e) => e.relationType === "PREQUEL");
  },

  // Current state of some series (next episode, cover…)
  async media(ids) {
    if (!ids.length) return [];
    const d = await AL.gql(`query($ids:[Int]){Page(perPage:50){media(id_in:$ids){ ${AL.MEDIA} }}}`, { ids });
    return d.Page.media;
  },

  // Series still airing or announced, for the "add a series" search.
  async search(text) {
    const d = await AL.gql(
      `query($s:String){Page(perPage:8){media(search:$s,type:ANIME,isAdult:false,status_in:[RELEASING,NOT_YET_RELEASED],sort:POPULARITY_DESC){ ${AL.MEDIA} }}}`,
      { s: text }
    );
    return d.Page.media;
  },

  // ---- Catalogue (Explorer screen, search) ----

  LIGHT: `id format status episodes seasonYear averageScore genres countryOfOrigin
    title { romaji english } coverImage { large color }`,

  // One page of the catalogue. sort: TRENDING_DESC, POPULARITY_DESC, SCORE_DESC…
  // Japanese anime only, except for a search (voiranime also has Chinese ones).
  async browse({ sort = "TRENDING_DESC", season, year, genre, search, page = 1, perPage = 24 } = {}) {
    if (search) return AL.lookup(search, page);
    return AL.catalog({ sort, season, year, genre, page, perPage, country: "JP" });
  },

  async catalog({ sort, season, year, genre, search, page = 1, perPage = 24, country }) {
    const d = await AL.gql(
      `query($page:Int,$perPage:Int,$sort:[MediaSort],$season:MediaSeason,$year:Int,$genre:String,$search:String,$country:CountryCode){
        Page(page:$page,perPage:$perPage){pageInfo{hasNextPage}
          media(type:ANIME,isAdult:false,sort:$sort,season:$season,seasonYear:$year,genre:$genre,search:$search,countryOfOrigin:$country,format_not_in:[MUSIC,MANGA,NOVEL,ONE_SHOT]){ ${AL.LIGHT} synonyms }}}`,
      { page, perPage, sort: [sort], season, year, genre, search, country }
    );
    return { items: d.Page.media, more: d.Page.pageInfo.hasNextPage };
  },

  // A title search, most popular first (AniList's own "relevance" puts obscure titles before
  // Code Geass for "code"), the titles starting with the words typed on top.
  // AniList only matches whole words, so "code g" or "kime" find nothing. Then the unfinished
  // last word is dropped ("code g" → "code"), or else voiranime, which matches inside words,
  // gives the full title ("kime" → "Kimetsu no Yaiba 3" → "Kimetsu no Yaiba"); of these, only
  // the titles starting with the words typed are kept.
  async lookup(text, page = 1) {
    const r = await AL.catalog({ search: text, sort: "POPULARITY_DESC", page });
    if (r.items.length || page > 1) {
      const top = r.items.filter((m) => AL.starts(m, text));
      return { items: [...top, ...r.items.filter((m) => !top.includes(m))], more: r.more };
    }
    const startingWith = async (base) =>
      (await AL.catalog({ search: base, sort: "POPULARITY_DESC", perPage: 50 })).items.filter((m) => AL.starts(m, text));
    const words = text.trim().split(/\s+/);
    let items = words.length > 1 ? await startingWith(words.slice(0, -1).join(" ")) : [];
    if (!items.length) {
      for (const base of await VOIR.baseTitles(text).catch(() => [])) {
        if ((items = await startingWith(base)).length) break;
      }
    }
    return { items, more: false };
  },

  // Whether one of the series' titles starts with these words: each word typed begins a word of
  // the title, in the same order ("code g" → "Code Geass", "attack ti" → "Attack on Titan").
  starts(m, text) {
    const typed = AL.words(text).split(" ").filter(Boolean);
    if (!typed.length) return true;
    return [m.title.romaji, m.title.english, ...(m.synonyms || [])].some((t) => {
      if (!t) return false;
      const words = AL.words(t).split(" ");
      let j = 0;
      for (const w of words) if (j < typed.length && w.startsWith(typed[j])) j++;
      return j === typed.length;
    });
  },

  // Recommendations (quiz.js): series matching the questionnaire's filters, with what is needed
  // to rank them (tags, popularity) and to leave sequels out. Filters left out must be
  // undefined, not null (AniList refuses some null combinations).
  async discover(f, pages = 2) {
    const out = [];
    for (let page = 1; page <= pages; page++) {
      const d = await AL.gql(
        `query($page:Int,$sort:[MediaSort],$g:[String],$x:[String],$t:[String],$fmt:[MediaFormat],$epG:Int,$epL:Int,$from:FuzzyDateInt,$to:FuzzyDateInt,$popG:Int,$popL:Int,$score:Int){
          Page(page:$page,perPage:50){pageInfo{hasNextPage}
            media(type:ANIME,isAdult:false,countryOfOrigin:"JP",status_not:NOT_YET_RELEASED,sort:$sort,genre_in:$g,genre_not_in:$x,tag_in:$t,format_in:$fmt,episodes_greater:$epG,episodes_lesser:$epL,startDate_greater:$from,startDate_lesser:$to,popularity_greater:$popG,popularity_lesser:$popL,averageScore_greater:$score){
              ${AL.LIGHT} popularity tags { name rank } relations { edges { relationType } } }}}`,
        { page, ...f }
      );
      out.push(...d.Page.media);
      if (!d.Page.pageInfo.hasNextPage) break;
    }
    return out;
  },

  // Everything shown on a series sheet
  async details(id) {
    const d = await AL.gql(
      `query($id:Int){Media(id:$id){ ${AL.LIGHT} description(asHtml:false) synonyms siteUrl bannerImage
        nextAiringEpisode { airingAt episode } externalLinks { site type }
        studios(isMain:true){ nodes { name } } relations { edges { relationType } } }}`,
      { id }
    );
    return d.Media;
  },

  // Current anime season and year, as AniList names them
  season(date = new Date()) {
    return { season: ["WINTER", "SPRING", "SUMMER", "FALL"][Math.floor(date.getMonth() / 3)], year: date.getFullYear() };
  },

  GENRES: {
    Action: "Action", Adventure: "Aventure", Comedy: "Comédie", Drama: "Drame", Fantasy: "Fantasy",
    Romance: "Romance", "Slice of Life": "Tranche de vie", Mystery: "Mystère", Psychological: "Psychologique",
    "Sci-Fi": "SF", Supernatural: "Surnaturel", Sports: "Sport", Horror: "Horreur", Thriller: "Thriller",
    Mecha: "Mecha", Music: "Musique",
  },

  FORMATS: { TV: "Série", TV_SHORT: "Série courte", MOVIE: "Film", OVA: "OAV", ONA: "ONA", SPECIAL: "Spécial" },

  STATUS: { RELEASING: "En diffusion", FINISHED: "Terminé", NOT_YET_RELEASED: "À venir", HIATUS: "En pause", CANCELLED: "Annulé" },

  // The AniList series matching a voiranime title (same title, any variant), or the best guess.
  async find(title) {
    const search = title.replace(/\s*\(?\b(VF|VOSTFR)\b\)?\s*$/i, "").trim();
    const d = await AL.gql(
      `query($s:String){Page(perPage:6){media(search:$s,type:ANIME){ ${AL.MEDIA} synonyms }}}`,
      { s: search }
    );
    const wanted = AL.words(search);
    const media = d.Page.media;
    const same = (m) => [m.title.romaji, m.title.english, ...(m.synonyms || [])].some((t) => t && AL.words(t) === wanted);
    return media.find(same) || media[0] || null;
  },

  // Comparable form of a title ("Season 2" == "2", "2nd Season" == "2", accents, quotes…)
  words(t) {
    return t
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[’'`]/g, "")
      .replace(/×/g, "x")
      .replace(/(\d+)(st|nd|rd|th)\b/g, "$1")
      .split(/[^a-z0-9]+/)
      .filter((w) => w && !["season", "saison", "the"].includes(w))
      .map((w) => ({ ii: "2", iii: "3", iv: "4", vi: "6" })[w] || w) // "Season II" == "Season 2"
      .join(" ");
  },

  title(m) {
    return m.title.english || m.title.romaji;
  },

  // Legal streaming platforms in France known by AniList
  platforms(m) {
    const fr = ["Crunchyroll", "Animation Digital Network", "ADN", "Netflix", "Amazon Prime Video", "Disney Plus", "Wakanim"];
    const names = (m.externalLinks || []).filter((l) => l.type === "STREAMING" && fr.includes(l.site)).map((l) => l.site);
    return [...new Set(names.map((n) => (n === "Animation Digital Network" ? "ADN" : n)))];
  },
};

// Release subscriptions, in chrome.storage.sync "subs" (synced between computers):
//   { "<anilist id>": { t: title, r: romaji title, s: voiranime slug or "" } }
// background.js fills in the slug when it finds the series on voiranime.
const SUBS = {
  async all() {
    return (await chrome.storage.sync.get("subs")).subs || {};
  },

  async add(media, slug = "") {
    const subs = await SUBS.all();
    subs[media.id] = { t: AL.title(media), r: media.title.romaji || "", s: slug };
    await chrome.storage.sync.set({ subs });
  },

  async remove(id) {
    const subs = await SUBS.all();
    delete subs[id];
    await chrome.storage.sync.set({ subs });
  },

  // Where to watch it: the voiranime page when known, otherwise a search on the site.
  url(sub) {
    return sub.s ? `https://voiranime.cx/anime/${sub.s}/` : VOIR.searchUrl(sub.t);
  },
};

// "À voir" list, in chrome.storage.sync (synced between devices), one key per series
// (an 8 KB limit applies to each key): "w:<anilist id>" →
//   { t: title, r: romaji title, c: cover URL, n: episodes, y: year, a: added (ms),
//     s: voiranime slug ("" = not found there, missing = not looked up yet) }
// A series leaves the list by itself once an episode of it is opened (it is then "En cours").
const WATCH = {
  key: (id) => "w:" + id,

  async all() {
    const all = await chrome.storage.sync.get(null);
    return Object.entries(all)
      .filter(([k]) => k.startsWith("w:"))
      .map(([k, v]) => ({ id: Number(k.slice(2)), ...v }))
      .sort((a, b) => b.a - a.a);
  },

  async ids() {
    return new Set((await WATCH.all()).map((w) => w.id));
  },

  async add(m) {
    const item = { t: AL.title(m), r: m.title.romaji || "", c: m.coverImage?.large || "", n: m.episodes || 0, y: m.seasonYear || 0, a: Date.now() };
    await chrome.storage.sync.set({ [WATCH.key(m.id)]: item });
    WATCH.locate({ id: m.id, ...item }).catch(() => {});
  },

  remove: (id) => chrome.storage.sync.remove(WATCH.key(id)),

  // Whether the series was looked up on voiranime already. Not found with an older way of
  // searching (v below VOIR.SEARCH): looked up again.
  looked: (w) => "s" in w && (!!w.s || w.v >= VOIR.SEARCH),

  // Look the series up on voiranime (once), and remember its slug
  async locate(w) {
    if (WATCH.looked(w)) return w.s;
    const s = (await VOIR.findSlug(w)) || "";
    const cur = (await chrome.storage.sync.get(WATCH.key(w.id)))[WATCH.key(w.id)];
    if (cur) await chrome.storage.sync.set({ [WATCH.key(w.id)]: { ...cur, s, v: VOIR.SEARCH } });
    return s;
  },

  url: (w) => SUBS.url({ t: w.t, s: w.s }),
};

// When episodes are actually watchable in France, i.e. out in VOSTFR on voiranime.
// background.js checks the series' voiranime page after each Japanese airing, and keeps in
// chrome.storage.local "vostfr":
//   { "<anilist id>": { max: last episode number on voiranime, url: its page,
//                       eps: { "<japanese episode>": seconds when found (0 = already there) },
//                       delays: [seconds between the Japanese airing and voiranime, last 8] } }
const VOIR = {
  ORIGIN: "https://voiranime.cx",

  async state() {
    return (await chrome.storage.local.get("vostfr")).vostfr || {};
  },

  // Usual delay of this series (median), else of all series, else null.
  estimate(state, id) {
    const median = (a) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : null);
    const own = state[id]?.delays || [];
    if (own.length) return median(own);
    return median(Object.values(state).flatMap((s) => s.delays || []));
  },

  // Version of the way series are searched: a series not found with an older one is searched
  // again (2: sorted by popularity, two pages).
  SEARCH: 2,

  // A search on voiranime, sorted by popularity ("Populaire" on the site): with its default
  // order ("Pertinence"), "One Piece" lists ten spin-offs and films but not the series itself.
  searchUrl(q, page = 1) {
    return `${VOIR.ORIGIN}/${page > 1 ? `page/${page}/` : ""}?s=${encodeURIComponent(q)}&post_type=wp-manga&m_orderby=trending`;
  },

  // One page of results: { items: [{ slug, name }], more }
  async search(q, page = 1) {
    const html = await VOIR.get(VOIR.searchUrl(q, page));
    const items = [];
    for (const m of html.matchAll(/<h3 class="h4">\s*<a href="https:\/\/voiranime\.cx\/anime\/([^"/]+)\/">([^<]+)<\/a>/g))
      items.push({ slug: m[1], name: m[2].replace(/&#8217;/g, "’").replace(/&#038;|&amp;/g, "&").trim() });
    return { items, more: html.includes(`/page/${page + 1}/?s=`) };
  },

  // The voiranime slug of a subscription (VOSTFR version), searching by its titles.
  // voiranime's search is literal ("… Season 3" finds nothing when the site says "… 3") and may
  // answer a romaji query with the English name: any known title is accepted as a match, and
  // the simplified forms are searched too. The first page of each, then the second.
  async findSlug(sub) {
    const titles = [sub.t, sub.r].filter(Boolean);
    const wanted = new Set(titles.map(AL.words));
    let queries = [...new Set([...titles, ...wanted])];
    for (let page = 1; page <= 2 && queries.length; page++) {
      const next = [];
      for (const q of queries) {
        const r = await VOIR.search(q, page);
        const hit = r.items.find((it) => !/\(VF\)\s*$/.test(it.name) && wanted.has(AL.words(it.name)));
        if (hit) return hit.slug;
        if (r.more) next.push(q);
      }
      queries = next;
    }
    return null;
  },

  // Full titles of the most popular series whose title contains these letters, without the
  // season or subtitle ("kime" → "Kimetsu no Yaiba"), for searching AniList with whole words.
  async baseTitles(text) {
    const { items } = await VOIR.search(text);
    const bases = items.map((it) =>
      it.name
        .replace(/\s*\(VF\)\s*$/, "")
        .split(/\s*:\s/)[0]
        .split(":")[0]
        .replace(/\s+\d+$/, "")
        .trim()
    );
    return [...new Set(bases.filter(Boolean))].slice(0, 2);
  },

  // A series page: French summary (when it says more than "Saison 2 de …"), first and last
  // episodes, and every episode's link: eps { "<number>": url }
  async page(slug) {
    const now = Date.now();
    const mem = VOIR._pages.get(slug);
    if (mem && now - mem.at < 60e3) return mem.p; // the fiche asks three times in a row
    const key = "vp:" + slug;
    const load = async () => {
      const page = VOIR.parsePage(slug, await VOIR.get(`${VOIR.ORIGIN}/anime/${slug}/`));
      // episodes kept as the end of their links ("one-piece-075-vostfr"): One Piece has 1100+
      const tails = {};
      for (const [n, url] of Object.entries(page.eps)) tails[n] = url.slice(`${VOIR.ORIGIN}/anime/${slug}/`.length, -1);
      chrome.storage.local.set({ [key]: { at: Date.now(), summary: page.summary, eps: tails } }).catch(() => {});
      return page;
    };
    // Seen before: shown at once from what was kept, and refreshed in the background
    let kept = null;
    try {
      kept = (await chrome.storage.local.get(key))[key];
    } catch {}
    let p;
    if (kept && kept.eps) {
      const base = `${VOIR.ORIGIN}/anime/${slug}/`;
      const eps = {};
      let first = null, last = null;
      for (const [n, tail] of Object.entries(kept.eps)) {
        eps[n] = base + tail + "/";
        if (!first || +n < first.n) first = { n: +n, url: eps[n] };
        if (!last || +n > last.n) last = { n: +n, url: eps[n] };
      }
      p = Promise.resolve({ summary: kept.summary || "", first, last, eps });
      if (now - kept.at > 10 * 60e3) load().catch(() => {});
    } else p = load();
    VOIR._pages.set(slug, { at: now, p });
    p.catch(() => VOIR._pages.delete(slug));
    return p;
  },
  _pages: new Map(),

  parsePage(slug, html) {
    const m = html.match(/summary__content[^>]*>([\s\S]*?)<\/div>/);
    const text = m ? VOIR.text(m[1]) : "";
    let first = null, last = null;
    const eps = {};
    const re = new RegExp(`href="(https://voiranime\\.cx/anime/${slug}/([^"/]+)/)"`, "g");
    for (const [, url, ep] of html.matchAll(re)) {
      const n = VOIR.episodeNumber(slug, ep);
      if (isNaN(n)) continue;
      eps[n] = url;
      if (!first || n < first.n) first = { n, url };
      if (!last || n > last.n) last = { n, url };
    }
    return { summary: text.length > 80 ? text : "", first, last, eps };
  },

  // Link of one episode of a series (null when the site doesn't list it)
  async episodeUrl(slug, n) {
    return (await VOIR.page(slug)).eps[n] || null;
  },

  text(html) {
    const d = new DOMParser().parseFromString(html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n"), "text/html");
    return (d.body.textContent || "").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
  },

  // Highest episode listed on the series' page: { max, url }
  async latest(slug) {
    const html = await VOIR.get(`${VOIR.ORIGIN}/anime/${slug}/`);
    let best = { max: 0, url: null };
    const re = new RegExp(`href="(https://voiranime\\.cx/anime/${slug}/([^"/]+)/)"`, "g");
    for (const [, url, ep] of html.matchAll(re)) {
      const n = VOIR.episodeNumber(slug, ep);
      if (n > best.max) best = { max: n, url };
    }
    return best;
  },

  // "<slug>-10-vostfr" → 10, "<slug>-12-5-vostfr" → 12.5. The number is read after the series
  // slug, which may itself end with a number ("…-suberu-2-10-vostfr" is episode 10).
  episodeNumber(slug, ep) {
    const rest = ep.startsWith(slug + "-") ? ep.slice(slug.length + 1) : null;
    const m = rest
      ? rest.match(/^(\d+)(?:-(\d))?-(?:vostfr|vf)$/i)
      : ep.match(/-(\d+)(?:-(\d))?-(?:vostfr|vf)$/i);
    return m ? parseFloat(m[1] + (m[2] ? "." + m[2] : "")) : NaN;
  },

  async get(url) {
    const res = await fetch(url, { credentials: "omit" });
    if (!res.ok) throw new Error("voiranime " + res.status);
    return res.text();
  },
};
