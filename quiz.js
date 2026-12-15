// "Pour toi": a short questionnaire (genres, mood, length, era, well known or not) and the
// series of the catalogue that match it, for whoever doesn't know what to watch.
// Answers in chrome.storage.sync "quiz" (synced like the rest, Drive included):
//   { g: [liked genres], x: [genres to avoid], t: [AniList tags], d: length, e: era, k: kind, at }
// Results from AniList (AL.discover), without the series already in my list nor sequels, ranked
// by how well they match. AniList's genre and tag filters want all of them at once: one search
// per liked genre and per mood, merged, and the series having most of them come first. When
// too few match, the mood, then the era, then the length are dropped. Uses the popup helpers
// (el, lucide, empty…) and catalog.js.

const quizEl = document.getElementById("quiz");
const quizBody = document.getElementById("quiz-body");
document.getElementById("quiz-back").addEventListener("click", () => showExplore());

// AniList tags offered as moods, with their French names
const QUIZ_TAGS = {
  Shounen: "Shōnen",
  Seinen: "Seinen (mature)",
  Isekai: "Autre monde (isekai)",
  "Super Power": "Super-pouvoirs",
  "Martial Arts": "Arts martiaux",
  School: "Lycée",
  Iyashikei: "Doux et apaisant",
  Tragedy: "Tragique",
  Revenge: "Vengeance",
  "Time Manipulation": "Voyage dans le temps",
  Survival: "Survie",
  Detective: "Enquête",
  Politics: "Intrigues politiques",
  Military: "Guerre",
  Magic: "Magie",
  Space: "Espace",
};

const QUIZ_LENGTHS = [
  ["any", "Peu importe"],
  ["movie", "Un film"],
  ["short", "Court · 13 ép. max"],
  ["season", "Une saison · 13 à 26 ép."],
  ["long", "Long · 27 à 100 ép."],
  ["epic", "Très long · plus de 100 ép."],
];
const QUIZ_ERAS = [
  ["any", "Peu importe"],
  ["recent", "Récent · 2020 et après"],
  ["2010", "Années 2010"],
  ["classic", "Classique · avant 2010"],
];
const QUIZ_KINDS = [
  ["any", "Un peu des deux"],
  ["popular", "Les incontournables"],
  ["top", "Les mieux notés"],
  ["hidden", "Des pépites méconnues"],
];

const QUIZ = [
  { key: "g", multi: true, title: "Quels genres te font envie ?", sub: "Autant que tu veux, ou aucun.", options: () => Object.entries(AL.GENRES) },
  {
    key: "x",
    multi: true,
    title: "Et ceux que tu préfères éviter ?",
    sub: "Ils seront écartés des résultats.",
    options: (a) => Object.entries(AL.GENRES).filter(([g]) => !a.g.includes(g)),
  },
  { key: "t", multi: true, title: "Une ambiance en particulier ?", sub: "Facultatif.", options: () => Object.entries(QUIZ_TAGS) },
  { key: "d", title: "Combien de temps veux-tu y passer ?", options: () => QUIZ_LENGTHS },
  { key: "e", title: "Plutôt récent ou classique ?", options: () => QUIZ_ERAS },
  { key: "k", title: "Connu ou à découvrir ?", options: () => QUIZ_KINDS },
];

const QUIZ_EMPTY = { g: [], x: [], t: [], d: "any", e: "any", k: "any" };

let quiz = null; // { answers, step, results: { items, relaxed, ids } | null, shown, token, scroll }

