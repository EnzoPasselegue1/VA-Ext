// "Calendrier" tab of the popup (data from AniList, see anilist.js):
// - À la une: new series and new seasons starting this week, then the upcoming ones
// - Mes sorties: week planner of the subscribed series' episodes (‹ › to change week), with the
//   Japanese time and, for France, when it is out in VOSTFR on voiranime (found by background.js)
//   or the estimated time (usual delay of the series)
// - Mes abonnements: next episode of each subscription, search to add one
// Uses the popup helpers (el, lucide, section, empty) from popup.js.

let calWeek = 0; // weeks from the current one
const PREMIERES_KEY = "cal:premieres"; // chrome.storage.local cache, refreshed every 3 h

let calChecked = false; // once per popup opening
let calParts = null; // { root, planner, subs } of the shown calendar, for partial refreshes

const CAL_CACHE = "cal:last"; // chrome.storage.local: the last calendar shown, drawn at once next time

async function renderCalendar(root) {
  chrome.storage.local.set({ "airing:unseen": 0 }); // releases badge on the icon: seen
  const subs = await SUBS.all();
  const ids = Object.keys(subs).map(Number).sort((a, b) => a - b);
  const week = weekRange(calWeek);
  const vostfr = await VOIR.state();
  // Same week and subscriptions as last time: shown at once, refreshed behind
  const cache = (await chrome.storage.local.get(CAL_CACHE))[CAL_CACHE];
  const cached = cache && cache.from === week.from && cache.ids.join() === ids.join() ? cache : null;
  if (tab !== "calendar") return;
  if (cached) calDraw(root, cached, subs, week, vostfr);
  else {
    root.replaceChildren(calLoading());
    calParts = null;
  }
  let data;
  try {
    const [premieres, media, schedule] = await Promise.all([
      cachedPremieres(),
      AL.media(ids),
      AL.schedule(ids, week.from, week.to),
    ]);
    data = { from: week.from, ids, premieres, media, schedule };
  } catch (e) {
    console.warn("VA Tracker: calendar", e);
    if (!cached && tab === "calendar") root.replaceChildren(empty("cloud-off", "Impossible de joindre AniList pour l'instant. Réessaie dans un moment."));
    return;
  }
  chrome.storage.local.set({ [CAL_CACHE]: data });
  if (tab !== "calendar") return; // switched tab meanwhile
  // Redrawn only when something changed (keeps the carousels and the scroll where they are)
  if (!cached || JSON.stringify(cached) !== JSON.stringify(data)) {
    const y = window.scrollY;
    calDraw(root, data, subs, week, vostfr);
    window.scrollTo(0, y);
  }
  if (!calChecked) {
    // Look at voiranime now rather than at the next 15-min check, then update "Mes sorties".
    calChecked = true;
    chrome.runtime.sendMessage({ va: "check" }).then(refreshMine).catch(() => {});
  }
}

// My releases first; the discoveries first when there is no subscription yet
function calDraw(root, data, subs, week, vostfr) {
  calParts = { root, planner: planner(data.schedule, subs, week, vostfr), subs: subscriptions(data.media, subs, vostfr) };
  const hl = highlights(data.premieres, subs);
  const mine = Object.keys(subs).length;
  root.replaceChildren(...(mine ? [calParts.planner, ...hl, calParts.subs] : [...hl, calParts.planner, calParts.subs]));
}

// Redraw only "Mes sorties" and "Mes abonnements" (after a subscription change or a voiranime
// check): the carousels keep their position.
async function refreshMine() {
  const parts = calParts;
  if (!parts || tab !== "calendar") return;
  const subs = await SUBS.all();
  const vostfr = await VOIR.state();
  let media;
  try {
    media = await AL.media(Object.keys(subs).map(Number));
  } catch (e) {
    return console.warn("VA Tracker: calendar", e);
  }
  if (calParts !== parts) return; // redrawn meanwhile
  await parts.planner.reload(subs, vostfr);
  const fresh = subscriptions(media, subs, vostfr);
  parts.subs.replaceWith(fresh);
  parts.subs = fresh;
}

function calLoading() {
  const box = el("div", "cal-loading");
  box.append(lucide("calendar", 22), "Chargement du calendrier…");
  return box;
}

// ---- À la une ----

