// Friends and recommendations: the VA Tracker account on Supabase (supabase/schema.sql).
//
// Sign-in with Google: an id_token (OpenID) is asked from Google with a nonce, then exchanged
// with Supabase for a session (access token valid 1 h + refresh token). The Google window is
// opened by background.js (the popup closes when it loses the focus); on Android, by the app
// (shim.js: chrome.identity.getIdToken). Everything else is plain REST calls, from the popup
// or background.js, filtered by the row level security of the schema.
//
// chrome.storage.local "sb:session" = { access, refresh, exp (ms), uid }

const SB = {
  URL: "https://gltxhwsdpcvwuvdzjuoe.supabase.co",
  // Public by design: alone it can read nothing (row level security)
  KEY: "sb_publishable_7SSxwScg3b4Eqy-FwbET4w_CgaI5OX5",
  // Google "Application Web" client, the one Supabase accepts the id_tokens of
  GOOGLE: "708032109282-arsqvacj12j7vce2o724qpirn7hq6occ.apps.googleusercontent.com",
  SESSION: "sb:session",
  EMAIL: "sb:email", // Google account signed in with: the one the Drive sync uses (Android)

  // ---- Session ----

  async session() {
    return (await chrome.storage.local.get(SB.SESSION))[SB.SESSION] || null;
  },

  async save(r) {
    const s = { access: r.access_token, refresh: r.refresh_token, exp: Date.now() + r.expires_in * 1000, uid: r.user?.id };
    await chrome.storage.local.set({ [SB.SESSION]: s });
    return s;
  },

  async signedIn() {
    return !!(await SB.session());
  },

  // Google window → id_token → Supabase session. Returns { email, changed } (another Google
  // account than the last one). background.js then turns the Drive sync on with that account:
  // one sign-in for everything.
  async login() {
    const raw = SB.random();
    const idToken = await SB.googleIdToken(await SB.sha256(raw));
    const r = await SB.auth("id_token", { provider: "google", id_token: idToken, nonce: raw });
    await SB.save(r);
    const email = SB.claims(idToken).email || null;
    const before = (await chrome.storage.local.get(SB.EMAIL))[SB.EMAIL];
    await chrome.storage.local.set({ [SB.EMAIL]: email });
    return { email, changed: before !== email };
  },

  // Sign out of everything (Profil): the account and the Drive sync
  async signOut() {
    await SB.logout();
    await chrome.storage.local.remove(SB.EMAIL);
    if (typeof CLOUD !== "undefined") await CLOUD.disconnect();
    else await chrome.runtime.sendMessage({ va: "disconnect" }).catch(() => {});
  },

  // The payload of a JWT (only read, Supabase checks the signature)
  claims(jwt) {
    try {
      const b = jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      return JSON.parse(decodeURIComponent(escape(atob(b))));
    } catch {
      return {};
    }
  },

  async googleIdToken(nonce) {
    if (chrome.identity.getIdToken) return chrome.identity.getIdToken({ nonce, client: SB.GOOGLE }); // Android
    const redirect = chrome.identity.getRedirectURL(); // https://<extension id>.chromiumapp.org/
    const url =
      "https://accounts.google.com/o/oauth2/v2/auth?" +
      new URLSearchParams({
        client_id: SB.GOOGLE,
        response_type: "id_token",
        redirect_uri: redirect,
        scope: "openid email profile",
        nonce,
        prompt: "select_account",
      });
    const back = await chrome.identity.launchWebAuthFlow({ url, interactive: true });
    const token = new URLSearchParams(new URL(back).hash.slice(1)).get("id_token");
    if (!token) throw new Error("Google n'a pas renvoyé d'identité");
    return token;
  },

  async logout() {
    const s = await SB.session();
    await chrome.storage.local.remove(SB.SESSION);
    if (s) fetch(SB.URL + "/auth/v1/logout", { method: "POST", headers: { apikey: SB.KEY, Authorization: "Bearer " + s.access } }).catch(() => {});
  },

  // A valid access token, refreshed a minute before it expires. One refresh at a time: the
  // refresh token can be used once.
  refreshing: null,
  async access() {
    const s = await SB.session();
    if (!s) throw new SBError("auth", "Non connecté");
    if (Date.now() < s.exp - 60000) return s.access;
    SB.refreshing ||= SB.auth("refresh_token", { refresh_token: s.refresh })
      .then(SB.save, async (e) => {
        if (e.status === 400 || e.status === 401) await chrome.storage.local.remove(SB.SESSION); // revoked, account deleted
        throw e;
      })
      .finally(() => (SB.refreshing = null));
    return (await SB.refreshing).access;
  },

  async auth(grant, body) {
    const res = await fetch(`${SB.URL}/auth/v1/token?grant_type=${grant}`, {
      method: "POST",
      headers: { apikey: SB.KEY, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new SBError(res.status === 400 || res.status === 401 ? "auth" : "network", data.msg || data.error_description || data.message || "Erreur " + res.status, res.status);
    return data;
  },

  // ---- Database (PostgREST) ----

  async rest(path, { method = "GET", body, prefer } = {}) {
    const headers = { apikey: SB.KEY, Authorization: "Bearer " + (await SB.access()) };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (prefer) headers.Prefer = prefer;
    let res;
    try {
      res = await fetch(SB.URL + "/rest/v1/" + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    } catch (e) {
      throw new SBError("network", "Pas de connexion");
    }
    const text = await res.text();
    const data = text ? JSON.parse(text) : null;
    if (!res.ok) throw new SBError(res.status === 401 ? "auth" : "db", data?.message || "Erreur " + res.status, res.status, data?.code);
    return data;
  },

  rpc(name, args = {}) {
    return SB.rest("rpc/" + name, { method: "POST", body: args });
  },

  // ---- Profile ----
  // { id, name, code, google_avatar, avatar_url (chosen photo), fav_anilist_id, fav_title, fav_cover }

  PROFILE: "id,name,code,google_avatar,avatar_url,fav_anilist_id,fav_title,fav_cover",

  async me() {
    const s = await SB.session();
    const rows = await SB.rest(`profiles?id=eq.${s.uid}&select=${SB.PROFILE}`);
    return rows[0] || null;
  },

  // The photo shown: the one chosen, else the Google one (null: the initial is shown)
  photo: (p) => (p && (p.avatar_url || p.google_avatar)) || null,

  async rename(name) {
    return SB.updateProfile({ name });
  },

  // patch: name, avatar_url, fav_anilist_id + fav_title + fav_cover (all null: none)
  async updateProfile(patch) {
    const s = await SB.session();
    await SB.rest(`profiles?id=eq.${s.uid}`, { method: "PATCH", body: patch, prefer: "return=minimal" });
  },

  // A photo (JPEG, already made small) in my folder of the "avatars" bucket, then on my profile.
  // Same file each time; ?v= makes the new one show instead of the old one in caches.
  async uploadAvatar(blob) {
    const s = await SB.session();
    const path = `avatars/${s.uid}/avatar.jpg`;
    const res = await fetch(`${SB.URL}/storage/v1/object/${path}`, {
      method: "POST",
      headers: { apikey: SB.KEY, Authorization: "Bearer " + (await SB.access()), "Content-Type": "image/jpeg", "x-upsert": "true", "Cache-Control": "3600" },
      body: blob,
    });
    if (!res.ok) throw new SBError("db", "Envoi de la photo impossible (" + res.status + ")", res.status);
    const url = `${SB.URL}/storage/v1/object/public/${path}?v=${Date.now()}`;
    await SB.updateProfile({ avatar_url: url });
    return url;
  },

  // Back to the Google photo
  async removeAvatar() {
    const s = await SB.session();
    await SB.updateProfile({ avatar_url: null });
    await fetch(`${SB.URL}/storage/v1/object/avatars/${s.uid}/avatar.jpg`, {
      method: "DELETE",
      headers: { apikey: SB.KEY, Authorization: "Bearer " + (await SB.access()) },
    }).catch(() => {});
  },

  // ---- Friends ----

  // My friendships and requests, with the other person: [{ id, name, status, mine, at }]
  // (mine: I sent the request)
  async links() {
    const s = await SB.session();
    const rows = await SB.rest(
      "friendships?select=status,created_at," +
        `requester:profiles!friendships_requester_fkey(${SB.PROFILE}),` +
        `addressee:profiles!friendships_addressee_fkey(${SB.PROFILE})`
    );
    return rows
      .map((r) => {
        const mine = r.requester?.id === s.uid;
        const other = mine ? r.addressee : r.requester;
        return other && { ...other, status: r.status, mine, at: r.created_at };
      })
      .filter(Boolean);
  },

  async accept(id) {
    const s = await SB.session();
    await SB.rest(`friendships?requester=eq.${id}&addressee=eq.${s.uid}`, { method: "PATCH", body: { status: "accepted" } });
  },

  // Refuse, cancel or remove, whoever asked
  async unlink(id) {
    const s = await SB.session();
    await SB.rest(`friendships?or=(and(requester.eq.${id},addressee.eq.${s.uid}),and(requester.eq.${s.uid},addressee.eq.${id}))`, { method: "DELETE" });
  },

  // ---- Messages ----
  // A message: { id, sender, recipient, body, anilist_id, title, cover, created_at, read_at }.
  // body and/or an anime (anilist_id, title, cover): a recommendation is a message with an anime.

  MSG: "id,sender,recipient,body,anilist_id,title,cover,created_at,read_at",

  // Per friend: the last message and the unread count { friend, id, sender, body, title, created_at, unread }
  async conversations() {
    return SB.rpc("conversations");
  },

  // The conversation with a friend, oldest first: the last 60, or those after/before an id
  async thread(friend, { after, before } = {}) {
    const s = await SB.session();
    const pair = `or=(and(sender.eq.${s.uid},recipient.eq.${friend}),and(sender.eq.${friend},recipient.eq.${s.uid}))`;
    const range = after ? `&id=gt.${after}` : before ? `&id=lt.${before}` : "";
    const rows = await SB.rest(`messages?${pair}${range}&select=${SB.MSG}&order=id.desc&limit=60`);
    return rows.reverse();
  },

  // To one or several friends: text, an anime { id, title, cover }, or both. The messages sent.
  async send(friendIds, { body, anime } = {}) {
    const s = await SB.session();
    const rows = friendIds.map((recipient) => ({
      sender: s.uid,
      recipient,
      body: body || null,
      anilist_id: anime ? anime.id : null,
      title: anime ? anime.title.slice(0, 200) : null,
      cover: anime && /^https:\/\//.test(anime.cover || "") && anime.cover.length <= 500 ? anime.cover : null,
    }));
    return SB.rest(`messages?select=${SB.MSG}`, { method: "POST", body: rows, prefer: "return=representation" });
  },

  // The friends I already recommended this anime to
  async sentTo(anilistId) {
    const s = await SB.session();
    const rows = await SB.rest(`messages?sender=eq.${s.uid}&anilist_id=eq.${anilistId}&select=recipient`);
    return new Set(rows.map((r) => r.recipient));
  },

  // What a friend wrote me, now read
  async markRead(friend) {
    const s = await SB.session();
    await SB.rest(`messages?sender=eq.${friend}&recipient=eq.${s.uid}&read_at=is.null`, {
      method: "PATCH",
      body: { read_at: new Date().toISOString() },
      prefer: "return=minimal",
    });
  },

  async unsend(id) {
    await SB.rest(`messages?id=eq.${id}`, { method: "DELETE" });
  },

  // For the notifications (background.js): friend requests and messages received since the
  // last look. The first time, only remembers the time (no flood of old ones).
  async news() {
    const s = await SB.session();
    if (!s) return [];
    const KEY = "sb:news";
    const last = (await chrome.storage.local.get(KEY))[KEY];
    if (!last) {
      await chrome.storage.local.set({ [KEY]: new Date().toISOString() });
      return [];
    }
    const since = encodeURIComponent(last);
    const [reqs, msgs] = await Promise.all([
      SB.rest(`friendships?addressee=eq.${s.uid}&status=eq.pending&created_at=gt.${since}&select=created_at,requester:profiles!friendships_requester_fkey(id,name)`),
      SB.rest(`messages?recipient=eq.${s.uid}&read_at=is.null&created_at=gt.${since}&order=id&select=id,body,title,created_at,sender:profiles!messages_sender_fkey(id,name)`),
    ]);
    const out = [];
    for (const r of reqs)
      out.push({ id: "friend:" + (r.requester?.id || r.created_at), title: "Demande d'ami", message: `${r.requester?.name || "Quelqu'un"} veut être ton ami sur VA Tracker`, at: r.created_at });
    // One notification per friend (replaced by their newest message)
    const byFriend = new Map();
    for (const m of msgs) byFriend.set(m.sender?.id, [...(byFriend.get(m.sender?.id) || []), m]);
    for (const [id, list] of byFriend) {
      const m = list[list.length - 1];
      const who = m.sender?.name || "Un ami";
      const text = m.title ? `📺 ${m.title}${m.body ? " · " + m.body : ""}` : m.body;
      out.push({ id: "chat:" + id, title: list.length > 1 ? `${who} · ${list.length} messages` : who, message: text, at: m.created_at });
    }
    const newest = out.reduce((m, n) => (Date.parse(n.at) >= Date.parse(m) ? n.at : m), last); // kept as given (µs)
    await chrome.storage.local.set({ [KEY]: newest });
    return out;
  },

  async deleteAccount() {
    await SB.removeAvatar().catch(() => {}); // the photo file goes too
    await SB.rpc("delete_me");
    await chrome.storage.local.remove(SB.SESSION);
  },

  // ---- Helpers ----

  random() {
    const b = crypto.getRandomValues(new Uint8Array(24));
    return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  },

  async sha256(text) {
    const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return Array.from(new Uint8Array(d), (x) => x.toString(16).padStart(2, "0")).join("");
  },
};

// kind: "auth" (signed out or session lost), "network", "db" (refused by the database)
class SBError extends Error {
  constructor(kind, message, status, code) {
    super(message);
    Object.assign(this, { kind, status, code });
  }
}