// Opens "Pour toi": the results when the questionnaire was answered already, else its first
// question. restart: the questions again (previous answers preselected).
async function showQuiz(restart = false) {
  screen(quizEl);
  window.scrollTo(0, 0);
  if (quiz && !restart) {
    // Back from a sheet: as it was
    if (!quiz.results) return quizStep();
    quizResults();
    return window.scrollTo(0, quiz.scroll || 0);
  }
  const saved = (await chrome.storage.sync.get("quiz")).quiz;
  quiz = { answers: { ...QUIZ_EMPTY, ...(saved || {}) }, step: 0, results: null, shown: 12, token: 0, scroll: 0 };
  for (const k of ["g", "x", "t"]) quiz.answers[k] = [...quiz.answers[k]];
  if (saved && !restart) quizLoad();
  else quizStep();
}

// ---- Questions ----

function quizStep() {
  const i = quiz.step;
  const q = QUIZ[i];
  const a = quiz.answers;
  const last = i === QUIZ.length - 1;
  const root = el("div", "quiz-step");

  const bar = el("div", "quiz-bar");
  const fill = el("i");
  fill.style.width = ((i + 1) / QUIZ.length) * 100 + "%";
  bar.append(fill);
  const count = el("div", "quiz-count");
  count.textContent = `Question ${i + 1} sur ${QUIZ.length}`;
  const title = el("div", "quiz-title");
  title.textContent = q.title;
  root.append(bar, count, title);
  if (q.sub) {
    const sub = el("div", "quiz-sub");
    sub.textContent = q.sub;
    root.append(sub);
  }

  const nav = el("div", "quiz-nav");
  const prev = el("button", "btn");
  prev.append(lucide("chevron-left", 14), "Retour");
  prev.hidden = i === 0;
  prev.addEventListener("click", () => {
    quiz.step--;
    quizStep();
  });
  const next = el("button", "btn primary");
  const label = () => {
    const text = last ? "Voir mes recommandations" : q.multi && !a[q.key].length ? "Passer" : "Suivant";
    next.replaceChildren(...(last ? [lucide("sparkles", 14)] : []), text, ...(last ? [] : [lucide("chevron-right", 14)]));
  };
  const go = () => {
    a.x = a.x.filter((g) => !a.g.includes(g)); // liked after all
    if (last) return quizFinish();
    quiz.step++;
    quizStep();
  };
  next.addEventListener("click", go);
  label();
  nav.append(prev, next);

  const opts = el("div", "quiz-opts" + (q.multi ? "" : " single"));
  for (const [value, text] of q.options(a)) {
    const o = el("button", "quiz-opt");
    o.type = "button";
    o.classList.toggle("on", q.multi ? a[q.key].includes(value) : a[q.key] === value);
    if (q.multi) o.append(lucide("check", 12, 3));
    o.append(text);
    o.addEventListener("click", () => {
      if (q.multi) {
        const list = a[q.key];
        const k = list.indexOf(value);
        if (k >= 0) list.splice(k, 1);
        else list.push(value);
        o.classList.toggle("on", k < 0);
        label();
      } else {
        // One choice: on to the next question
        a[q.key] = value;
        for (const b of opts.children) b.classList.toggle("on", b === o);
        setTimeout(go, 180);
      }
    });
    opts.append(o);
  }

  root.append(opts, nav);
  quizBody.replaceChildren(root);
  window.scrollTo(0, 0);
}

async function quizFinish() {
  await chrome.storage.sync.set({ quiz: { ...quiz.answers, at: Date.now() } });
  quizLoad();
}

// ---- Results ----