async function cachedPremieres() {
  const c = (await chrome.storage.local.get(PREMIERES_KEY))[PREMIERES_KEY];
  if (c && Date.now() - c.at < 3 * 3600e3) return c.data;
  const now = Math.floor(Date.now() / 1000);
  const data = await AL.premieres(weekRange(0).from, now + 45 * 86400);
  await chrome.storage.local.set({ [PREMIERES_KEY]: { at: Date.now(), data } });
  return data;
}

function highlights(premieres, subs) {
  const week = weekRange(0);
  const thisWeek = premieres.filter((p) => p.airingAt < week.to).slice(0, 12);
  const later = premieres.filter((p) => p.airingAt >= week.to).slice(0, 12);
  const out = [];
  const carousel = (title, icon, items) => {
    const h = section(title);
    h.firstChild.prepend(lucide(icon, 13));
    const row = el("div", "hl-row");
    items.forEach((p, i) => row.append(hlCard(p, subs, i)));
    const { arrows, dots } = carouselControls(row);
    h.append(arrows);
    out.push(h, row, dots);
  };
  if (thisWeek.length) carousel("À la une cette semaine", "sparkles", thisWeek);
  if (later.length) carousel(thisWeek.length ? "Prochainement" : "Bientôt à l'affiche", "calendar", later);
  return out;
}

// Arrows (in the section title) and page dots for a horizontal row, instead of a scrollbar.
function carouselControls(row) {
  const arrows = el("span", "car-nav");
  const btn = (icon, title, dir) => {
    const b = el("button", "car-btn");
    b.title = title;
    b.append(lucide(icon, 15));
    b.addEventListener("click", () => row.scrollBy({ left: dir * pageWidth(), behavior: "smooth" }));
    return b;
  };
  const prev = btn("chevron-left", "Précédents", -1);
  const next = btn("chevron-right", "Suivants", 1);
  arrows.append(prev, next);
  const dots = el("div", "car-dots");
  // A page = the cards fully visible at once
  const pageWidth = () => {
    const card = row.firstElementChild;
    if (!card) return row.clientWidth;
    const step = card.offsetWidth + parseFloat(getComputedStyle(row).columnGap || 10);
    return Math.max(1, Math.floor((row.clientWidth + 10) / step)) * step;
  };
  let pages = 0;
  const update = () => {
    const max = row.scrollWidth - row.clientWidth;
    const n = max > 2 ? Math.ceil(max / pageWidth()) + 1 : 1;
    if (n !== pages) {
      pages = n;
      dots.replaceChildren();
      for (let i = 0; i < n; i++) {
        const d = el("button", "car-dot");
        d.title = `Page ${i + 1}`;
        d.addEventListener("click", () => row.scrollTo({ left: Math.min(max, i * pageWidth()), behavior: "smooth" }));
        dots.append(d);
      }
    }
    const at = max <= 2 ? 0 : row.scrollLeft >= max - 2 ? n - 1 : Math.round(row.scrollLeft / pageWidth());
    [...dots.children].forEach((d, i) => d.classList.toggle("on", i === at));
    prev.disabled = row.scrollLeft <= 2;
    next.disabled = row.scrollLeft >= max - 2;
    row.classList.toggle("more-left", row.scrollLeft > 2);
    row.classList.toggle("more-right", row.scrollLeft < max - 2);
    arrows.hidden = dots.hidden = n < 2;
  };
  row.addEventListener("scroll", update, { passive: true });
  new ResizeObserver(update).observe(row);
  return { arrows, dots };
}

function hlCard(p, subs, i) {
  const m = p.media;
  const card = el("div", "hl-card");
  card.style.setProperty("--i", i);
  const cover = el("a", "hl-cover");
  cover.href = m.siteUrl;
  cover.target = "_blank";
  cover.title = "Voir la fiche sur AniList";
  cover.style.backgroundImage = `url("${m.coverImage.large}")`;
  cover.style.setProperty("--c", m.coverImage.color || "#f97316");
  const badge = el("span", "hl-badge " + (p.sequel ? "sequel" : "new"));
  badge.textContent = p.sequel ? "Nouvelle saison" : "Nouvelle série";
  cover.append(badge, bellButton(m, subs));
  const title = el("div", "hl-title");
  title.textContent = AL.title(m);
  title.title = AL.title(m);
  const date = el("div", "hl-date");
  date.textContent = dayLabel(p.airingAt) + " · " + timeLabel(p.airingAt);
  card.append(cover, title, date);
  return card;
}

