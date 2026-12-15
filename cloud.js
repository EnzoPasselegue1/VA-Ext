// Sync with Google Drive: one hidden file "va-tracker.json" in the app's own Drive folder
// (appDataFolder, invisible in Drive and to other apps), shared by the extension on every
// computer and the Android app. Runs in background.js; the popup asks it through messages.
//
// What is synced: everything in chrome.storage.sync (progress "s:<slug>", subscriptions "subs",
// contributions "contrib"...) and, from chrome.storage.local, the opening/ending marks
// ("skip:<slug>:<num>" with own marks) and the coins already revealed ("ach:seen"). Local keys
// are stored with an "L:" prefix in the file.
//
// Three-way merge against the state of the last sync ("cloud:base"): a key changed on one side
// only takes that side; changed on both, it is merged by kind (newest anime record with the
// union of watched episodes and furthest "seen before", union of subscriptions, highest counters...).
//
// chrome.storage.local "cloud:state" = { on, at (last success, ms), error }

const CLOUD = {
  FILE: "va-tracker.json",
  API: "https://www.googleapis.com/drive/v3",
  UPLOAD: "https://www.googleapis.com/upload/drive/v3",
  STATE: "cloud:state",
  BASE: "cloud:base",
  applying: false, // our own writes: don't schedule another sync for them

  async state() {
    return (await chrome.storage.local.get(CLOUD.STATE))[CLOUD.STATE] || { on: false };
  },

  async setState(patch) {
    const s = { ...(await CLOUD.state()), ...patch };
    await chrome.storage.local.set({ [CLOUD.STATE]: s });
    return s;
  },

  // ---- Google account ----

  // On a computer: the Chrome profile's account. In the Android app (shim.js): the account
  // chosen at sign-in (social.js, "sb:email"), else the phone's default one.
  async token(interactive) {
    const opts = { interactive };
    if (chrome.identity.getIdToken) opts.email = (await chrome.storage.local.get("sb:email"))["sb:email"] || null;
    const r = await chrome.identity.getAuthToken(opts);
    return typeof r === "string" ? r : r.token;
  },

  // Drive request, with one retry on an expired token
  async api(url, opts = {}, retry = true) {
    const token = await CLOUD.token(false);
    const res = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: "Bearer " + token } });
    if (res.status === 401 && retry) {
      await chrome.identity.removeCachedAuthToken({ token });
      return CLOUD.api(url, opts, false);
    }
    if (!res.ok) throw new Error(`Drive ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return res;
  },

  async connect() {
    await CLOUD.token(true); // Google consent window
    await CLOUD.setState({ on: true, error: null });
    return CLOUD.sync();
  },

  async disconnect() {
    try {
      const token = await CLOUD.token(false);
      await chrome.identity.removeCachedAuthToken({ token });
      await fetch("https://oauth2.googleapis.com/revoke?token=" + encodeURIComponent(token), { method: "POST" });
    } catch {}
    await chrome.storage.local.remove(CLOUD.BASE);
    return CLOUD.setState({ on: false, at: null, error: null });
  },

  // ---- The file ----

  async findFile() {
    const q = encodeURIComponent(`name='${CLOUD.FILE}'`);
    const res = await CLOUD.api(`${CLOUD.API}/files?spaces=appDataFolder&q=${q}&fields=files(id)`);
    return (await res.json()).files[0]?.id || null;
  },

  async download(id) {
    const doc = await (await CLOUD.api(`${CLOUD.API}/files/${id}?alt=media`)).json();
    return doc && doc.items ? doc.items : {};
  },

  async upload(id, items) {
    const body = JSON.stringify({ app: "va-tracker", v: 1, at: new Date().toISOString(), items });
    if (id) {
      await CLOUD.api(`${CLOUD.UPLOAD}/files/${id}?uploadType=media`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body,
      });
      return;
    }
    const boundary = "va" + Math.random().toString(36).slice(2);
    const meta = JSON.stringify({ name: CLOUD.FILE, parents: ["appDataFolder"] });
    await CLOUD.api(`${CLOUD.UPLOAD}/files?uploadType=multipart`, {
      method: "POST",
      headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
      body: `--${boundary}\r\nContent-Type: application/json\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${boundary}--`,
    });
  },

  // ---- What this computer has ----

  async snapshot() {
    const [sync, local] = await Promise.all([chrome.storage.sync.get(null), chrome.storage.local.get(null)]);
    const items = { ...sync };
    for (const [k, v] of Object.entries(local)) {
      if (k === "ach:seen" || (k.startsWith("skip:") && v?.mine?.length)) items["L:" + k] = v;
    }
    return items;
  },

  async apply(before, after) {
    const setSync = {}, setLocal = {}, delSync = [], delLocal = [];
    for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (same(before[k], after[k])) continue;
      const local = k.startsWith("L:");
      const key = local ? k.slice(2) : k;
      if (after[k] === undefined) (local ? delLocal : delSync).push(key);
      else (local ? setLocal : setSync)[key] = after[k];
    }
    CLOUD.applying = true;
    try {
      if (Object.keys(setSync).length) await chrome.storage.sync.set(setSync);
      if (Object.keys(setLocal).length) await chrome.storage.local.set(setLocal);
      if (delSync.length) await chrome.storage.sync.remove(delSync);
      if (delLocal.length) await chrome.storage.local.remove(delLocal);
    } finally {
      setTimeout(() => (CLOUD.applying = false), 500); // after the onChanged events
    }
  },

  // ---- Sync ----

  running: null,
  sync() {
    return (CLOUD.running ||= CLOUD.run().finally(() => (CLOUD.running = null)));
  },

  async run() {
    if (!(await CLOUD.state()).on) return CLOUD.state();
    try {
      const id = await CLOUD.findFile();
      const remote = id ? await CLOUD.download(id) : {};
      const local = await CLOUD.snapshot();
      const base = (await chrome.storage.local.get(CLOUD.BASE))[CLOUD.BASE] || {};
      const merged = CLOUD.merge(base, local, remote);
      await CLOUD.apply(local, merged);
      if (!id || !sameItems(remote, merged)) await CLOUD.upload(id, merged);
      await chrome.storage.local.set({ [CLOUD.BASE]: merged });
      return CLOUD.setState({ at: Date.now(), error: null });
    } catch (e) {
      console.warn("VA Tracker: Drive sync failed", e);
      const lost = /OAuth2|not signed in|granted|revoked|401|403/i.test(String(e));
      return CLOUD.setState({ error: lost ? "auth" : "network" });
    }
  },

  merge(base, local, remote) {
    const out = {};
    for (const k of new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)])) {
      const b = base[k], l = local[k], r = remote[k];
      const lChanged = !same(b, l), rChanged = !same(b, r);
      let v;
      if (!lChanged) v = r;
      else if (!rChanged) v = l;
      else if (l === undefined || r === undefined) v = l ?? r; // deleted on one side, edited on the other: keep
      else v = CLOUD.mergeValue(k, b, l, r);
      if (v !== undefined) out[k] = v;
    }
    return out;
  },

  // Changed on both sides
  mergeValue(k, b, l, r) {
    if (k.startsWith("s:")) {
      // Newest record, with the episodes watched on either side
      const [newer, older] = (l.u || 0) >= (r.u || 0) ? [l, r] : [r, l];
      const eps = new Map();
      for (const rec of [older, newer])
        for (const item of rec.w ? rec.w.split(",") : []) {
          const [n, t] = item.split(":");
          if (!eps.has(n) || parseInt(t, 36) > parseInt(eps.get(n), 36)) eps.set(n, t);
        }
      const out = { ...newer, w: [...eps].map(([n, t]) => n + ":" + t).join(",") };
      // Episodes seen before: the furthest
      const upTo = Math.max(l.b || 0, r.b || 0);
      if (upTo) out.b = upTo;
      return out;
    }
    if (k === "contrib") {
      const out = { ...l };
      for (const [f, n] of Object.entries(r)) out[f] = Math.max(out[f] || 0, n || 0);
      return out;
    }
    if (k === "subs") {
      // Added on either side, minus removed on either side
      b = b || {};
      const out = {};
      for (const [id, s] of Object.entries({ ...r, ...l })) {
        const removed = id in b && (!(id in l) || !(id in r));
        if (!removed) out[id] = { ...(r[id] || {}), ...(l[id] || {}) };
      }
      return out;
    }
    if (k === "L:ach:seen") return [...new Set([...r, ...l])];
    return l; // anything else: this computer wins
  },
};

// Same value, whatever the order of the object keys
function same(a, b) {
  return canon(a) === canon(b);
}

function canon(v) {
  if (Array.isArray(v)) return "[" + v.map(canon).join(",") + "]";
  if (v && typeof v === "object")
    return "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + canon(v[k])).join(",") + "}";
  return v === undefined ? "u" : JSON.stringify(v);
}

function sameItems(a, b) {
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => same(a[k], b[k]));
}
