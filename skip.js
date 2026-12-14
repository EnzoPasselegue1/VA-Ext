// Opening/ending skip, voiranime page side.
//
// The video lives in a player iframe from another site (VOE, Streamtape...), where player.js runs.
// player.js asks this page for the episode's skip times; this page looks them up:
// - AniList: anime title -> MyAnimeList id (cached per anime)
// - AniSkip (community database): MAL id + episode number -> opening/ending intervals
// - plus the intervals marked by the viewer, which win over AniSkip (they may be corrections).
// When the viewer marks an interval, player.js sends it back: it is saved here, and shared on
// AniSkip only if the AniList match is sure (same title), so a wrong guess never pollutes it.
//
// Per episode, chrome.storage.local "skip:<slug>:<num>" = {
//   mine:  [{ type, start, end }]            intervals marked by the viewer
//   known: [{ type, source, start, end }]    what the last visit found (shown in the popup)
//   redo:  ["op", "ed"]                      asked from the popup: mark it again next time
// }
// A redone AniSkip interval gets a downvote once the new one is shared.

const VASkip = {
  segments: [], // intervals sent to the player: { type, start, end, source: "aniskip"|"mine", skipId? }
  replaceable: [], // intervals a redo may replace (incl. those hidden because of a redo)
  frames: new Set(), // player frames that said hello

  // Called again with the next episode when autoplay swaps the player in place (content.js).
  // extra(): more fields for the player's "info" (autoplay settings).
  serve({ slug, title, num }, extra = () => ({})) {
    VASkip.ctx = { slug, title, num };
    VASkip.segments = [];
    VASkip.replaceable = [];
    VASkip.info = VASkip.lookup(slug, title, num);
    VASkip.extra = extra;
    if (VASkip.listening) return;
    VASkip.listening = true;
    window.addEventListener("message", async (e) => {
      if (!e.data || !e.source) return;
      const { slug, title, num } = VASkip.ctx;
      const info = VASkip.info;
      if (e.data.vaSkip === "hello") {
        VASkip.frames.add(e.source);
        const { share, redo } = await info;
        e.source.postMessage({ vaSkip: "info", segments: VASkip.segments, share, redo, ...(await VASkip.extra()) }, "*");
      } else if (e.data.vaSkip === "submit") {
        const seg = VASkip.clean(e.data);
        if (!seg) return;
        await info;
        // The interval replaced, only if it really is this episode's AniSkip one.
        const old = VASkip.replaceable.find((s) => s.type === seg.type && s.skipId && s.skipId === e.data.replaces);
        const mine = { type: seg.type, start: seg.start, end: seg.end };
        // Achievements count each episode's OP/ED once, and corrections of AniSkip only, so
        // redoing the same one over and over doesn't farm them (nor spam AniSkip for nothing).
        const fix = VASkip.replaceable.some((s) => s.type === seg.type && s.source === "aniskip");
        VASkip.segments = [...VASkip.segments.filter((s) => s.type !== seg.type), { ...mine, source: "mine" }];
        VASkip.replaceable = [...VASkip.replaceable.filter((s) => s.type !== seg.type), { ...mine, source: "mine" }];
        let first = false; // first time we mark this type for this episode
        let double = false; // this mark completes OP + ED of the episode
        await VASkip.updateEp(slug, num, (ep) => {
          const other = seg.type === "op" ? "ed" : "op";
          first = !ep.mine.some((s) => s.type === seg.type);
          double = first && ep.mine.some((s) => s.type === other);
          ep.mine = [...ep.mine.filter((s) => s.type !== seg.type), mine];
          ep.redo = ep.redo.filter((t) => t !== seg.type);
          ep.known = VASkip.summary(VASkip.segments);
        });
        const anime = await VASkip.anime(slug, title).catch(() => null);
        const shared = anime && anime.match ? await VASkip.share(anime.id, num, seg) : false;
        if (shared && old) await VASkip.downvote(old.skipId);
        const unlocked = await ACH.count({
          m: first ? 1 : 0,
          s: first && shared ? 1 : 0,
          f: fix && shared ? 1 : 0,
          d: double ? 1 : 0,
        });
        e.source.postMessage(
          { vaSkip: "saved", type: seg.type, shared, unlocked: unlocked.map((a) => ({ name: a.name, icon: a.icon, tier: a.tier })) },
          "*"
        );
      }
    });
  },

  async lookup(slug, title, num) {
    const ep = await VASkip.loadEp(slug, num);
    const local = ep.mine.map((l) => ({ ...l, source: "mine" }));
    let anime = null;
    let remote = [];
    try {
      anime = await VASkip.anime(slug, title);
      if (anime.id && VASkip.episode(num)) {
        const res = await fetch(
          `https://api.aniskip.com/v2/skip-times/${anime.id}/${VASkip.episode(num)}?types=op&types=ed&episodeLength=0`
        );
        if (res.ok) {
          remote = ((await res.json()).results || []).map((r) => ({
            type: r.skipType,
            start: r.interval.startTime,
            end: r.interval.endTime,
            source: "aniskip",
            skipId: r.skipId,
          }));
        }
      }
    } catch (e) {
      console.warn("VA Tracker: skip times lookup failed", e);
    }
    // Our own marks win; AniSkip fills the rest.
    const all = [...local, ...remote.filter((r) => !local.some((l) => l.type === r.type))];
    VASkip.replaceable = all;
    // Types to redo are hidden: the player offers to mark them again, with the old one to put back.
    VASkip.segments = all.filter((s) => !ep.redo.includes(s.type));
    const redo = ep.redo.map((type) => ({ type, old: all.find((s) => s.type === type) || null }));
    // Remember what was found, for the popup's episode list.
    if (all.length || ep.known.length) await VASkip.updateEp(slug, num, (e) => (e.known = VASkip.summary(all)));
    return { share: !!(anime && anime.match && VASkip.episode(num)), redo };
  },

  summary(list) {
    return list.map(({ type, source, start, end }) => ({ type, source, start, end }));
  },

  async loadEp(slug, num) {
    const key = `skip:${slug}:${num}`;
    let ep = (await chrome.storage.local.get(key))[key];
    if (Array.isArray(ep)) ep = { mine: ep }; // first format: just the viewer's marks
    return { mine: [], known: [], redo: [], ...ep };
  },

  async updateEp(slug, num, change) {
    const ep = await VASkip.loadEp(slug, num);
    change(ep);
    await chrome.storage.local.set({ [`skip:${slug}:${num}`]: ep });
  },

  // AniSkip only knows whole episodes
  episode(num) {
    const ep = Number(num);
    return Number.isInteger(ep) && ep >= 1 ? ep : null;
  },

  // Never trust a message blindly: it comes from another site's frame.
  clean(d) {
    const ok = (n) => typeof n === "number" && isFinite(n) && n >= 0;
    if (!["op", "ed"].includes(d.type) || !ok(d.start) || !ok(d.end) || !ok(d.episodeLength)) return null;
    if (d.end <= d.start || d.end - d.start > 180 || d.end > d.episodeLength + 1) return null;
    return { type: d.type, start: d.start, end: d.end, episodeLength: d.episodeLength };
  },

  async share(malId, num, seg) {
    const ep = VASkip.episode(num);
    if (!ep) return false;
    try {
      const res = await fetch(`https://api.aniskip.com/v2/skip-times/${malId}/${ep}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          skipType: seg.type,
          providerName: "voiranime",
          startTime: Math.round(seg.start * 1000) / 1000,
          endTime: Math.round(seg.end * 1000) / 1000,
          episodeLength: Math.round(seg.episodeLength * 1000) / 1000,
          submitterId: await VASkip.submitterId(),
        }),
      });
      if (!res.ok) console.warn("VA Tracker: AniSkip refused the skip time", res.status, await res.text());
      return res.ok;
    } catch (e) {
      console.warn("VA Tracker: AniSkip submit failed", e);
      return false;
    }
  },

  async downvote(skipId) {
    try {
      await fetch(`https://api.aniskip.com/v2/skip-times/vote/${skipId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ voteType: "downvote" }),
      });
    } catch (e) {
      console.warn("VA Tracker: AniSkip downvote failed", e);
    }
  },

  // Random id AniSkip requires to group a submitter's entries. Nothing personal in it.
  async submitterId() {
    const key = "aniskip:submitter";
    let id = (await chrome.storage.local.get(key))[key];
    if (!id) {
      id = crypto.randomUUID();
      await chrome.storage.local.set({ [key]: id });
    }
    return id;
  },

  // { id: MAL id or null, match: AniList title equals the site's }, cached as "mal:<slug>".
  // A miss is retried after a week.
  async anime(slug, title) {
    const key = "mal:" + slug;
    const cached = (await chrome.storage.local.get(key))[key];
    if (cached && "match" in cached && (cached.id || Date.now() - cached.at < 7 * 864e5)) return cached;

    const search = title.replace(/\s*\(?\b(VF|VOSTFR)\b\)?\s*$/i, "").trim();
    const res = await fetch("https://graphql.anilist.co", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        query:
          "query($s:String){Page(perPage:5){media(search:$s,type:ANIME){idMal title{romaji english native} synonyms}}}",
        variables: { s: search },
      }),
    });
    if (!res.ok) throw new Error("AniList " + res.status); // not cached: retry on the next page
    const media = (await res.json()).data.Page.media.filter((m) => m.idMal);
    const wanted = VASkip.words(search);
    const same = (m) => [m.title.romaji, m.title.english, m.title.native, ...(m.synonyms || [])]
      .some((t) => t && VASkip.words(t) === wanted);
    const hit = media.find(same) || media[0];
    const result = { id: hit ? hit.idMal : null, match: !!(hit && same(hit)), at: Date.now() };
    await chrome.storage.local.set({ [key]: result });
    return result;
  },

  // Comparable form of a title: "Sasaki and Peeps Season 2" == "Sasaki and Peeps 2",
  // "…I'll Use…" == "…I’ll Use…", "2nd Season" == "2".
  words(t) {
    return t
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "") // accents
      .toLowerCase()
      .replace(/[’'`]/g, "")
      .replace(/×/g, "x")
      .replace(/(\d+)(st|nd|rd|th)\b/g, "$1")
      .split(/[^a-z0-9]+/)
      .filter((w) => w && !["season", "saison", "the"].includes(w))
      .map((w) => ({ ii: "2", iii: "3", iv: "4", vi: "6" })[w] || w) // "Season II" == "Season 2"
      .join(" ");
  },
};
