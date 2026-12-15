// "Profil": what my friends see of me (social.js): photo (the Google one, or one chosen here),
// pseudo, favourite anime. And the account: sign out, delete it. Opened from the Réglages on a
// phone (mobile.js), from the photo at the top on a computer. Uses the popup helpers and
// friends.js (avatarEl, favCard, pickAnime, friendsSignIn…).

const profileEl = document.getElementById("profile");
const profileBody = document.getElementById("profile-body");
const profileBtn = document.getElementById("open-profile");
let profileFrom = "home"; // screen the back button returns to
profileBtn.addEventListener("click", () => showProfile());
document.getElementById("profile-back").addEventListener("click", () =>
  profileFrom === "friends" ? showFriends() : showHome()
);

async function showProfile(from = "home") {
  profileFrom = from;
  screen(profileEl);
  window.scrollTo(0, 0);
  if (!(await SB.signedIn())) return profileBody.replaceChildren(friendsSignIn());
  profileBody.replaceChildren(friendsWait());
  try {
    const me = await SB.me();
    if (!me) throw new SBError("auth", "Profil introuvable");
    profileBody.replaceChildren(...profilePage(me));
    profileShown(me);
  } catch (e) {
    if (e.kind === "auth") {
      await SB.logout();
      return profileBody.replaceChildren(friendsSignIn("Ta session a expiré : reconnecte-toi."));
    }
    profileBody.replaceChildren(friendsError(e));
  }
}

function profilePage(me) {
  const out = [];

  // Photo
  const head = el("div", "pf-head");
  const pic = el("div", "pf-pic");
  pic.append(avatarEl(me.name, 104, SB.photo(me)));
  const file = el("input");
  file.type = "file";
  file.accept = "image/*";
  file.hidden = true;
  const change = el("button", "pf-pic-btn");
  change.title = "Changer de photo";
  change.append(lucide("camera", 16));
  change.addEventListener("click", () => file.click());
  pic.append(change, file);
  file.addEventListener("change", async () => {
    const f = file.files[0];
    file.value = "";
    if (!f) return;
    pic.classList.add("busy");
    try {
      await SB.uploadAvatar(await squareJpeg(f, 320));
      showProfile(profileFrom);
    } catch (e) {
      pic.classList.remove("busy");
      alert("Photo impossible à utiliser : " + (e.message || e));
    }
  });

  // Pseudo
  const name = el("div", "pf-name");
  const nameText = el("span");
  nameText.textContent = me.name;
  const edit = el("button", "icon-btn fr-edit");
  edit.title = "Changer de pseudo";
  edit.append(lucide("pencil", 14));
  edit.addEventListener("click", () => renameForm(name, me));
  name.append(nameText, edit);
  const photoNote = el("div", "pf-note");
  if (me.avatar_url) {
    const back = el("button", "pf-link");
    back.textContent = me.google_avatar ? "Reprendre ma photo Google" : "Retirer ma photo";
    back.addEventListener("click", async () => {
      back.disabled = true;
      try {
        await SB.removeAvatar();
        showProfile(profileFrom);
      } catch (e) {
        back.disabled = false;
        alert("Erreur : " + e.message);
      }
    });
    photoNote.append(back);
  } else photoNote.textContent = me.google_avatar ? "Photo de ton compte Google" : "Ajoute une photo avec l'appareil photo";
  head.append(pic, name, photoNote);
  out.push(head);

  // Favourite anime
  out.push(section("Mon anime préféré"));
  const pickFav = () =>
    pickAnime({
      title: "Mon anime préféré",
      onPick: async (a) => {
        try {
          await SB.updateProfile({ fav_anilist_id: a.id, fav_title: a.title.slice(0, 200), fav_cover: /^https:\/\/s\d\.anilist\.co\//.test(a.cover || "") ? a.cover : null });
          showProfile(profileFrom);
        } catch (e) {
          alert("Erreur : " + e.message);
        }
      },
    });
  if (me.fav_anilist_id) {
    const row = el("div", "pf-fav-row");
    const card = favCard(me, () => showMedia(me.fav_anilist_id, "home"));
    const side = el("div", "pf-fav-side");
    const changeFav = el("button", "btn fr-soft");
    changeFav.append(lucide("pencil", 13), "Changer");
    changeFav.addEventListener("click", pickFav);
    const remove = el("button", "icon-btn fr-no");
    remove.title = "Retirer";
    remove.append(lucide("x", 15, 2.5));
    remove.addEventListener("click", async () => {
      await SB.updateProfile({ fav_anilist_id: null, fav_title: null, fav_cover: null }).catch((e) => alert("Erreur : " + e.message));
      showProfile(profileFrom);
    });
    side.append(changeFav, remove);
    row.append(card, side);
    out.push(row);
  } else {
    const pick = el("button", "pf-fav-empty");
    pick.append(lucide("star", 18), "Choisir mon anime préféré");
    pick.addEventListener("click", pickFav);
    out.push(pick);
  }
  const seen = el("div", "pf-note left");
  seen.textContent = "Ta photo, ton pseudo et ton anime préféré sont visibles par tes amis.";
  out.push(seen);

  // Drive sync (popup.js renderCloud), turned on by the sign-in with the same account
  out.push(section("Synchro Google Drive"));
  const sync = el("div", "pf-sync");
  const syncNote = el("div", "pf-note left");
  syncNote.textContent = "Ta liste, tes abonnements et tes succès, sur tous tes appareils. VA Tracker n'utilise que son dossier caché sur ton Drive.";
  sync.append(cloudBox, syncNote);
  out.push(sync);

  out.push(accountRow());
  return out;
}

function renameForm(box, me) {
  const form = el("form", "fr-rename");
  const input = el("input");
  input.value = me.name;
  input.maxLength = 24;
  input.placeholder = "Ton pseudo";
  const ok = el("button", "icon-btn");
  ok.title = "Valider";
  ok.append(lucide("check", 15, 2.5));
  const cancel = el("button", "icon-btn");
  cancel.type = "button";
  cancel.title = "Annuler";
  cancel.append(lucide("x", 15));
  cancel.addEventListener("click", () => showProfile(profileFrom));
  form.append(input, ok, cancel);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = input.value.trim().replace(/\s+/g, " ");
    if (name.length < 2) return input.focus();
    ok.disabled = true;
    try {
      await SB.rename(name);
      showProfile(profileFrom);
    } catch (err) {
      ok.disabled = false;
      alert("Impossible de changer de pseudo : " + err.message);
    }
  });
  box.replaceWith(form);
  input.select();
}

