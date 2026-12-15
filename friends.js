// "Conversations": the VA Tracker account (social.js) and conversations with friends.
// Screen "friends": my pseudo and friend code, the requests, my conversations (one per friend,
// last message first), adding a friend by code. Screen "chat": the messages with one friend;
// a message is text, an anime (a recommendation), or both. Messages come by asking the
// database every few seconds while a screen is shown. Uses the popup helpers (el, lucide,
// empty, section, screen…).

const friendsEl = document.getElementById("friends");
const friendsBody = document.getElementById("friends-body");
const chatEl = document.getElementById("chat");
document.getElementById("open-friends").addEventListener("click", () => showFriends());
document.getElementById("friends-back").addEventListener("click", () => showHome());
document.getElementById("chat-back").addEventListener("click", () => showFriends());
const friendsAddBtn = document.getElementById("friends-add");
friendsAddBtn.addEventListener("click", () => addFriendBubble());
let frMe = null; // my profile, for the add bubble (my code)

// silent: a refresh while the screen is shown (every few seconds, and when the app or popup
// comes back): redrawn only if something changed, and not while typing.
let frSnap = null;
async function showFriends(silent = false) {
  if (!silent) {
    stopChat();
    screen(friendsEl);
    window.scrollTo(0, 0);
  }
  if (!(await SB.signedIn())) {
    frSnap = null;
    friendsAddBtn.hidden = true;
    if (!silent || !friendsBody.querySelector(".fr-intro")) friendsBody.replaceChildren(friendsSignIn());
    return;
  }
  if (!silent) friendsBody.replaceChildren(friendsWait());
  try {
    const [me, links, convos] = await Promise.all([SB.me(), SB.links(), SB.conversations()]);
    if (!me) throw new SBError("auth", "Profil introuvable");
    frMe = me;
    friendsAddBtn.hidden = false;
    friendsDot(links, convos);
    const snap = JSON.stringify([me, links, convos]);
    if (silent && (snap === frSnap || frBusy())) return;
    frSnap = snap;
    friendsBody.replaceChildren(...friendsPage(me, links, convos));
  } catch (e) {
    if (silent && e.kind !== "auth") return; // offline for a moment: keep what is shown
    frSnap = null;
    if (e.kind === "auth") {
      await SB.logout();
      return friendsBody.replaceChildren(friendsSignIn("Ta session a expiré : reconnecte-toi."));
    }
    friendsBody.replaceChildren(friendsError(e));
  }
}

// Typing a code or a pseudo, or a button waiting for its answer
function frBusy() {
  const a = document.activeElement;
  return (a && friendsBody.contains(a) && a.tagName === "INPUT") || !!friendsBody.querySelector(".fr-rename, button:disabled");
}

setInterval(() => {
  if (document.visibilityState !== "visible") return;
  if (!friendsEl.hidden) showFriends(true);
  else if (!chatEl.hidden) chatPoll();
}, 3000);
// The dot of the Amis button, now and then
setInterval(() => document.visibilityState === "visible" && friendsEl.hidden && chatEl.hidden && friendsDot(), 60000);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  if (!friendsEl.hidden) showFriends(true);
  else if (!chatEl.hidden) chatPoll();
  else friendsDot();
});

// Dot on the Amis button: friend requests and messages waiting for me
async function friendsDot(links, convos) {
  try {
    if (!(await SB.signedIn())) return;
    [links, convos] = await Promise.all([links || SB.links(), convos || SB.conversations()]);
  } catch {
    return;
  }
  const n = links.filter((l) => l.status === "pending" && !l.mine).length;
  const unread = convos.reduce((t, c) => t + c.unread, 0);
  const btn = document.getElementById("open-friends");
  btn.classList.toggle("has-new", n + unread > 0);
  const what = [n && `${n} demande${n > 1 ? "s" : ""} d'ami`, unread && `${unread} message${unread > 1 ? "s" : ""}`].filter(Boolean);
  btn.title = what.length ? `Conversations · ${what.join(", ")}` : "Conversations";
}
friendsDot();

// ---- Signed out ----

