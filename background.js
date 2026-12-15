// Release notifications for the subscribed series (anilist.js SUBS), every 15 min:
// 1. AniList: which episodes aired in Japan in the last 10 days.
// 2. voiranime: for those not yet seen there, check the series' page. When a new episode shows
//    up, notify "dispo en VOSTFR" and record the delay since the Japanese airing (used to
//    estimate the VOSTFR time in the calendar). Series not found on voiranime get a
//    "sorti au Japon" notification instead.
// The number of releases not yet looked at is shown on the extension icon; it is cleared when
// the Calendrier tab is opened (popup.js).

importScripts("anilist.js", "cloud.js", "social.js");

const LAST = "airing:last"; // chrome.storage.local, seconds: previous check
const UNSEEN = "airing:unseen"; // chrome.storage.local, count shown on the icon
// { "<anilist id>": seconds } series not found on voiranime (retried daily). "2": searched again
// since the search sorts by popularity.
const NOSLUG = "vostfr:noslug2";
// How long after the Japanese airing we keep looking on voiranime: some series come out there
// several days later (5 days seen for a Sunday show put online on Friday).
const WINDOW = 10 * 86400;

chrome.runtime.onInstalled.addListener(setup);
chrome.runtime.onStartup.addListener(setup);
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === "airing") check().finally(() => CLOUD.sync()).finally(social);
  if (a.name === "cloud") CLOUD.sync();
});
// The calendar asks for a check when it opens, then redraws with the result.
// The Drive sync (cloud.js): turn on again, sync now, stop (on signing out)
// The sign-in (welcome screen, gate.js): the Google window outlives the popup
// Download shortcut (content.js): the hidden episode tab found the player's download page. It asks for
// a reCAPTCHA, which only the viewer can do: that page replaces the hidden tab, and is brought forward.
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.va !== "open-bg" || !/^https?:\/\//.test(msg.url || "")) return;
  chrome.tabs.create({ url: msg.url, active: true, windowId: sender.tab?.windowId }).then(() => {
    if (sender.tab) chrome.tabs.remove(sender.tab.id).catch(() => {});
  });
});
chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  const run = { check, connect: CLOUD.connect, sync: CLOUD.sync, disconnect: CLOUD.disconnect, "sb-login": signIn }[msg?.va];
  if (!run) return;
  run().then((r) => reply(r ?? true), (e) => reply({ error: String(e.message || e) }));
  return true; // async reply
});
// Data changed (episode watched, subscription, marked opening...): push it to Drive soon,
// grouping the changes of the next half-minute.
chrome.storage.onChanged.addListener((changes, area) => {
  if (CLOUD.applying) return;
  const keys = Object.keys(changes);
  const synced = area === "sync" || keys.some((k) => k === "ach:seen" || k.startsWith("skip:"));
  if (synced) chrome.alarms.create("cloud", { delayInMinutes: 0.5 });
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && UNSEEN in changes) badge(changes[UNSEEN].newValue || 0);
});

// One sign-in for everything: the VA Tracker account (social.js), then the Drive sync with the
// same Google account (on a computer: the Chrome profile's one). Drive refused (consent window
// closed): the account works anyway, the sync can be turned on from the Profil screen.
async function signIn() {
  const { changed } = await SB.login();
  // Another Google account = another Drive file: merge both without the old sync state (a key
  // missing from the new file would otherwise count as deleted there)
  if (changed) await chrome.storage.local.remove(CLOUD.BASE);
  try {
    await CLOUD.connect();
  } catch (e) {
    console.warn("VA Tracker: Drive not connected", e);
  }
  return true;
}

async function setup() {
  chrome.alarms.create("airing", { periodInMinutes: 15, delayInMinutes: 1 });
  badge((await chrome.storage.local.get(UNSEEN))[UNSEEN] || 0);
  check().finally(() => CLOUD.sync()).finally(social);
}

// Friends (social.js): new friend requests and recommendations, notified once each
async function social() {
  try {
    for (const n of await SB.news()) notify(n.id, n.title, n.message);
  } catch (e) {
    console.warn("VA Tracker: friends check failed", e);
  }
}

// One check at a time (alarm and calendar may ask together): no double notifications.
let running = null;
function check() {
  return (running ||= run().finally(() => (running = null)));
}

