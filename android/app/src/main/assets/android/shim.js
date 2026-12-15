// The chrome.* APIs used by the extension, for the Android app (injected by Web.java).
//
// vaChrome(bridge, full) talks to the Java side (Bridge.java) through a WebMessageListener
// object, only present in the frames of allowed origins:
// - "VAApp" in the app's own pages (popup, background): everything (storage, notifications,
//   Google token, links, voiranime requests);
// - "VAPage" in voiranime pages (content scripts): storage only.
// Messages: { id, cmd, args } → { id, result } or { id, error }; events: { event, ... }.

function vaChrome(bridge, full) {
  let seq = 0;
  const pending = new Map();
  const changed = [];
  const clicked = [];
  const messages = [];
  const alarms = [];
  const timers = new Map();

  bridge.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      if (p) m.error ? p.reject(new Error(m.error)) : p.resolve(m.result);
    } else if (m.event === "changed") {
      for (const f of changed) try { f(m.changes, m.area); } catch (err) { console.error(err); }
    } else if (m.event === "notifClick") {
      vaEnsureBackground();
      for (const f of clicked) try { f(m.notif); } catch (err) { console.error(err); }
    }
  };

  const call = (cmd, args = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      bridge.postMessage(JSON.stringify({ id, cmd, args }));
    });

  call("hello"); // subscribe to storage changes

  const area = (name, quota) => ({
    QUOTA_BYTES: quota,
    async get(keys) {
      let list = null, defaults = {};
      if (typeof keys === "string") list = [keys];
      else if (Array.isArray(keys)) list = keys;
      else if (keys && typeof keys === "object") (defaults = keys), (list = Object.keys(keys));
      const got = await call("get", { area: name, keys: list });
      return { ...defaults, ...got };
    },
    set: (items) => call("set", { area: name, items }),
    remove: (keys) => call("remove", { area: name, keys: typeof keys === "string" ? [keys] : keys }),
    clear: () => call("clear", { area: name }),
    async getBytesInUse(keys) {
      const all = await this.get(keys ?? null);
      return Object.entries(all).reduce((n, [k, v]) => n + k.length + JSON.stringify(v).length, 0);
    },
  });

  const chrome = {
    storage: {
      sync: area("sync", 102400),
      local: area("local", 10485760),
      onChanged: { addListener: (f) => changed.push(f) },
    },
  };
  if (!full) return chrome;

  const noop = { addListener() {} };
  Object.assign(chrome, {
    runtime: {
      id: "android",
      lastError: undefined,
      getURL: (p) => "/assets/" + p.replace(/^\//, ""),
      onInstalled: noop,
      onStartup: noop,
      onMessage: { addListener: (f) => messages.push(f) },
      // Handled in the same page by background.js (see vaEnsureBackground)
      sendMessage(msg) {
        vaEnsureBackground();
        return new Promise((resolve) => {
          let async = false;
          for (const f of messages) if (f(msg, {}, resolve) === true) async = true;
          if (!async) resolve(undefined);
        });
      },
    },
    // Only while the page is open; the periodic check is done by CheckWorker.java
    alarms: {
      create(name, info = {}) {
        clearTimeout(timers.get(name));
        clearInterval(timers.get(name));
        const fire = () => alarms.forEach((f) => f({ name }));
        const first = (info.delayInMinutes ?? info.periodInMinutes ?? 0) * 60000;
        timers.set(name, setTimeout(() => {
          fire();
          if (info.periodInMinutes) timers.set(name, setInterval(fire, info.periodInMinutes * 60000));
        }, first));
      },
      clear(name) {
        clearTimeout(timers.get(name));
        clearInterval(timers.get(name));
      },
      onAlarm: { addListener: (f) => alarms.push(f) },
    },
    notifications: {
      create: (id, o) => call("notify", { id, title: o.title, message: o.message }),
      clear: (id) => call("clearNotif", { id }),
      onClicked: { addListener: (f) => clicked.push(f) },
    },
    action: { setBadgeText() {}, setBadgeBackgroundColor() {} },
    tabs: { create: ({ url }) => call("open", { url }) },
    identity: {
      getAuthToken: ({ interactive, email } = {}) => call("token", { interactive: !!interactive, account: email || null }),
      removeCachedAuthToken: ({ token }) => call("clearToken", { token }),
      // VA Tracker account (social.js): Google id_token from the system account picker
      getIdToken: ({ nonce, client }) => call("idToken", { nonce, client }).then((r) => r.token),
    },
  });

  // voiranime has no CORS headers: its pages are fetched by the Java side
  const realFetch = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const url = String(input && input.url ? input.url : input);
    if (/^https:\/\/([\w-]+\.)?voiranime\.cx\//.test(url))
      return call("http", { url }).then((r) => new Response(r.body, { status: r.status }));
    return realFetch(input, init);
  };

  // "Exporter": a download link on a blob, saved by the Java side in Downloads
  const revoke = URL.revokeObjectURL.bind(URL);
  URL.revokeObjectURL = (u) => setTimeout(() => revoke(u), 30000);
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (this.download && this.href.startsWith("blob:")) {
      const name = this.download;
      realFetch(this.href).then((r) => r.text()).then((text) => call("save", { name, text }));
      return;
    }
    return click.call(this);
  };

  chrome.__call = call;
  return chrome;
}

// background.js (and cloud.js) run in the app page itself, started on first need.
let vaBackground = null;
function vaEnsureBackground() {
  if (!vaBackground && typeof vaBackgroundInit === "function" && typeof AL !== "undefined") vaBackground = vaBackgroundInit();
  return vaBackground;
}

// Android back button (MainActivity): close what's open, then go back to the list.
// true when handled, false to leave the app.
function vaBack() {
  const overlay = document.querySelector(".reveal, .ach-modal");
  if (overlay) {
    overlay.remove();
    return true;
  }
  for (const id of ["media-back", "quiz-back", "back", "stats-back", "ach-back", "explore-back", "friends-back", "chat-back", "profile-back"]) {
    const b = document.getElementById(id);
    if (b && b.offsetParent) {
      b.click();
      return true;
    }
  }
  return false;
}