function friendsSignIn(note) {
  const box = el("div", "fr-intro quiz-step");
  const bubble = el("span", "fr-bubble");
  bubble.append(lucide("users", 30));
  const title = el("div", "quiz-title");
  title.textContent = "Regarde avec tes potes";
  const sub = el("div", "quiz-sub");
  sub.textContent = "Ajoute tes amis avec leur code, discutez et envoyez-vous des animes à voir.";
  const list = el("ul", "fr-points");
  for (const [icon, text] of [
    ["user-plus", "Un code ami à partager, pas de recherche publique"],
    ["send", "Discute avec eux et recommande un anime en un clic"],
    ["lock", "Seuls tes amis voient ton pseudo et tes messages. Ta progression reste privée."],
  ]) {
    const li = el("li");
    li.append(lucide(icon, 15), text);
    list.append(li);
  }
  const go = el("button", "btn primary fr-go");
  go.append(lucide("log-in", 15), "Se connecter avec Google");
  const msg = el("div", "fr-msg");
  if (note) msg.textContent = note;
  go.addEventListener("click", async () => {
    go.disabled = true;
    msg.textContent = "";
    const r = await chrome.runtime.sendMessage({ va: "sb-login" }).catch((e) => ({ error: String(e.message || e) }));
    go.disabled = false;
    if (r && r.error) {
      // Window closed by the user: nothing to say
      if (!/cancel|closed|did not approve|n'a pas/i.test(r.error)) msg.textContent = "Connexion impossible : " + r.error;
      return;
    }
    SB.me().then(profileShown).catch(() => {});
    if (!profileEl.hidden) showProfile(profileFrom);
    else showFriends();
  });
  box.append(bubble, title, sub, list, go, msg);
  return box;
}

function friendsWait() {
  const w = el("div", "quiz-wait");
  w.append(lucide("refresh-cw", 18), "Chargement…");
  w.firstChild.classList.add("spin");
  return w;
}

function friendsError(e) {
  const box = empty("cloud-off", e.kind === "network" ? "Pas de connexion. Réessaie dans un instant." : "Erreur : " + e.message);
  const again = el("button", "btn fr-soft");
  again.append(lucide("refresh-cw", 14), "Réessayer");
  again.addEventListener("click", () => showFriends());
  box.append(again);
  return box;
}

// ---- Signed in ----

function friendsPage(me, links, convos) {
  const received = links.filter((l) => l.status === "pending" && !l.mine);
  const sent = links.filter((l) => l.status === "pending" && l.mine);
  const friends = links.filter((l) => l.status === "accepted");
  const out = [];
  if (received.length) out.push(section(`Demandes reçues · ${received.length}`), linkList(received, "received"));
  out.push(section("Discussions"));
  out.push(friends.length ? convoList(friends, convos) : friendsEmpty());
  if (sent.length) out.push(section("En attente"), linkList(sent, "sent"));
  return out;
}

// One row per friend: the last message, unread count; the latest conversations first
function convoList(friends, convos) {
  const last = new Map(convos.map((c) => [c.friend, c]));
  const rows = friends
    .map((f) => ({ ...f, c: last.get(f.id) }))
    .sort((a, b) => (b.c?.id || 0) - (a.c?.id || 0) || a.name.localeCompare(b.name));
  const list = el("div", "fr-list");
  rows.forEach((f, i) => {
    const row = el("button", "fr-row fr-convo" + (f.c?.unread ? " unread" : ""));
    row.style.setProperty("--i", i);
    const name = el("div", "fr-name");
    name.textContent = f.name;
    const sub = el("div", "fr-sub");
    if (f.c) {
      const mine = f.c.sender !== f.id;
      sub.textContent = (mine ? "Toi : " : "") + (f.c.title ? "📺 " + f.c.title + (f.c.body ? " · " + f.c.body : "") : f.c.body);
    } else sub.textContent = "Dis-lui bonjour 👋";
    const info = el("div", "fr-info");
    info.append(name, sub);
    row.append(avatarEl(f.name, 40, SB.photo(f)), info);
    const side = el("div", "fr-convo-side");
    if (f.c) {
      const t = el("span", "fr-time");
      t.textContent = shortTime(f.c.created_at);
      side.append(t);
    }
    if (f.c?.unread) {
      const n = el("span", "fr-badge");
      n.textContent = f.c.unread > 9 ? "9+" : f.c.unread;
      side.append(n);
    }
    row.append(side);
    row.addEventListener("click", () => showChat(f));
    list.append(row);
  });
  return list;
}

// "14:05" today, "hier", "lun.", or "12 déc."
function shortTime(iso) {
  const d = new Date(iso);
  const today = new Date();
  const days = Math.round((new Date(today.toDateString()) - new Date(d.toDateString())) / 86400000);
  if (days === 0) return d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  if (days === 1) return "hier";
  if (days < 7) return d.toLocaleDateString("fr-FR", { weekday: "short" });
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}

// The only place with my code and adding someone: a bubble opened by the 👤+ button
function addFriendBubble() {
  if (!frMe) return;
  const overlay = el("div", "ach-modal fr-modal");
  const box = el("div", "ach-modal-box fr-add-box");
  const close = () => overlay.remove();
  overlay.addEventListener("click", (e) => e.target === overlay && close());
  const x = el("button", "icon-btn ach-modal-close");
  x.title = "Fermer";
  x.append(lucide("x", 16));
  x.addEventListener("click", close);
  const icon = el("span", "fr-bubble");
  icon.append(lucide("user-plus", 26));
  const title = el("div", "ach-modal-name");
  title.textContent = "Ajouter un ami";

  // My code: copied with a tap, to send to a friend
  const mineLbl = el("div", "fr-add-lbl");
  mineLbl.textContent = "Mon code ami";
  const code = el("button", "fr-code big");
  code.title = "Copier mon code ami";
  const codeText = el("b");
  codeText.textContent = frMe.code;
  const hint = el("small");
  hint.textContent = "Copier";
  code.append(codeText, lucide("copy", 15), hint);
  code.addEventListener("click", async () => {
    await navigator.clipboard.writeText(frMe.code).catch(() => {});
    code.classList.add("copied");
    hint.textContent = "Copié !";
    setTimeout(() => {
      code.classList.remove("copied");
      hint.textContent = "Copier";
    }, 1500);
  });
  const help = el("div", "invite-text");
  help.textContent = "Envoie ce code à un ami : il l'entre de son côté, et tu acceptes sa demande.";
  const sep = el("div", "fr-or");
  sep.textContent = "ou";
  const theirsLbl = el("div", "fr-add-lbl");
  theirsLbl.textContent = "Le code d'un ami";
  box.append(x, icon, title, mineLbl, code, help, sep, theirsLbl, addFriend(() => {
    close();
    showFriends(true);
  }));
  overlay.append(box);
  document.body.append(overlay);
}

// onDone: the request was sent (or we are friends now)
function addFriend(onDone) {
  const form = el("form", "fr-add");
  const label = el("label", "search");
  label.append(lucide("user-plus", 15));
  const input = el("input");
  input.placeholder = "Ex. K7P-2QX";
  input.maxLength = 7;
  input.autocomplete = "off";
  input.spellcheck = false;
  label.append(input);
  const go = el("button", "btn primary");
  go.textContent = "Ajouter";
  const msg = el("div", "fr-msg");
  // Typed or pasted: capitals, the dash added
  input.addEventListener("input", () => {
    const raw = input.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
    input.value = raw.length > 3 ? raw.slice(0, 3) + "-" + raw.slice(3) : raw;
    msg.textContent = "";
    msg.className = "fr-msg";
  });
  form.append(label, go, msg);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!/^[A-Z0-9]{3}-[A-Z0-9]{3}$/.test(input.value)) {
      msg.textContent = "Un code ami ressemble à K7P-2QX.";
      return;
    }
    go.disabled = true;
    try {
      const r = await SB.rpc("request_friend", { friend_code: input.value });
      const text = {
        sent: "Demande envoyée ! Elle apparaîtra chez ton ami.",
        accepted: "Vous êtes amis !",
        exists: "Déjà dans tes amis ou en attente.",
        self: "C'est ton propre code 😄",
        unknown: "Aucun compte avec ce code.",
      }[r];
      msg.textContent = text || r;
      if (r === "sent" || r === "accepted") {
        msg.classList.add("ok");
        input.disabled = true;
        go.disabled = true;
        setTimeout(onDone, 1200);
        return;
      }
    } catch (err) {
      msg.textContent = err.kind === "network" ? "Pas de connexion." : "Erreur : " + err.message;
    } finally {
      if (!input.disabled) go.disabled = false;
    }
  });
  return form;
}