async function run() {
  const now = Math.floor(Date.now() / 1000);
  const store = await chrome.storage.local.get([LAST, UNSEEN, NOSLUG, "vostfr"]);
  const last = store[LAST] || now;
  const fresh = now - last < 2 * 3600; // previous check recent enough to time the delay
  const state = store.vostfr || {};
  const noslug = store[NOSLUG] || {};
  let unseen = store[UNSEEN] || 0;
  const subs = await SUBS.all();
  const ids = Object.keys(subs).map(Number);
  let subsChanged = false;

  let aired;
  try {
    aired = await AL.schedule(ids, now - WINDOW, now);
  } catch (e) {
    return console.warn("VA Tracker: AniList check failed", e); // retried at the next alarm
  }

  for (const id of ids) {
    const sub = subs[id];
    const eps = aired.filter((s) => s.media.id === id);

    // Find the series on voiranime once (retried daily if not found)
    if (!sub.s && Date.now() / 1000 - (noslug[id] || 0) > 86400) {
      try {
        const slug = await VOIR.findSlug(sub);
        if (slug) {
          sub.s = slug;
          subsChanged = true;
          delete noslug[id];
        } else noslug[id] = now;
      } catch (e) {
        console.warn("VA Tracker: voiranime search failed", e);
      }
    }

    if (!sub.s) {
      // Not on voiranime: announce the Japanese release
      for (const s of eps.filter((s) => s.airingAt > last)) {
        notify(`ep:${id}:${s.episode}`, `${sub.t} · épisode ${s.episode}`, "Sorti au Japon ! Pas encore trouvé sur voiranime.");
        unseen++;
      }
      continue;
    }

    const st = (state[id] ||= { max: null, url: null, eps: {}, delays: [] });
    const pending = eps.filter((s) => !(s.episode in st.eps));
    if (st.max !== null && !pending.length) continue; // nothing new expected
    let page;
    try {
      page = await VOIR.latest(sub.s);
    } catch (e) {
      console.warn("VA Tracker: voiranime check failed", sub.s, e);
      continue;
    }
    if (st.max === null) {
      // First look at this series: what's there now is the reference, already available.
      Object.assign(st, { max: page.max, url: page.url });
      pending.forEach((s) => (st.eps[s.episode] = 0));
      continue;
    }
    if (page.max > st.max && pending.length) {
      // voiranime puts episodes online in order: the new ones are the oldest pending ones.
      const added = Math.max(1, Math.round(page.max - st.max));
      for (const target of [...pending].sort((a, b) => a.episode - b.episode).slice(0, added)) {
        st.eps[target.episode] = now;
        if (fresh) st.delays = [...st.delays, now - target.airingAt].slice(-8);
      }
      notify(
        `vostfr:${id}:${page.max}`,
        `${sub.t} · épisode ${formatNum(page.max)}`,
        "Disponible en VOSTFR sur voiranime !"
      );
      unseen++;
    }
    // Episodes already on voiranime that we did not see arrive (subscribed late, Chrome closed,
    // old version...): available, time unknown. Only when voiranime numbers episodes like Japan
    // (some sites continue the numbering of the previous season: 13, 14... for episode 1, 2).
    const jpMax = Math.max(0, ...eps.map((s) => s.episode));
    if (page.max <= jpMax)
      for (const s of pending) if (!(s.episode in st.eps) && s.episode <= page.max) st.eps[s.episode] = 0;
    if (page.max >= st.max) Object.assign(st, { max: page.max, url: page.url });
  }

  // Forget episodes aired before the window (the delays stay)
  for (const [id, st] of Object.entries(state)) {
    const recent = new Set(aired.filter((s) => String(s.media.id) === id).map((s) => String(s.episode)));
    for (const ep of Object.keys(st.eps)) if (!recent.has(ep)) delete st.eps[ep];
  }

  if (subsChanged) await chrome.storage.sync.set({ subs });
  await chrome.storage.local.set({ [LAST]: now, [UNSEEN]: unseen, [NOSLUG]: noslug, vostfr: state });
}

function notify(id, title, message) {
  chrome.notifications.create(id, { type: "basic", iconUrl: "icons/icon128.png", title, message, priority: 1 });
}

function formatNum(n) {
  return Number.isInteger(n) ? String(n) : String(n).replace(".", ",");
}

chrome.notifications.onClicked.addListener(async (id) => {
  const [kind, mediaId] = id.split(":");
  if (kind === "friend" || kind === "chat") {
    chrome.notifications.clear(id);
    // In the app, the page is the popup itself; on a computer, the popup opens on Amis (or on
    // the conversation)
    const target = kind === "chat" ? mediaId : true;
    if (typeof openFriendsFrom === "function") return openFriendsFrom(target);
    await chrome.storage.local.set({ "open:friends": target });
    return chrome.action.openPopup?.().catch(() => {});
  }
  const sub = (await SUBS.all())[mediaId];
  const st = (await VOIR.state())[mediaId];
  const url = kind === "vostfr" && st?.url ? st.url : sub && SUBS.url(sub);
  if (url) chrome.tabs.create({ url });
  chrome.notifications.clear(id);
});

function badge(n) {
  chrome.action.setBadgeText({ text: n ? String(n) : "" });
  chrome.action.setBadgeBackgroundColor({ color: "#ea580c" });
}