// Subscribe / unsubscribe toggle
function bellButton(media, subs, slug = "") {
  const b = el("button", "bell");
  const render = () => {
    const on = !!subs[media.id];
    b.classList.toggle("on", on);
    b.title = on ? "Abonné : clique pour te désabonner" : "M'abonner aux sorties";
    b.replaceChildren(lucide(on ? "bell-ring" : "bell", 15));
  };
  b.addEventListener("click", async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (subs[media.id]) {
      await SUBS.remove(media.id);
      delete subs[media.id];
    } else {
      await SUBS.add(media, slug);
      subs[media.id] = { t: AL.title(media), s: slug };
      b.classList.add("ring");
      setTimeout(() => b.classList.remove("ring"), 900);
    }
    render();
    if (tab === "calendar" && b.closest("#list")) setTimeout(refreshMine, 350);
  });
  render();
  return b;
}

// ---- Mes sorties: the week ----

function planner(schedule, subs, week, vostfr) {
  const box = el("div", "planner");
  const h = section("Mes sorties");
  h.firstChild.prepend(lucide("tv", 13));
  const nav = el("div", "week-nav");
  const prev = el("button", "icon-btn");
  prev.title = "Semaine précédente";
  prev.append(lucide("chevron-left", 16));
  const next = el("button", "icon-btn");
  next.title = "Semaine suivante";
  next.append(lucide("chevron-right", 16));
  const label = el("button", "week-label");
  const days = el("div", "cal-week");
  const today = el("div", "cal-today");
  nav.append(prev, label, next);
  box.append(h, today, nav, days);

  // Weeks already loaded (this popup opening), the next and previous ones fetched ahead
  const weeks = new Map([[week.from, schedule]]);
  const fetchWeek = async (offset) => {
    const w = weekRange(offset);
    if (weeks.has(w.from)) return weeks.get(w.from);
    const ids = Object.keys(subs).map(Number);
    const sched = ids.length ? await AL.schedule(ids, w.from, w.to) : [];
    weeks.set(w.from, sched);
    return sched;
  };
  const prefetch = () => {
    const at = calWeek;
    setTimeout(() => fetchWeek(at + 1).then(() => fetchWeek(at - 1)).catch(() => {}), 600);
  };

  const show = (schedule, dir = 0) => {
    label.textContent = calWeek === 0 ? "Cette semaine" : calWeek === 1 ? "Semaine prochaine" : calWeek === -1 ? "Semaine dernière" : weekLabel(week);
    label.title = calWeek ? "Revenir à cette semaine" : weekLabel(week);
    if (calWeek === 0) today.replaceChildren(...todayLine(schedule, subs, vostfr));
    today.hidden = calWeek !== 0 || !today.childNodes.length;
    days.replaceChildren(...weekDays(schedule, subs, week, vostfr));
    days.classList.remove("loading", "from-left", "from-right");
    if (dir) {
      void days.offsetWidth; // restart the animation
      days.classList.add(dir < 0 ? "from-left" : "from-right");
    }
  };

  // Change week: only the days are reloaded (at once when fetched ahead)
  let token = 0;
  const load = async (dir) => {
    const mine = ++token;
    week = weekRange(calWeek);
    if (weeks.has(week.from)) {
      show(weeks.get(week.from), dir);
      return prefetch();
    }
    days.style.minHeight = days.offsetHeight + "px"; // no jump while loading
    days.classList.add("loading");
    try {
      const sched = await fetchWeek(calWeek);
      if (mine === token) {
        show(sched, dir);
        prefetch();
      }
    } catch (e) {
      console.warn("VA Tracker: calendar", e);
      if (mine === token) {
        days.classList.remove("loading");
        days.replaceChildren(empty("cloud-off", "Impossible de joindre AniList pour l'instant."));
      }
    }
    if (mine === token) days.style.minHeight = "";
  };
  prev.addEventListener("click", () => ((calWeek -= 1), load(-1)));
  next.addEventListener("click", () => ((calWeek += 1), load(1)));
  label.addEventListener("click", () => {
    if (!calWeek) return;
    const dir = calWeek > 0 ? -1 : 1;
    calWeek = 0;
    load(dir);
  });
  // Swipe the days (phone): next / previous week
  let sx = null, sy = 0;
  days.addEventListener("touchstart", (e) => ([sx, sy] = [e.touches[0].clientX, e.touches[0].clientY]), { passive: true });
  days.addEventListener("touchend", (e) => {
    if (sx === null) return;
    const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
    sx = null;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    navigator.vibrate?.(8);
    (dx < 0 ? next : prev).click();
  });

  box.reload = (newSubs, newVostfr) => {
    subs = newSubs;
    vostfr = newVostfr;
    weeks.clear();
    return load(0);
  };

  show(schedule);
  prefetch();
  return box;
}