function friendsEmpty() {
  const box = el("div", "fr-empty");
  const t = el("div");
  t.textContent = "Pas encore d'amis. Partage ton code ou entre celui d'un ami.";
  const b = el("button", "btn primary");
  b.append(lucide("user-plus", 14), "Ajouter un ami");
  b.addEventListener("click", addFriendBubble);
  box.append(t, b);
  return box;
}

// kind: "friend" | "received" (accept / refuse) | "sent" (cancel)
function linkList(links, kind) {
  const list = el("div", "fr-list");
  links.forEach((l, i) => {
    const row = el("div", "fr-row");
    row.style.setProperty("--i", i);
    const name = el("div", "fr-name");
    name.textContent = l.name;
    const sub = el("div", "fr-sub");
    sub.textContent = kind === "received" ? "veut être ton ami" : kind === "sent" ? "demande envoyée" : "ami depuis " + since(l.at);
    const info = el("div", "fr-info");
    info.append(name, sub);
    row.append(avatarEl(l.name, 34, SB.photo(l)), info);
    const act = (icon, title, cls, run) => {
      const b = el("button", "icon-btn " + cls);
      b.title = title;
      b.append(lucide(icon, 15, 2.5));
      b.addEventListener("click", async () => {
        b.disabled = true;
        try {
          await run();
          showFriends();
        } catch (err) {
          b.disabled = false;
          alert("Erreur : " + err.message);
        }
      });
      row.append(b);
    };
    if (kind === "received") {
      act("check", "Accepter", "fr-yes", () => SB.accept(l.id));
      act("x", "Refuser", "fr-no", () => SB.unlink(l.id));
    } else if (kind === "sent") {
      act("x", "Annuler la demande", "fr-no", () => SB.unlink(l.id));
    } else {
      act("x", "Retirer de mes amis", "fr-no", async () => {
        if (!confirm(`Retirer ${l.name} de tes amis ? Vous ne pourrez plus vous écrire.`)) throw new Error("annulé");
        await SB.unlink(l.id);
      });
    }
    list.append(row);
  });
  return list;
}