// AniList searches for these answers: one per liked genre and per mood (AniList would want all
// of them at once), or a single one without either. relax: 1 without the moods, 2 also any era,
// 3 also any length. Filters left out stay undefined (see AL.discover).
function quizFilters(a, relax = 0) {
  const f = { sort: ["POPULARITY_DESC"], score: 65 };
  if (a.x.length) f.x = a.x;
  const d = relax < 3 ? a.d : "any";
  f.fmt = d === "movie" ? ["MOVIE"] : d === "any" ? ["TV", "TV_SHORT", "ONA", "MOVIE"] : ["TV", "TV_SHORT", "ONA"];
  if (d === "short") f.epL = 14;
  if (d === "season") Object.assign(f, { epG: 12, epL: 27 });
  if (d === "long") Object.assign(f, { epG: 26, epL: 101 });
  if (d === "epic") f.epG = 100;
  const e = relax < 2 ? a.e : "any";
  if (e === "recent") f.from = 20200000;
  if (e === "2010") Object.assign(f, { from: 20100000, to: 20200000 });
  if (e === "classic") f.to = 20100000;
  if (a.k === "top") Object.assign(f, { sort: ["SCORE_DESC"], popG: 15000, score: 75 });
  if (a.k === "hidden") Object.assign(f, { sort: ["SCORE_DESC"], popG: 2000, popL: 40000, score: 70 });
  const each = [...a.g.map((g) => ({ ...f, g: [g] })), ...(relax < 1 ? a.t.map((t) => ({ ...f, t: [t] })) : [])];
  return each.length ? each : [f];
}

// Every search of these answers (three at a time), merged: { id: media }
async function quizSearch(a, relax) {
  const searches = quizFilters(a, relax);
  const pages = searches.length > 1 ? 1 : 2;
  const found = new Map();
  for (let i = 0; i < searches.length; i += 3) {
    const got = await Promise.all(searches.slice(i, i + 3).map((f) => AL.discover(f, pages)));
    for (const m of got.flat()) found.set(m.id, m);
  }
  return [...found.values()];
}

// How well a series matches: liked genres and moods first, then its rating and, depending on
// the answer, how well known it is.
function quizScore(m, a) {
  const genres = m.genres.filter((g) => a.g.includes(g)).length;
  const moods = (m.tags || []).filter((t) => a.t.includes(t.name) && t.rank >= 50).length;
  const fame = Math.log10(m.popularity || 1); // about 3 to 6
  const fameWeight = { popular: 2, hidden: -1, top: 0.3, any: 1 }[a.k] ?? 1;
  return genres * 3 + moods * 2.5 + ((m.averageScore || 60) / 10) * (a.k === "top" ? 1.5 : 1) + fame * fameWeight;
}

// Why this one: the liked genres and moods it has
function quizWhy(m, a) {
  const genres = m.genres.filter((g) => a.g.includes(g)).map((g) => AL.GENRES[g] || g);
  const moods = (m.tags || []).filter((t) => a.t.includes(t.name) && t.rank >= 50).map((t) => QUIZ_TAGS[t.name]);
  return [...genres, ...moods];
}

async function quizLoad() {
  const mine = ++quiz.token;
  const a = quiz.answers;
  const wait = el("div", "quiz-wait");
  const text = el("div");
  text.textContent = "On cherche pour toi…";
  wait.append(dots(), text);
  quizBody.replaceChildren(wait);
  try {
    const [index, ids] = await Promise.all([myIndex(), WATCH.ids()]);
    // Criteria dropped one by one while too few series match (only the ones that were set)
    const levels = [0, ...(a.t.length ? [1] : []), ...(a.e !== "any" ? [2] : []), ...(a.d !== "any" ? [3] : [])];
    let items = [];
    let relaxed = 0;
    for (const level of levels) {
      relaxed = level;
      const got = await quizSearch(a, level);
      if (mine !== quiz.token) return;
      items = got.filter((m) => !AL.isSequel(m) && !mineOf(m, index));
      if (items.length >= 8) break;
    }
    const ranked = items.map((m) => ({ m, s: quizScore(m, a) })).sort((x, y) => y.s - x.s).map((r) => r.m);
    quiz.results = { items: ranked, relaxed, ids };
    quiz.shown = 12;
    quiz.scroll = 0;
    quizResults();
    window.scrollTo(0, 0);
  } catch {
    if (mine !== quiz.token) return;
    const e = empty("cloud-off", "Impossible de joindre AniList pour l'instant. Réessaie dans un moment.");
    const retry = el("button", "btn primary");
    retry.append(lucide("refresh-cw", 14), "Réessayer");
    retry.addEventListener("click", quizLoad);
    e.append(retry);
    quizBody.replaceChildren(e);
  }
}

