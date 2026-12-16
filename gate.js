// Welcome screen: signing in with Google is needed to use VA Tracker. One sign-in for
// everything (social.js SB.login): the account (friends, messages) and the Drive sync, with the
// same Google account. Shown over everything as long as there's no session; an update keeps the
// session, so nobody signed in sees it again. Loaded last (uses popup.js and friends.js helpers).

const GOOGLE_G =
  '<svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true">' +
  '<path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>' +
  '<path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>' +
  '<path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>' +
  '<path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>' +
  "</svg>";

let gateEl = null;

async function gateCheck() {
  if (await SB.signedIn()) return gateClose();
  if (!gateEl) gateOpen();
}

function gateClose() {
  if (!gateEl) return;
  gateEl.remove();
  gateEl = null;
  document.documentElement.classList.remove("gated");
  SB.me().then(profileShown).catch(() => {});
  showHome();
}

function gateOpen() {
  document.querySelectorAll(".ach-modal, .fr-modal").forEach((m) => m.remove());
  const gate = el("div", "gate");
  const box = el("div", "gate-box");
  const logo = el("img", "gate-logo");
  logo.src = "icons/icon128.png";
  logo.alt = "";
  const title = el("div", "gate-title");
  title.textContent = "VA Tracker";
  const sub = el("div", "gate-sub");
  sub.textContent = "Suis tes animes, reçois les nouveaux épisodes et partage-les avec tes potes.";
  const list = el("ul", "fr-points gate-points");
  for (const [icon, text] of [
    ["tv", "Ta progression retrouvée sur ton téléphone et tes ordinateurs"],
    ["send", "Discute avec tes amis et recommande-leur des animes"],
    ["lock", "Seuls tes amis voient ton profil. Ta progression reste privée."],
  ]) {
    const li = el("li");
    li.append(lucide(icon, 15), text);
    list.append(li);
  }
  const go = el("button", "gate-google");
  go.innerHTML = GOOGLE_G;
  go.append("Continuer avec Google");
  const msg = el("div", "fr-msg");
  const legal = el("div", "gate-legal");
  const link = el("a");
  link.href = "https://va-orga.github.io/VA-Tracker-releases/confidentialite.html";
  link.target = "_blank";
  link.textContent = "Confidentialité";
  legal.append("Un seul compte Google pour ton profil et la synchro de tes données. ", link);

  go.addEventListener("click", async () => {
    go.disabled = true;
    msg.textContent = "";
    // On a computer the popup closes when Google's window opens: background.js goes on, and
    // the next opening finds the session
    const r = await chrome.runtime.sendMessage({ va: "sb-login" }).catch((e) => ({ error: String(e.message || e) }));
    go.disabled = false;
    if (r && r.error) {
      if (!/cancel|closed|did not approve|n'a pas/i.test(r.error)) msg.textContent = "Connexion impossible : " + r.error;
      return;
    }
    gateCheck();
  });

  box.append(logo, title, sub, list, go, msg, legal);
  gate.append(box);
  document.body.append(gate);
  document.documentElement.classList.add("gated");
  gateEl = gate;
}

chrome.storage.onChanged.addListener((ch, area) => {
  if (area === "local" && SB.SESSION in ch) gateCheck();
});
gateCheck();