// The profile photo, or a colored circle with the initial (the color comes from the name, same
// for everyone): also while the photo loads, and if it can't
function avatarEl(name, size, photo) {
  const a = el("span", "fr-avatar");
  let h = 0;
  for (const c of name) h = (h * 31 + c.codePointAt(0)) % 360;
  a.style.cssText = `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.42)}px;--h:${h}`;
  a.textContent = [...name][0].toUpperCase();
  if (photo) {
    const img = el("img");
    img.alt = "";
    img.referrerPolicy = "no-referrer"; // Google photos refuse some referrers
    img.addEventListener("load", () => a.classList.add("has-photo"));
    img.addEventListener("error", () => img.remove());
    img.src = photo;
    a.append(img);
  }
  return a;
}

function since(iso) {
  const d = new Date(iso);
  const days = Math.floor((Date.now() - d) / 86400000);
  if (days < 1) return "aujourd'hui";
  if (days < 2) return "hier";
  if (days < 30) return `${days} jours`;
  return d.toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
}



// A friend's profile (tap on their name in the conversation): photo, pseudo, favourite anime
function friendProfile(f) {
  const overlay = el("div", "ach-modal fr-modal");
  const box = el("div", "ach-modal-box pf-card");
  const close = () => overlay.remove();
  overlay.addEventListener("click", (e) => e.target === overlay && close());
  const x = el("button", "icon-btn ach-modal-close");
  x.title = "Fermer";
  x.append(lucide("x", 16));
  x.addEventListener("click", close);
  const name = el("div", "ach-modal-name");
  name.textContent = f.name;
  const since_ = el("div", "ach-modal-desc");
  since_.textContent = "Ami depuis " + since(f.at);
  box.append(x, avatarEl(f.name, 92, SB.photo(f)), name, since_);
  if (f.fav_anilist_id) {
    box.append(favCard(f, () => {
      close();
      showMedia(f.fav_anilist_id, "chat");
    }));
  }
  overlay.append(box);
  document.body.append(overlay);
}

// Escape closes the window shown on top (recommend, choose an anime, add a friend, a profile)
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  const top = [...document.querySelectorAll(".fr-modal")].pop();
  if (!top) return;
  e.preventDefault();
  top.remove();
});

// "Anime préféré" card of a profile; onOpen: tap on it
function favCard(p, onOpen) {
  const card = el("button", "pf-fav");
  card.type = "button";
  const thumb = el("div", "pf-fav-thumb");
  if (p.fav_cover) thumb.style.backgroundImage = `url("${p.fav_cover}")`;
  const info = el("div", "pf-fav-info");
  const k = el("div", "msg-anime-kind");
  k.append(lucide("star", 11), "Anime préféré");
  const t = el("div", "msg-anime-title");
  t.textContent = p.fav_title;
  info.append(k, t);
  card.append(thumb, info);
  if (onOpen) card.addEventListener("click", onOpen);
  return card;
}

// ---- A conversation ----

const chatBody = document.getElementById("chat-body");
const chatHead = document.getElementById("chat-head");
const chatForm = document.getElementById("chat-form");
const chatInput = chatForm.querySelector("textarea");
const CHAT_PAGE = 60; // messages loaded at once (SB.thread)
// friend { id, name }; msgs oldest first (sending ones: pending, failed); more: older ones exist
let chat = null;

async function showChat(friend) {
  stopChat();
  chat = { friend, msgs: [], more: false, snap: "", sel: null, ids: new Set() };
  screen(chatEl);
  const name = el("span", "chat-name");
  name.textContent = friend.name;
  chatHead.replaceChildren(avatarEl(friend.name, 30, SB.photo(friend)), name);
  chatHead.onclick = () => friendProfile(friend);
  chatHead.title = "Voir son profil";
  chatBody.replaceChildren(friendsWait());
  chatInput.value = "";
  chatSize();
  await chatPoll(true);
  if (matchMedia("(hover: hover)").matches) chatInput.focus(); // not on a phone: no keyboard popping up
}

function stopChat() {
  chat = null;
}

// The last messages (new ones, read receipts, deleted ones), redrawn when something changed
let chatBusy = false;
async function chatPoll(first = false) {
  const c = chat;
  if (!c || chatBusy) return;
  chatBusy = true;
  try {
    const [recent, ids] = await Promise.all([SB.thread(c.friend.id), WATCH.ids()]);
    if (c !== chat) return;
    c.ids = ids;
    if (first) c.more = recent.length === CHAT_PAGE;
    const oldest = recent[0]?.id ?? Infinity;
    const older = c.msgs.filter((m) => !m.tmp && m.id < oldest);
    c.msgs = [...older, ...recent, ...c.msgs.filter((m) => m.tmp)];
    const snap = JSON.stringify([c.msgs, [...ids]]);
    if (snap !== c.snap) {
      c.snap = snap;
      renderChat(first);
    }
    if (recent.some((m) => m.sender === c.friend.id && !m.read_at))
      SB.markRead(c.friend.id).then(() => friendsDot()).catch(() => {});
  } catch (e) {
    if (e.kind === "auth") return showFriends();
    if (first && c === chat) chatBody.replaceChildren(friendsError(e));
  } finally {
    chatBusy = false;
  }
}

