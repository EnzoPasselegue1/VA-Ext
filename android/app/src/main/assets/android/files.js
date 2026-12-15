// "Fichiers" tab of the Android app: the videos the viewer keeps on the phone, in the VA-Ext
// folder (read by LocalFiles.java), played in the app's own player (LocalPlayerActivity.java).
// Nothing goes online: the links stay on this phone (chrome.storage.local "lp:<id>" = position).
// Run by mobile.js. A video watched to the end marks its episode as seen when its series
// (folder name or start of the file name) is in the list.

function vaFiles() {
  const norm = (s) => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "");
  const fmt = (ms) => {
    const m = Math.round(ms / 60000);
    return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}` : `${m} min`;
  };
  const mb = (n) => (n >= 1e9 ? (n / 1e9).toFixed(1) + " Go" : Math.round(n / 1e6) + " Mo");

  // "One Piece - 075 [1080p].mp4" → { series: "One Piece", ep: 75 }; the folder gives the series when there is one
  function parse(f) {
    let base = f.name.replace(/\.[a-z0-9]{2,4}$/i, "");
    base = base.replace(/\[[^\]]*\]|\([^)]*\)/g, " ").replace(/[._]+/g, " ");
    let ep = null;
    let cut = base.length;
    const se = /\bs\d+\s*e(\d{1,4})\b/i.exec(base);
    if (se) (ep = +se[1]), (cut = se.index);
    else {
      const re = /(?:^|[\s-])(?:e|ep|episode|épisode|#)?\s*0*(\d{1,4})(?:v\d)?(?=\s|$)/gi;
      let m;
      while ((m = re.exec(base))) if (![480, 720, 1080, 2160].includes(+m[1]) || !/^\s*$/.test(base.slice(m.index + m[0].length))) (ep = +m[1]), (cut = m.index);
    }
    const tail = f.dir.split("/").pop();
    const series = (tail || base.slice(0, cut).replace(/[\s-]+$/g, "").trim() || base).trim();
    return { series, ep };
  }

  const root = document.createElement("section");
  root.id = "files";
  root.hidden = true;
  root.innerHTML = `<header class="detail-bar"><span>Mes fichiers</span></header><main id="files-body"></main>`;
  document.body.append(root);
  const body = root.querySelector("#files-body");

  let last = null;
  async function load(interactive = true) {
    let r;
    try {
      r = await chrome.__call("localList");
    } catch (e) {
      return draw(null, String(e.message || e));
    }
    if (r.denied) return draw(null, "denied");
    const files = r.files;
    const keys = files.map((f) => "lp:" + f.id);
    const prog = keys.length ? await chrome.storage.local.get(keys) : {};
    for (const f of files) Object.assign(f, parse(f), { p: prog["lp:" + f.id] || null });
    last = files;
    await markSeen(files);
    draw(files);
  }

  // Watched to the end → seen in the tracker, once
  async function markSeen(files) {
    const todo = files.filter((f) => f.ep && f.p && f.p.done && !f.p.marked);
    if (!todo.length) return;
    const animes = await VA.all();
    for (const f of todo) {
      const n = norm(f.series);
      const a = animes
        .filter((x) => n.length >= 3 && (norm(x.title) === n || norm(x.title).includes(n) || (norm(x.title).length >= 4 && n.includes(norm(x.title)))))
        .sort((x, y) => norm(x.title).length - norm(y.title).length)[0];
      if (!a) continue;
      const fresh = (await VA.get(a.slug)) || a;
      if (!VA.seen(fresh, f.ep)) {
        fresh.watched[f.ep] = { url: fresh.url, nextUrl: null, at: Date.now() };
        await VA.save(fresh);
      }
      f.p.marked = true;
      await chrome.storage.local.set({ ["lp:" + f.id]: f.p });
    }
  }

  function draw(files, problem) {
    body.replaceChildren();
    if (!files) {
      const box = el("div", "empty");
      const t = el("p");
      t.textContent =
        problem === "denied"
          ? "Autorise VA Tracker à lire les vidéos du téléphone pour retrouver ton dossier VA Tracker."
          : "Impossible de lire les fichiers : " + problem;
      const b = el("button", "btn primary");
      b.textContent = "Réessayer";
      b.addEventListener("click", () => load());
      box.append(t, b);
      return body.append(box);
    }
    const info = el("p", "files-info");
    info.textContent = files.length
      ? `Dossier VA Tracker du téléphone · ${files.length} vidéo${files.length > 1 ? "s" : ""}, lues ici sans connexion`
      : "";
    body.append(info);
    if (!files.length) {
      const box = el("div", "empty");
      const t = el("p");
      t.textContent = "Aucune vidéo. Mets tes épisodes (.mp4) dans le dossier « VA Tracker » du téléphone (Stockage interne › Movies › VA Tracker, ou à la racine), de préférence un sous-dossier par série, ex. VA Tracker/One Piece/One Piece - 075.mp4.";
      box.append(t);
      return body.append(box);
    }
    const groups = new Map();
    for (const f of files) (groups.get(f.series) || groups.set(f.series, []).get(f.series)).push(f);
    for (const [name, list] of groups) {
      list.sort((a, b) => (a.ep ?? 1e9) - (b.ep ?? 1e9) || a.name.localeCompare(b.name));
      const h = el("h2");
      const ht = el("span");
      ht.textContent = name;
      const c = el("span", "pill");
      c.textContent = list.length;
      h.append(ht, c);
      const eps = el("div", "eps");
      for (const f of list) eps.append(row(f));
      body.append(h, eps);
    }
  }

  function row(f) {
    const r = el("button", "ep file");
    const seen = f.p && f.p.done;
    r.append(lucide(seen ? "circle-check" : "play", 18));
    const t = el("span", "file-title");
    t.textContent = f.ep ? `Épisode ${f.ep}` : f.name;
    const sub = el("span", "file-sub");
    sub.textContent = [f.dur ? fmt(f.dur) : "", mb(f.size), f.ep ? f.name : ""].filter(Boolean).join(" · ");
    const txt = el("span", "file-txt");
    txt.append(t, sub);
    r.append(txt);
    if (f.p && f.p.pos && f.dur) {
      const bar = el("span", "file-bar");
      const fill = el("i");
      fill.style.width = Math.min(100, (f.p.pos / f.dur) * 100) + "%";
      bar.append(fill);
      r.append(bar);
    }
    r.addEventListener("click", () => {
      chrome.__call("localPlay", { uri: f.uri, id: f.id, title: f.ep ? `${f.series} · ép. ${f.ep}` : f.name, pos: (f.p && f.p.pos) || 0 });
    });
    return r;
  }

  // Back from the player: new progress (and the episode seen)
  document.addEventListener("visibilitychange", () => !document.hidden && !root.hidden && load());

  return { el: root, show: () => load() };
}
