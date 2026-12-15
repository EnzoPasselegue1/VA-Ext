// Shared storage helpers (used by content.js and popup.js).
//
// An anime as seen by the rest of the code:
// {
//   slug, title, url, cover, coverUrl, lang, finished, favorite, updatedAt,
//   tags: ["<custom filter name>", ...],
//   lastVisited: { num, url, nextUrl },
//   watched: { "<num>": { url, nextUrl, at } },
//   upTo: N  episodes 1 to N seen before ("déjà vus"), without dates: started late in a long
//            series. Not in achievements and stats, which count dated views only.
// }
//
// It is split across two storages:
// - chrome.storage.sync, key "s:<slug>": the progress, in a compact form (see pack()).
//   Chrome syncs it between computers signed in to the same Google account.
//   Small quota (~100 KB total, 8 KB per anime), so no images and no per-episode links.
// - chrome.storage.local, key "anime:<slug>": the full record, including the cover
//   image and episode links. Only on this computer.
// The synced copy is the reference; local adds the extras it doesn't carry.
// If a sync write fails (quota), the local record is flagged "unsynced" and kept.

const ORIGIN = "https://voiranime.cx";
// Former domains: links saved under these are rewritten to ORIGIN when read or written.
const OLD_ORIGINS = ["https://voir-anime.to"];

const rebase = (u) => {
  if (!u) return u;
  for (const o of OLD_ORIGINS) if (u.startsWith(o)) return ORIGIN + u.slice(o.length);
  return u;
};