function renderChat(toBottom = false) {
  const c = chat;
  const nearBottom = chatBody.scrollHeight - chatBody.scrollTop - chatBody.clientHeight < 80;
  const top = chatBody.scrollTop;
  const out = [];
  if (c.more) out.push(chatOlder());
  if (!c.msgs.length) {
    const hi = el("div", "chat-empty");
    hi.append(avatarEl(c.friend.name, 56, SB.photo(c.friend)));
    const t = el("div");
    t.textContent = `Ta discussion avec ${c.friend.name} commence ici. Écris-lui, ou recommande-lui un anime avec 🍿.`;
    const keep = el("small", "chat-keep");
    keep.textContent = "Les messages sont gardés 12 mois.";
    hi.append(t, keep);
    out.push(hi);
  }
  const mine = (m) => m.sender !== c.friend.id;
  const lastMine = [...c.msgs].reverse().find((m) => mine(m) && !m.tmp);
  const gap = (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) > 5 * 60000;
  let day = "";
  c.msgs.forEach((m, i) => {
    const d = chatDay(m.created_at);
    if (d !== day) {
      const sep = el("div", "chat-day");
      sep.textContent = d;
      out.push(sep);
      day = d;
    }
    const prev = c.msgs[i - 1];
    const next = c.msgs[i + 1];
    const start = !prev || mine(prev) !== mine(m) || chatDay(prev.created_at) !== d || gap(prev, m);
    const end = !next || mine(next) !== mine(m) || chatDay(next.created_at) !== d || gap(m, next);
    out.push(chatMessage(m, mine(m), start, end, m === lastMine));
  });
  chatBody.replaceChildren(...out);
  chatBody.scrollTop = toBottom || nearBottom ? chatBody.scrollHeight : top;
}

function chatMessage(m, mine, start, end, lastMine) {
  const row = el("div", `msg ${mine ? "mine" : "theirs"}${start ? " start" : ""}${end ? " end" : ""}`);
  if (m.tmp) row.classList.add(m.failed ? "failed" : "pending");
  const bubble = el("div", "msg-bubble" + (m.anilist_id ? " has-anime" : ""));
  bubble.title = new Date(m.created_at).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" });
  if (m.anilist_id) bubble.append(chatAnime(m));
  if (m.body) {
    const t = el("div", "msg-text");
    t.textContent = m.body;
    bubble.append(t);
  }
  row.append(bubble);
  if (end || m.failed) {
    const meta = el("div", "msg-meta");
    let text = new Date(m.created_at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
    if (m.failed) text = "Non envoyé · touche pour réessayer";
    else if (m.tmp) text = "Envoi…";
    else if (lastMine) text += m.read_at ? " · Vu" : " · Envoyé";
    meta.textContent = text;
    row.append(meta);
  }
  if (m.failed) {
    row.addEventListener("click", () => {
      chat.msgs = chat.msgs.filter((x) => x !== m);
      chatSend({ body: m.body, anime: m.anime });
    });
  } else if (mine && !m.tmp) {
    // Touch my message: "Supprimer"
    if (chat.sel === m.id) row.classList.add("sel");
    const del = el("button", "msg-del");
    del.append(lucide("trash-2", 12), "Supprimer");
    del.addEventListener("click", async (e) => {
      e.stopPropagation();
      del.disabled = true;
      try {
        await SB.unsend(m.id);
        chat.msgs = chat.msgs.filter((x) => x.id !== m.id);
        chat.sel = null;
        renderChat();
      } catch (err) {
        del.disabled = false;
        alert("Erreur : " + err.message);
      }
    });
    row.append(del);
    bubble.addEventListener("click", (e) => {
      if (e.target.closest(".msg-anime")) return;
      chat.sel = chat.sel === m.id ? null : m.id;
      chatBody.querySelectorAll(".msg.sel").forEach((n) => n !== row && n.classList.remove("sel"));
      row.classList.toggle("sel", chat.sel === m.id);
    });
  }
  return row;
}

// The anime of a recommendation: its sheet on click, "À voir" button
function chatAnime(m) {
  const card = el("div", "msg-anime");
  card.title = "Voir la fiche";
  const thumb = el("div", "msg-anime-thumb");
  if (m.cover) thumb.style.backgroundImage = `url("${m.cover}")`;
  const info = el("div", "msg-anime-info");
  const k = el("div", "msg-anime-kind");
  k.append(lucide("sparkles", 11), "Recommandation");
  const t = el("div", "msg-anime-title");
  t.textContent = m.title;
  info.append(k, t);
  const anime = { id: m.anilist_id, title: { english: m.title, romaji: "" }, coverImage: { large: m.cover || "" } };
  info.append(watchButton(anime, chat.ids, { label: true }));
  card.append(thumb, info);
  card.addEventListener("click", () => showMedia(m.anilist_id, "chat"));
  return card;
}

function chatOlder() {
  const b = el("button", "chat-older");
  b.textContent = "Messages précédents";
  b.addEventListener("click", async () => {
    const c = chat;
    b.disabled = true;
    try {
      const first = c.msgs.find((m) => !m.tmp);
      const older = await SB.thread(c.friend.id, { before: first.id });
      if (c !== chat) return;
      c.more = older.length === CHAT_PAGE;
      c.msgs = [...older, ...c.msgs];
      c.snap = "";
      const h = chatBody.scrollHeight;
      renderChat();
      chatBody.scrollTop = chatBody.scrollHeight - h; // stay where we were
    } catch {
      b.disabled = false;
    }
  });
  return b;
}

// "Aujourd'hui", "Hier", "lundi 14 décembre"
function chatDay(iso) {
  const d = new Date(iso);
  const days = Math.round((new Date(new Date().toDateString()) - new Date(d.toDateString())) / 86400000);
  if (days === 0) return "Aujourd'hui";
  if (days === 1) return "Hier";
  const opts = { weekday: "long", day: "numeric", month: "long" };
  if (d.getFullYear() !== new Date().getFullYear()) opts.year = "numeric";
  return d.toLocaleDateString("fr-FR", opts);
}

// ---- Writing ----

function chatSize() {
  chatInput.style.height = "auto";
  chatInput.style.height = Math.min(chatInput.scrollHeight, 120) + "px";
  chatInput.style.overflowY = chatInput.scrollHeight > 120 ? "auto" : "hidden"; // no scrollbar for one line
  chatForm.classList.toggle("ready", !!chatInput.value.trim());
}
chatInput.addEventListener("input", chatSize);
// Enter sends on a computer (Shift+Enter: new line); on a phone, the button
chatInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing && matchMedia("(hover: hover)").matches) {
    e.preventDefault();
    chatForm.requestSubmit();
  }
});
chatForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = chatInput.value.trim();
  if (!text || !chat) return;
  chatInput.value = "";
  chatSize();
  chatSendText(text);
  if (!matchMedia("(hover: hover)").matches) chatInput.focus(); // keep the keyboard open
});