function weekDays(schedule, subs, week, vostfr) {
  if (!Object.keys(subs).length) {
    const e = empty("bell", "Abonne-toi à des séries avec la cloche pour voir leurs épisodes ici, jour par jour.");
    e.classList.add("small");
    return [e];
  }
  const out = [];
  const now = Date.now() / 1000;
  const today = dayStartSec(now);
  let quiet = null; // run of days without episode, shown on one line
  for (let d = 0; d < 7; d++) {
    const start = dayStartSec(week.from + d * 86400 + 3600); // +1 h: safe across DST changes
    const eps = schedule.filter((s) => dayStartSec(s.airingAt) === start);
    if (!eps.length && start !== today) {
      if (quiet && quiet.past === start < today) {
        quiet.to = start;
        quiet.row.querySelector(".cal-quiet-days").textContent = quietLabel(quiet.from, quiet.to);
        continue;
      }
      const row = el("div", "cal-day quiet" + (start < today ? " past" : ""));
      row.style.setProperty("--i", d);
      const lbl = el("div", "cal-quiet-days");
      lbl.textContent = quietLabel(start, start);
      const none = el("div", "cal-quiet-none");
      none.textContent = "Pas d'épisode";
      row.append(lbl, none);
      quiet = { from: start, to: start, past: start < today, row };
      out.push(row);
      continue;
    }
    quiet = null;
    const day = el("div", "cal-day" + (start === today ? " today" : "") + (eps.length ? "" : " quiet") + (start < today ? " past" : ""));
    day.style.setProperty("--i", d);
    const dl = el("div", "cal-date");
    const wd = el("span");
    wd.textContent = new Date(start * 1000).toLocaleDateString("fr-FR", { weekday: "short" });
    const dn = el("b");
    dn.textContent = new Date(start * 1000).getDate();
    dl.append(wd, dn);
    const list = el("div", "cal-eps");
    eps.forEach((s) => list.append(episodeItem(s, subs[s.media.id], now, vostfr)));
    if (!eps.length) list.textContent = start === today ? "Rien aujourd'hui" : "";
    day.append(dl, list);
    out.push(day);
  }
  return out;
}

// "mar. 15" or "mar. 15 → jeu. 17"
function quietLabel(from, to) {
  const f = (sec) => new Date(sec * 1000).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric" });
  return from === to ? f(from) : `${f(from)} → ${f(to)}`;
}

// Above the week: today at a glance ("2 épisodes aujourd'hui, 1 déjà en VOSTFR"), or the next one
function todayLine(schedule, subs, vostfr) {
  if (!Object.keys(subs).length) return [];
  const now = Date.now() / 1000;
  const today = dayStartSec(now);
  const eps = schedule.filter((s) => dayStartSec(s.airingAt) === today);
  const name = (s) => subs[s.media.id]?.t || AL.title(s.media);
  const icon = el("span", "cal-today-icon");
  const text = el("div", "cal-today-text");
  const b = el("b");
  const small = el("small");
  text.append(b, small);
  if (eps.length) {
    const out = eps.filter((s) => vostfr[s.media.id] && s.episode in vostfr[s.media.id].eps).length;
    icon.append(lucide(out ? "play" : "tv", 16));
    b.textContent = `${eps.length} épisode${eps.length > 1 ? "s" : ""} aujourd'hui`;
    const names = eps.map(name).join(", ");
    small.textContent = !out ? names : out === eps.length ? `Déjà en VOSTFR : ${names}` : `${out} déjà en VOSTFR · ${names}`;
    if (out) icon.classList.add("ok");
  } else {
    const next = schedule.filter((s) => s.airingAt > now).sort((a, b) => a.airingAt - b.airingAt)[0];
    icon.append(lucide("clock", 16));
    b.textContent = "Rien aujourd'hui";
    small.textContent = next ? `Prochain : ${name(next)}, ép. ${next.episode}, ${dayLabel(next.airingAt).toLowerCase()} à ${timeLabel(next.airingAt)}` : "Pas d'autre épisode cette semaine";
  }
  return [icon, text];
}