function accountRow() {
  const row = el("div", "fr-account");
  const out = el("button", "ghost");
  out.append(lucide("log-out", 13), "Se déconnecter");
  out.addEventListener("click", async () => {
    if (!confirm("Se déconnecter ? La synchro Google Drive s'arrête aussi. Ta progression reste sur cet appareil.")) return;
    await SB.signOut();
    profileShown(null);
    showProfile(profileFrom);
  });
  const del = el("button", "ghost fr-delete");
  del.append(lucide("trash-2", 13), "Supprimer mon compte");
  del.addEventListener("click", async () => {
    if (!confirm("Supprimer ton compte VA Tracker ? Ton profil, tes amis et tes messages sont effacés pour de bon. Ta progression ne bouge pas (elle n'est pas sur ce compte).")) return;
    try {
      await SB.deleteAccount();
      await SB.signOut();
      profileShown(null);
      showProfile(profileFrom);
    } catch (e) {
      alert("Suppression impossible : " + e.message);
    }
  });
  row.append(out, del);
  return row;
}

// A photo as a square JPEG of size × size (the middle of it), small enough for the bucket
async function squareJpeg(file, size) {
  const bmp = await createImageBitmap(file).catch(() => {
    throw new Error("ce fichier n'est pas une image");
  });
  const side = Math.min(bmp.width, bmp.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  canvas.getContext("2d").drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, size, size);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("conversion impossible"))), "image/jpeg", 0.86));
}

// ---- My photo at the top (computer) and in the Réglages (phone) ----

// Everything showing my photo and name redraws when the profile changes
const profileViews = new Set();
let profileLast = null;
function profileShown(me) {
  profileLast = me;
  for (const draw of profileViews) draw(me);
}
// draw(me or null): now, and at each change
function onProfile(draw) {
  profileViews.add(draw);
  draw(profileLast);
}

// The button at the top of the popup: my photo, or a person icon when signed out
onProfile((me) => {
  profileBtn.replaceChildren(me ? avatarEl(me.name, 26, SB.photo(me)) : lucide("circle-user", 18));
  profileBtn.title = me ? `Mon profil · ${me.name}` : "Mon profil";
});
SB.signedIn().then(async (on) => profileShown(on ? await SB.me().catch(() => null) : null));