// Shown at once ("Envoi…"), then replaced by the message saved. anime: { id, title, cover }
function chatSendText(text) {
  return chatSend({ body: text });
}

async function chatSend({ body, anime }) {
  const c = chat;
  const tmp = { tmp: true, id: "t" + Date.now(), sender: "me", body: body || null, created_at: new Date().toISOString() };
  if (anime) Object.assign(tmp, { anilist_id: anime.id, title: anime.title, cover: anime.cover, anime });
  c.msgs.push(tmp);
  renderChat(true);
  try {
    const rows = await SB.send([c.friend.id], { body, anime });
    c.msgs = c.msgs.filter((m) => m !== tmp);
    for (const r of rows) if (!c.msgs.some((m) => m.id === r.id)) c.msgs.push(r);
    c.msgs.sort((a, b) => (a.tmp ? Infinity : a.id) - (b.tmp ? Infinity : b.id));
  } catch (e) {
    tmp.failed = true;
    if (e.status === 403 || e.code === "42501") {
      alert(`${c.friend.name} n'est plus dans tes amis : impossible d'envoyer.`);
      c.msgs = c.msgs.filter((m) => m !== tmp);
    }
  }
  if (c === chat) {
    c.snap = "";
    renderChat(true);
  }
}

// ---- Recommending from the conversation: the 🍿 button ----

document.getElementById("chat-reco").addEventListener("click", () => chat && chatPickAnime());

// Chosen: sent with what is typed in the input, if anything
function chatPickAnime() {
  const friend = chat.friend;
  pickAnime({
    title: `Recommander à ${friend.name}`,
    sent: new Set(chat.msgs.filter((m) => m.sender !== friend.id && m.anilist_id).map((m) => m.anilist_id)),
    onPick: (anime) => {
      const body = chatInput.value.trim();
      chatInput.value = "";
      chatSize();
      chatSend({ body, anime });
    },
  });
}