// One episode: Japanese time, then the French (VOSTFR on voiranime) state:
//   found on voiranime → "VOSTFR dispo" (green, opens the episode)
//   aired in Japan, not there yet → "VOSTFR ~18:40" (estimated) or "VOSTFR bientôt"
//   not aired yet → "dans 5 h", with the estimated VOSTFR time in the details
function episodeItem(s, sub, now, vostfr) {
  const id = s.media.id;
  const st = vostfr[id];
  const found = st && s.episode in st.eps;
  const delay = VOIR.estimate(vostfr, id);
  const fr = delay != null ? s.airingAt + delay : null;
  const aired = s.airingAt <= now;
  const item = el(aired ? "a" : "div", "cal-ep" + (found ? " vostfr" : aired ? " aired" : ""));
  if (aired) {
    const isLatest = found && st.url && Object.keys(st.eps).every((e) => Number(e) <= s.episode);
    item.href = isLatest ? st.url : SUBS.url(sub || { t: AL.title(s.media), s: "" });
    item.target = "_blank";
    item.title = found ? "Regarder en VOSTFR sur voiranime" : "Ouvrir sur voiranime";
  }
  const thumb = el("span", "cal-thumb");
  thumb.style.backgroundImage = `url("${s.media.coverImage.large}")`;
  const body = el("div", "cal-ep-body");
  const t = el("div", "cal-ep-title");
  t.textContent = sub ? sub.t : AL.title(s.media);
  const meta = el("div", "cal-ep-meta");
  const last = s.media.episodes && s.episode === s.media.episodes;
  const parts = [`Ép. ${s.episode}${last ? " (final)" : ""}`, `Japon ${timeLabel(s.airingAt)}`];
  if (found && st.eps[s.episode]) parts.push(`VOSTFR ${sameDayLabel(st.eps[s.episode], s.airingAt)}`);
  else if (!found && fr) parts.push(`VOSTFR ~${sameDayLabel(roundTo5(fr), s.airingAt)}`);
  meta.textContent = parts.join(" · ");
  body.append(t, meta);
  const state = el("span", "cal-state");
  if (found) state.append(lucide("play", 12), "VOSTFR dispo");
  else if (aired) state.textContent = fr && fr > now ? `VOSTFR ${until(fr - now)}` : "VOSTFR bientôt";
  else state.textContent = until(s.airingAt - now);
  item.append(thumb, body, state);
  return item;
}

function roundTo5(sec) {
  return Math.round(sec / 300) * 300;
}

// ---- Mes abonnements ----

function subscriptions(media, subs, vostfr) {
  const box = el("div", "subs");
  const h = section("Mes abonnements");
  h.firstChild.prepend(lucide("bell", 13));
  const count = el("span", "pill");
  count.textContent = Object.keys(subs).length;
  h.append(count);
  box.append(h);

  // Search to add any series still airing or announced
  const search = el("label", "search sub-search");
  const input = el("input");
  input.type = "search";
  input.placeholder = "Ajouter une série en cours ou annoncée…";
  search.append(lucide("plus", 15), input);
  clearable(search);
  const results = el("div", "sub-results");
  let timer;
  input.addEventListener("input", () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 2) return results.replaceChildren();
    timer = setTimeout(async () => {
      try {
        const found = await AL.search(q);
        if (input.value.trim() !== q) return;
        results.replaceChildren(...(found.length ? found.map((m) => subRow(m, subs, true)) : [noResult()]));
      } catch {
        results.replaceChildren(noResult("AniList ne répond pas, réessaie."));
      }
    }, 400);
  });
  box.append(search, results);

  const byNext = (a, b) => (a.nextAiringEpisode?.airingAt || 9e12) - (b.nextAiringEpisode?.airingAt || 9e12);
  media.sort(byNext).forEach((m) => box.append(subRow(m, subs, false, vostfr)));
  return box;
}

function noResult(text = "Aucune série en cours ou annoncée avec ce nom.") {
  const n = el("div", "sub-none");
  n.textContent = text;
  return n;
}