const VA = {
  key(slug) {
    return "anime:" + slug;
  },

  syncKey(slug) {
    return "s:" + slug;
  },

  async get(slug) {
    await VA.migrate();
    const [l, s] = await Promise.all([
      chrome.storage.local.get(VA.key(slug)),
      chrome.storage.sync.get(VA.syncKey(slug)),
    ]);
    return VA.pick(slug, s[VA.syncKey(slug)], l[VA.key(slug)]);
  },

  // Synced copy + local extras, unless the local one is newer and failed to sync.
  // null when only a local copy remains without "unsynced": deleted on another computer.
  pick(slug, synced, local) {
    if (local && local.unsynced && (!synced || local.updatedAt >= synced.u)) return VA.rebaseLocal(local);
    return synced ? VA.merge(slug, synced, local) : null;
  },

  // Local-only record (sync failed): same shape, with former-domain links rewritten.
  rebaseLocal(a) {
    const watched = {};
    for (const [n, w] of Object.entries(a.watched || {})) {
      watched[n] = { ...w, url: rebase(w.url), nextUrl: rebase(w.nextUrl) };
    }
    const lv = a.lastVisited && { ...a.lastVisited, url: rebase(a.lastVisited.url), nextUrl: rebase(a.lastVisited.nextUrl) };
    return { ...a, url: rebase(a.url), coverUrl: rebase(a.coverUrl), lastVisited: lv, watched };
  },

  // touch=false keeps the "last activity" date (used for favorites/filters edits)
  async save(anime, touch = true) {
    if (touch) anime.updatedAt = Date.now();
    try {
      await chrome.storage.sync.set({ [VA.syncKey(anime.slug)]: VA.pack(anime) });
      delete anime.unsynced;
    } catch (e) {
      console.warn("VA Tracker: sync failed, kept on this computer only", e);
      anime.unsynced = true;
    }
    await chrome.storage.local.set({ [VA.key(anime.slug)]: anime });
  },

  async remove(slug) {
    await Promise.all([
      chrome.storage.local.remove(VA.key(slug)),
      chrome.storage.sync.remove(VA.syncKey(slug)),
    ]);
  },

  async all() {
    await VA.migrate();
    const [local, synced] = await Promise.all([chrome.storage.local.get(null), chrome.storage.sync.get(null)]);
    const out = [];
    const stale = [];
    for (const [k, s] of Object.entries(synced)) {
      if (!k.startsWith("s:")) continue;
      const slug = k.slice(2);
      out.push(VA.pick(slug, s, local[VA.key(slug)]));
    }
    for (const [k, a] of Object.entries(local)) {
      if (!k.startsWith("anime:") || synced[VA.syncKey(a.slug)]) continue;
      // Local only: either sync failed (keep it), or it was deleted on another computer.
      if (a.unsynced) out.push(VA.rebaseLocal(a));
      else stale.push(k);
    }
    if (stale.length) chrome.storage.local.remove(stale);
    return out;
  },

  // One-time: push records created before sync existed (or after a failed sync).
  async migrate() {
    const local = await chrome.storage.local.get(null);
    if (local["va:migrated"]) {
      // Retry the ones that failed to sync earlier
      for (const [k, a] of Object.entries(local)) if (k.startsWith("anime:") && a.unsynced) await VA.save(a, false);
      return;
    }
    const synced = await chrome.storage.sync.get(null);
    for (const [k, a] of Object.entries(local)) {
      if (!k.startsWith("anime:")) continue;
      const s = synced[VA.syncKey(a.slug)];
      if (!s || s.u < a.updatedAt) await VA.save(a, false);
    }
    await chrome.storage.local.set({ "va:migrated": true });
  },

  // Compact synced form. Episode links aren't synced; watched = "num:seconds36,num:seconds36"
  pack(a) {
    const p = { t: a.title, l: a.lang, u: a.updatedAt };
    if (a.finished) p.f = 1;
    if (a.favorite) p.v = 1;
    if (a.tags && a.tags.length) p.g = a.tags;
    if (a.lastVisited) p.lv = [a.lastVisited.num, path(a.lastVisited.url), path(a.lastVisited.nextUrl)];
    // One number, not 1100 episodes: the 8 KB per anime of the synced storage would not hold them
    if (a.upTo) p.b = a.upTo;
    p.w = Object.entries(a.watched || {})
      .map(([n, w]) => n + ":" + Math.round((w.at || 0) / 1000).toString(36))
      .join(",");
    return p;

    function path(u) {
      return u ? rebase(u).replace(ORIGIN, "") : "";
    }
  },

  merge(slug, p, local) {
    local = local || {};
    const url = (path) => (path ? ORIGIN + path : null);
    const watched = {};
    (p.w ? p.w.split(",") : []).forEach((item) => {
      const [n, t] = item.split(":");
      const extra = (local.watched || {})[n] || {};
      watched[n] = { url: rebase(extra.url) || null, nextUrl: rebase(extra.nextUrl) || null, at: parseInt(t, 36) * 1000 };
    });
    return {
      slug,
      title: p.t || local.title || slug,
      url: ORIGIN + "/anime/" + slug + "/",
      cover: local.cover || "",
      coverUrl: rebase(local.coverUrl) || "",
      lang: p.l || local.lang || "",
      finished: !!p.f,
      favorite: !!p.v,
      tags: p.g || [],
      updatedAt: p.u || 0,
      lastVisited: p.lv ? { num: p.lv[0], url: url(p.lv[1]), nextUrl: url(p.lv[2]) } : null,
      watched,
      upTo: p.b || 0,
    };
  },

  // Bytes used / total of the synced storage
  async syncUsage() {
    return { used: await chrome.storage.sync.getBytesInUse(null), total: chrome.storage.sync.QUOTA_BYTES };
  },

  // Custom filters exist as long as at least one anime uses them
  tags(animes) {
    const set = new Set(animes.flatMap((a) => a.tags || []));
    return [...set].sort((a, b) => a.localeCompare(b, "fr"));
  },

  sortedEpisodes(anime) {
    return Object.keys(anime.watched || {}).sort((a, b) => parseFloat(a) - parseFloat(b));
  },

  // Last episode seen ("1101" when only episodes 1 to 1101 are marked as seen before)
  lastWatched(anime) {
    const eps = VA.sortedEpisodes(anime);
    const last = eps.length ? eps[eps.length - 1] : null;
    const upTo = anime.upTo || 0;
    return upTo && !(parseFloat(last) > upTo) ? String(upTo) : last;
  },

  // Whether this episode was seen, one by one or in the episodes seen before
  seen(anime, num) {
    return !!(anime.watched || {})[num] || parseFloat(num) <= (anime.upTo || 0);
  },

  // Last episode opened on the site but not marked yet, when it is the next one to watch. A page
  // opened far ahead (to check something, or to answer "déjà vu jusqu'à…") isn't a pending episode.
  pendingVisit(anime) {
    const lv = anime.lastVisited;
    if (!lv || VA.seen(anime, lv.num)) return null;
    const last = Math.floor(parseFloat(VA.lastWatched(anime))) || 0;
    return parseFloat(lv.num) <= last + 1 ? lv : null;
  },

  // Episodes seen, the ones seen before included
  seenCount(anime) {
    const upTo = anime.upTo || 0;
    return upTo + Object.keys(anime.watched || {}).filter((n) => !(parseFloat(n) <= upTo)).length;
  },

  // Link to the episode after the last one seen, when known without asking the site: from the
  // episode itself, else from the last page opened (links of the episodes aren't synced). null
  // when the last page opened is before what was seen (episodes marked as seen before).
  nextUrl(anime) {
    const last = VA.lastWatched(anime);
    const w = last && (anime.watched || {})[last];
    if (w && w.nextUrl) return w.nextUrl;
    const lv = anime.lastVisited;
    if (!lv) return null;
    if (lv.num === last) return lv.nextUrl || lv.url;
    return last && parseFloat(lv.num) < parseFloat(last) ? null : lv.url;
  },
};