// A window to choose an anime: search in the whole catalogue, or my series and "À voir" list.
// onPick({ id, title, cover }); sent: AniList ids marked "déjà envoyé"
async function pickAnime({ title: heading, sent = new Set(), onPick }) {
  const overlay = el("div", "ach-modal fr-modal");
  const box = el("div", "ach-modal-box pick-box");
  const close = () => overlay.remove();
  overlay.addEventListener("click", (e) => e.target === overlay && close());
  const x = el("button", "icon-btn ach-modal-close");
  x.title = "Fermer";
  x.append(lucide("x", 16));
  x.addEventListener("click", close);
  const title = el("div", "pick-title");
  title.textContent = heading;
  const label = el("label", "search pick-search");
  label.append(lucide("search", 15));
  const input = el("input");
  input.type = "search";
  input.placeholder = "Chercher un anime…";
  label.append(input);
  clearable(label);
  const list = el("div", "pick-list");
  box.append(x, title, label, list);
  overlay.append(box);
  document.body.append(overlay);
  if (matchMedia("(hover: hover)").matches) input.focus();

  // item: { title, cover (shown), sub, anime: { id, title, cover } or find: () => anime }
  const row = (it, i) => {
    const r = el("button", "pick-row");
    r.type = "button";
    r.style.setProperty("--i", i);
    const thumb = el("div", "pick-thumb");
    if (it.cover) thumb.style.backgroundImage = `url("${it.cover}")`;
    const info = el("div", "pick-info");
    const t = el("div", "pick-name");
    t.textContent = it.title;
    const sub = el("div", "pick-sub");
    sub.textContent = it.sub || "";
    info.append(t, sub);
    r.append(thumb, info);
    if (it.anime && sent.has(it.anime.id)) {
      const d = el("small", "pick-done");
      d.textContent = "déjà envoyé";
      r.append(d);
    }
    r.addEventListener("click", async () => {
      r.disabled = true;
      let anime = it.anime;
      try {
        anime ||= await it.find();
      } catch {}
      if (!anime) {
        r.disabled = false;
        return alert("Anime introuvable sur AniList : impossible de le recommander.");
      }
      close();
      onPick(anime);
    });
    return r;
  };
  const head = (text) => {
    const h = el("div", "pick-head");
    h.textContent = text;
    return h;
  };
  const fromAL = (m) => ({
    title: AL.title(m),
    cover: m.coverImage?.large,
    sub: [AL.FORMATS[m.format] || "", m.seasonYear || "", m.episodes ? m.episodes + " ép." : ""].filter(Boolean).join(" · "),
    anime: { id: m.id, title: AL.title(m), cover: m.coverImage?.large },
  });

  // Nothing typed: my series (most recent first) and my "À voir" list
  const suggestions = async () => {
    const [mine, later] = await Promise.all([VA.all(), WATCH.all()]);
    const items = [];
    const recent = mine.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 30);
    if (recent.length) items.push(head("Mes animes"));
    for (const a of recent)
      items.push({
        title: a.title,
        cover: a.cover?.startsWith("data:") ? a.cover : "", // voiranime's own image links are blocked
        sub: a.finished ? "Fini" : "En cours",
        find: async () => {
          const m = await AL.find(a.title);
          return m && { id: m.id, title: AL.title(m), cover: m.coverImage?.large };
        },
      });
    if (later.length) items.push(head("À voir"));
    for (const w of later) items.push({ title: w.t, cover: w.c, sub: w.y ? String(w.y) : "", anime: { id: w.id, title: w.t, cover: w.c } });
    return items;
  };
  const draw = (items) => {
    if (!items.length) return list.replaceChildren(empty("search", "Aucun anime trouvé."));
    let i = 0;
    list.replaceChildren(...items.map((it) => (it instanceof Node ? it : row(it, i++))));
  };

  let token = 0;
  const search = async () => {
    const q = input.value.trim();
    const mine = ++token;
    list.replaceChildren(friendsWait());
    try {
      const items = q ? (await AL.lookup(q)).items.map(fromAL) : await suggestions();
      if (mine === token) draw(items);
    } catch {
      if (mine === token) list.replaceChildren(empty("cloud-off", "Impossible de joindre AniList pour l'instant."));
    }
  };
  let wait;
  input.addEventListener("input", () => {
    clearTimeout(wait);
    wait = setTimeout(search, 350);
  });
  search();
}

document.getElementById("chat-remove").addEventListener("click", async () => {
  const f = chat?.friend;
  if (!f || !confirm(`Retirer ${f.name} de tes amis ? Vous ne pourrez plus vous écrire.`)) return;
  try {
    await SB.unlink(f.id);
    showFriends();
  } catch (e) {
    alert("Erreur : " + e.message);
  }
});

// ---- Recommending an anime: the "Recommander" button of a sheet ----

// item: { id (AniList), title, cover }, or an async function giving it (looked up on click)
// label false: the icon alone (a row already full)
function recommendButton(item, { label = true } = {}) {
  const b = el("button", "btn fr-reco-btn" + (label ? "" : " icon"));
  b.title = "Recommander à des amis";
  b.append(lucide("send", 14));
  if (label) b.append("Recommander");
  b.addEventListener("click", async () => {
    b.disabled = true;
    try {
      const it = typeof item === "function" ? await item() : item;
      if (!it) return alert("Anime introuvable sur AniList : impossible de le recommander.");
      await recommendDialog(it);
    } catch (e) {
      alert("Erreur : " + (e.message || e));
    } finally {
      b.disabled = false;
    }
  });
  return b;
}