function quizResults() {
  const { items, relaxed, ids } = quiz.results;
  const a = quiz.answers;
  const root = el("div", "quiz-results");

  const head = el("div", "quiz-head");
  const title = el("div", "quiz-title");
  title.textContent = "Pour toi";
  const sum = el("div", "quiz-summary");
  const label = (list, v) => list.find(([k]) => k === v)?.[1];
  const parts = [
    ...a.g.map((g) => AL.GENRES[g]),
    ...a.x.map((g) => "sans " + AL.GENRES[g].toLowerCase()),
    ...a.t.map((t) => QUIZ_TAGS[t]),
    a.d !== "any" && label(QUIZ_LENGTHS, a.d).split(" · ")[0],
    a.e !== "any" && label(QUIZ_ERAS, a.e).split(" · ")[0],
    a.k !== "any" && label(QUIZ_KINDS, a.k),
  ].filter(Boolean);
  for (const p of parts.length ? parts : ["Sans préférence"]) {
    const c = el("span", "pill");
    c.textContent = p;
    sum.append(c);
  }
  const redo = el("button", "btn");
  redo.append(lucide("rotate-ccw", 14), "Modifier mes réponses");
  redo.addEventListener("click", () => {
    quiz.step = 0;
    quiz.results = null;
    quizStep();
  });
  head.append(title, sum, redo);
  root.append(head);

  if (!items.length) {
    root.append(empty("search", "Rien ne correspond à tout ça. Essaie avec moins de critères."));
    return quizBody.replaceChildren(root);
  }
  if (relaxed) {
    const note = el("div", "quiz-note");
    const dropped = ["l'ambiance", "l'époque", "la durée"].slice(0, relaxed).filter((_, i) => [a.t.length, a.e !== "any", a.d !== "any"][i]);
    note.append(lucide("sparkles", 13), `Peu de séries collaient à tout : sans tenir compte de ${dropped.join(", ")}.`);
    root.append(note);
  }

  const list = el("div", "quiz-list");
  items.slice(0, quiz.shown).forEach((m, i) => list.append(quizRow(m, ids, i)));
  root.append(list);
  if (items.length > quiz.shown) {
    const more = el("button", "btn quiz-more");
    more.append("Voir plus", lucide("chevron-down", 14));
    more.addEventListener("click", () => {
      const from = quiz.shown;
      quiz.shown += 12;
      items.slice(from, quiz.shown).forEach((m, i) => list.append(quizRow(m, ids, i)));
      if (items.length <= quiz.shown) more.remove();
    });
    root.append(more);
  }
  quizBody.replaceChildren(root);
}

function quizRow(m, ids, i) {
  const row = el("div", "quiz-row");
  row.style.setProperty("--i", i);
  const thumb = el("span", "quiz-thumb");
  thumb.style.backgroundImage = `url("${m.coverImage.large}")`;
  const body = el("div", "quiz-row-body");
  const t = el("div", "quiz-row-title");
  t.textContent = AL.title(m);
  const meta = el("div", "quiz-row-meta");
  meta.textContent = [kindYear(m), m.format !== "MOVIE" && m.episodes ? `${m.episodes} ép.` : "", score(m) ? `★ ${score(m)}` : ""]
    .filter(Boolean)
    .join(" · ");
  body.append(t, meta);
  const why = quizWhy(m, quiz.answers);
  if (why.length) {
    const w = el("div", "quiz-why");
    for (const r of why) {
      const c = el("span");
      c.textContent = r;
      w.append(c);
    }
    body.append(w);
  }
  row.append(thumb, body, watchButton(m, ids));
  row.addEventListener("click", () => {
    quiz.scroll = window.scrollY;
    showMedia(m.id, "quiz");
  });
  return row;
}
