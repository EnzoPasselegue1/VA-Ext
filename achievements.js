// Achievements ("Succès"), shared by the popup (Succès screen) and the episode page (skip.js,
// which counts contributions and announces new ones in the player).
//
// Contributions are counted in chrome.storage.sync "contrib" (synced between computers):
//   { m: intervals marked, s: shared on AniSkip, f: corrections, d: episodes with both OP and ED }
// Viewing achievements are computed from the tracked animes (VA.all()).
// tier (bronze → silver → gold → platinum → legend) and emblem set the coin's look (coins.js).

const ACH = {
  LIST: [
    // Participation: the point is to fill AniSkip for everyone.
    { id: "mark-1", tier: "bronze", emblem: "straw-hat", group: "contrib", icon: "flag", name: "Premier pas", desc: "Marquer ton premier générique", goal: 1, of: (c) => c.m },
    { id: "mark-10", tier: "silver", emblem: "ball", group: "contrib", icon: "skip-forward", name: "Chasseur de génériques", desc: "Marquer 10 génériques", goal: 10, of: (c) => c.m },
    { id: "mark-50", tier: "gold", emblem: "eye", group: "contrib", icon: "award", name: "Maître du skip", desc: "Marquer 50 génériques", goal: 50, of: (c) => c.m },
    { id: "mark-200", tier: "legend", emblem: "dragon-ball", group: "contrib", icon: "trophy", name: "Légende d'AniSkip", desc: "Marquer 200 génériques", goal: 200, of: (c) => c.m },
    { id: "share-1", tier: "bronze", emblem: "onigiri", group: "contrib", icon: "share-2", name: "Généreux", desc: "Partager tes premiers temps sur AniSkip", goal: 1, of: (c) => c.s },
    { id: "share-25", tier: "gold", emblem: "wings", group: "contrib", icon: "share-2", name: "Pilier de la communauté", desc: "Partager 25 génériques sur AniSkip", goal: 25, of: (c) => c.s },
    { id: "double-1", tier: "silver", emblem: "katanas", group: "contrib", icon: "sparkles", name: "Doublé", desc: "Marquer l'opening et l'ending d'un même épisode", goal: 1, of: (c) => c.d },
    { id: "fix-1", tier: "silver", emblem: "detective", group: "contrib", icon: "eye", name: "Œil de lynx", desc: "Corriger un générique mal placé", goal: 1, of: (c) => c.f },
    { id: "fix-10", tier: "platinum", emblem: "notebook", group: "contrib", icon: "eye", name: "Inspecteur", desc: "Corriger 10 génériques mal placés", goal: 10, of: (c) => c.f },
    // Viewing
    { id: "ep-100", tier: "silver", emblem: "headband", group: "watch", icon: "play", name: "Centurion", desc: "Voir 100 épisodes", goal: 100, of: (c, w) => w.episodes },
    { id: "ep-500", tier: "platinum", emblem: "wand", group: "watch", icon: "play", name: "Otaku confirmé", desc: "Voir 500 épisodes", goal: 500, of: (c, w) => w.episodes },
    { id: "done-1", tier: "bronze", emblem: "soot", group: "watch", icon: "circle-check-big", name: "Jusqu'au bout", desc: "Terminer un anime", goal: 1, of: (c, w) => w.finished },
    { id: "done-10", tier: "gold", emblem: "pink-hat", group: "watch", icon: "circle-check-big", name: "Collectionneur", desc: "Terminer 10 animes", goal: 10, of: (c, w) => w.finished },
    { id: "streak-7", tier: "silver", emblem: "hanafuda", group: "watch", icon: "flame", name: "Assidu", desc: "Regarder au moins un épisode 7 jours d'affilée", goal: 7, of: (c, w) => w.bestStreak },
    { id: "day-12", tier: "gold", emblem: "cloud", group: "watch", icon: "zap", name: "Marathon", desc: "Voir 12 épisodes dans la même journée", goal: 12, of: (c, w) => w.bestDay },
  ],

  async contrib() {
    const c = (await chrome.storage.sync.get("contrib")).contrib || {};
    return { m: 0, s: 0, f: 0, d: 0, ...c };
  },

  // Add to the contribution counters; returns the achievements this unlocked.
  async count(delta) {
    const before = await ACH.contrib();
    const after = { ...before };
    for (const [k, n] of Object.entries(delta)) after[k] += n;
    await chrome.storage.sync.set({ contrib: after });
    const empty = ACH.watchStats([]);
    return ACH.LIST.filter((a) => a.group === "contrib" && a.of(before, empty) < a.goal && a.of(after, empty) >= a.goal);
  },

  // Viewing figures from the tracked animes.
  watchStats(animes) {
    const views = animes.flatMap((a) => Object.values(a.watched || {}).map((w) => w.at).filter(Boolean));
    const perDay = new Map();
    for (const at of views) {
      const d = new Date(at);
      d.setHours(0, 0, 0, 0);
      perDay.set(d.getTime(), (perDay.get(d.getTime()) || 0) + 1);
    }
    // Longest run of consecutive days (dates, so DST changes don't break it)
    const days = new Set([...perDay.keys()].map((t) => new Date(t).toDateString()));
    let bestStreak = 0;
    for (const t of perDay.keys()) {
      const prev = new Date(t);
      prev.setDate(prev.getDate() - 1);
      if (days.has(prev.toDateString())) continue; // not the first day of a run
      let n = 0;
      for (const d = new Date(t); days.has(d.toDateString()); d.setDate(d.getDate() + 1)) n++;
      bestStreak = Math.max(bestStreak, n);
    }
    return {
      episodes: views.length,
      finished: animes.filter((a) => a.finished).length,
      bestStreak,
      bestDay: Math.max(0, ...perDay.values()),
    };
  },

  // Every achievement with its progress: { ...def, value, done }
  async progress(animes) {
    const c = await ACH.contrib();
    const w = ACH.watchStats(animes);
    return ACH.LIST.map((a) => {
      const value = a.of(c, w);
      return { ...a, value, done: value >= a.goal };
    });
  },
};