async function recommendDialog(item) {
  const overlay = el("div", "ach-modal fr-modal");
  const box = el("div", "ach-modal-box fr-reco-box");
  const close = () => overlay.remove();
  overlay.addEventListener("click", (e) => e.target === overlay && close());
  const x = el("button", "icon-btn ach-modal-close");
  x.title = "Fermer";
  x.append(lucide("x", 16));
  x.addEventListener("click", close);

  const head = el("div", "fr-reco-head");
  const thumb = el("div", "quiz-thumb");
  if (item.cover) thumb.style.backgroundImage = `url("${item.cover}")`;
  const ht = el("div");
  const k = el("div", "quiz-count");
  k.textContent = "Recommander";
  const t = el("div", "quiz-row-title");
  t.textContent = item.title;
  ht.append(k, t);
  head.append(thumb, ht);
  const content = el("div", "fr-reco-content");
  content.append(friendsWait());
  box.append(x, head, content);
  overlay.append(box);
  document.body.append(overlay);

  const goFriends = (label) => {
    const b = el("button", "btn primary");
    b.append(lucide("users", 14), label);
    b.addEventListener("click", () => {
      close();
      showFriends();
    });
    return b;
  };
  const note = (text, ...nodes) => {
    const p = el("div", "invite-text");
    p.textContent = text;
    content.replaceChildren(p, ...nodes);
  };

  if (!(await SB.signedIn())) return note("Connecte-toi dans l'écran Amis pour recommander des animes à tes potes.", goFriends("Aller dans Amis"));
  let friends, sent;
  try {
    [friends, sent] = await Promise.all([SB.links(), SB.sentTo(item.id)]);
  } catch (e) {
    return note(e.kind === "network" ? "Pas de connexion. Réessaie dans un instant." : "Erreur : " + e.message);
  }
  friends = friends.filter((l) => l.status === "accepted").sort((a, b) => a.name.localeCompare(b.name));
  if (!friends.length) return note("Tu n'as pas encore d'amis sur VA Tracker. Partage ton code ami pour commencer !", goFriends("Ajouter des amis"));

  const picked = new Set();
  const list = el("div", "fr-pick");
  const send = el("button", "btn primary");
  const msg = el("textarea", "fr-msg-input");
  const count = el("div", "fr-count");
  const sync = () => {
    send.disabled = !picked.size;
    send.replaceChildren(lucide("send", 14), picked.size > 1 ? `Envoyer à ${picked.size} amis` : "Envoyer");
  };
  for (const f of friends) {
    const done = sent.has(f.id);
    const row = el("button", "fr-pick-row");
    row.type = "button";
    const name = el("span", "fr-name");
    name.textContent = f.name;
    row.append(avatarEl(f.name, 28, SB.photo(f)), name);
    if (done) {
      const d = el("small");
      d.textContent = "déjà envoyé";
      row.append(d);
    }
    const mark = el("span", "fr-pick-mark");
    mark.append(lucide("check", 13, 3));
    row.append(mark);
    row.addEventListener("click", () => {
      picked.has(f.id) ? picked.delete(f.id) : picked.add(f.id);
      row.classList.toggle("on", picked.has(f.id));
      sync();
    });
    list.append(row);
  }
  if (friends.length === 1) list.querySelector(".fr-pick-row").click(); // the only one: chosen
  msg.placeholder = "Un petit mot ? (facultatif)";
  msg.maxLength = 280;
  msg.rows = 2;
  msg.addEventListener("input", () => (count.textContent = msg.value.length > 200 ? `${msg.value.length} / 280` : ""));
  const err = el("div", "fr-msg");
  send.addEventListener("click", async () => {
    send.disabled = true;
    err.textContent = "";
    try {
      await SB.send([...picked], { body: msg.value.trim(), anime: item });
      const names = friends.filter((f) => picked.has(f.id)).map((f) => f.name);
      const ok = el("div", "fr-sent");
      ok.append(lucide("circle-check-big", 30));
      const txt = el("div");
      txt.textContent = `Envoyé à ${names.join(", ")} !`;
      ok.append(txt);
      content.replaceChildren(ok);
      navigator.vibrate?.(15);
      setTimeout(close, 1400);
    } catch (e) {
      sync();
      err.textContent = e.kind === "network" ? "Pas de connexion." : "Erreur : " + e.message;
    }
  });
  sync();
  content.replaceChildren(list, msg, count, err, send);
}


// Notification clicked (background.js): the popup opens on Amis, or on that conversation
async function openFriendsFrom(target) {
  if (target === true || !(await SB.signedIn())) return showFriends();
  try {
    const f = (await SB.links()).find((l) => l.id === target && l.status === "accepted");
    return f ? showChat(f) : showFriends();
  } catch {
    showFriends();
  }
}
chrome.storage.local.get("open:friends").then((o) => {
  if (!o["open:friends"]) return;
  chrome.storage.local.remove("open:friends");
  openFriendsFrom(o["open:friends"]);
});
