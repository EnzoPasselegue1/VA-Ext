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
    return sub.s
      ? `https://voiranime.cx/anime/${sub.s}/`
      : `https://voiranime.cx/?s=${encodeURIComponent(sub.t)}&post_type=wp-manga`;
  },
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

  // The voiranime slug of a subscription (VOSTFR version), searching by its titles.
  // voiranime's search is literal ("… Season 3" finds nothing when the site says "… 3") and may
  // answer a romaji query with the English name: any known title is accepted as a match, and
  // the simplified forms are searched too.
  async findSlug(sub) {
    const titles = [sub.t, sub.r].filter(Boolean);
    const wanted = new Set(titles.map(AL.words));
    const queries = [...new Set([...titles, ...wanted])];
    for (const q of queries) {
      const html = await VOIR.get(`${VOIR.ORIGIN}/?s=${encodeURIComponent(q)}&post_type=wp-manga`);
      for (const m of html.matchAll(/<h3 class="h4">\s*<a href="https:\/\/voiranime\.cx\/anime\/([^"/]+)\/">([^<]+)<\/a>/g)) {
        const name = m[2].replace(/&#8217;/g, "’").replace(/&amp;/g, "&").trim();
        if (!/\(VF\)\s*$/.test(name) && wanted.has(AL.words(name))) return m[1];
      }
    }
    return null;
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