function subRow(m, subs, isResult, vostfr = {}) {
  const row = el("div", "sub-row" + (isResult ? " result" : ""));
  const thumb = el("span", "cal-thumb");
  thumb.style.backgroundImage = `url("${m.coverImage.large}")`;
  const body = el("div", "cal-ep-body");
  const t = el("div", "cal-ep-title");
  t.textContent = subs[m.id]?.t || AL.title(m);
  const meta = el("div", "cal-ep-meta");
  const n = m.nextAiringEpisode;
  meta.textContent = n
    ? `Ép. ${n.episode} · ${dayLabel(n.airingAt)} ${timeLabel(n.airingAt)} (${until(n.airingAt - Date.now() / 1000)})`
    : m.status === "FINISHED"
      ? "Série terminée"
      : m.status === "NOT_YET_RELEASED"
        ? "Annoncée, date à venir"
        : "Prochain épisode : date inconnue";
  body.append(t, meta);
  // In France: legal platforms, and where it stands on voiranime
  const fr = [];
  const platforms = AL.platforms(m);
  if (platforms.length) fr.push(platforms.join(", "));
  if (!isResult && subs[m.id]) {
    const delay = VOIR.estimate(vostfr, m.id);
    if (!subs[m.id].s) fr.push("pas encore trouvé sur voiranime");
    else if (delay != null) fr.push(`VOSTFR ~${duration(Math.round(delay / 60))} après le Japon`);
    else fr.push("VOSTFR sur voiranime");
  }
  if (fr.length) {
    const line = el("div", "cal-ep-fr");
    line.textContent = "France : " + fr.join(" · ");
    body.append(line);
  }
  row.append(thumb, body, bellButton(m, subs));
  return row;
}

// ---- Dates ----

function weekRange(offset) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + offset * 7); // Monday
  const from = Math.floor(d.getTime() / 1000);
  d.setDate(d.getDate() + 7);
  return { from, to: Math.floor(d.getTime() / 1000) };
}

function dayStartSec(sec) {
  const d = new Date(sec * 1000);
  d.setHours(0, 0, 0, 0);
  return Math.floor(d.getTime() / 1000);
}

function dayLabel(sec) {
  const d = dayStartSec(sec);
  const today = dayStartSec(Date.now() / 1000);
  if (d === today) return "Aujourd'hui";
  if (d === dayStartSec(Date.now() / 1000 + 86400)) return "Demain";
  return new Date(sec * 1000).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" });
}

// "14:00" on the same day as ref, "ven. 14:00" otherwise (VOSTFR can come days later).
function sameDayLabel(sec, ref) {
  if (dayStartSec(sec) === dayStartSec(ref)) return timeLabel(sec);
  const day = new Date(sec * 1000).toLocaleDateString("fr-FR", { weekday: "short" });
  return `${day} ${timeLabel(sec)}`;
}

function timeLabel(sec) {
  return new Date(sec * 1000).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
}

function weekLabel(w) {
  const f = (s) => new Date(s * 1000).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
  return `Du ${f(w.from)} au ${f(w.to - 86400)}`;
}

function until(sec) {
  if (sec < 3600) return `dans ${Math.max(1, Math.round(sec / 60))} min`;
  if (sec < 86400) return `dans ${Math.round(sec / 3600)} h`;
  return `dans ${Math.round(sec / 86400)} j`;
}

// ---- Subscribe button on an anime's detail screen ----

// Shown only while the series is airing or announced. AniList match cached as "al:<slug>".
async function detailBell(anime) {
  const key = "al:" + anime.slug;
  let found = (await chrome.storage.local.get(key))[key];
  if (!found || Date.now() - found.at > 3 * 86400e3) {
    try {
      const m = await AL.find(anime.title);
      found = { at: Date.now(), media: m && { id: m.id, status: m.status, title: m.title, nextAiringEpisode: m.nextAiringEpisode } };
      await chrome.storage.local.set({ [key]: found });
    } catch {
      return null;
    }
  }
  const m = found.media;
  if (!m || !["RELEASING", "NOT_YET_RELEASED"].includes(m.status)) return null;
  const subs = await SUBS.all();
  const wrap = el("div", "detail-bell");
  const label = el("div", "detail-bell-text");
  const render = () => {
    const n = m.nextAiringEpisode;
    label.textContent = n && n.airingAt > Date.now() / 1000
      ? `Prochain épisode : ép. ${n.episode}, ${dayLabel(n.airingAt).toLowerCase()} à ${timeLabel(n.airingAt)}`
      : "Série en cours de diffusion";
  };
  render();
  const bell = bellButton(m, subs, anime.slug);
  const text = el("span", "detail-bell-cta");
  const sync = () => (text.textContent = subs[m.id] ? "Abonné aux sorties" : "M'abonner aux sorties");
  sync();
  bell.addEventListener("click", () => setTimeout(sync, 0));
  wrap.append(bell, el("div"));
  wrap.lastChild.append(text, label);
  wrap.addEventListener("click", (e) => e.target === wrap && bell.click());
  return wrap;
}
