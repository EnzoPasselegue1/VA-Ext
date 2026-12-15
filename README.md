# VA Tracker

Extension Chrome et appli Android perso qui gardent le fil des épisodes d'anime regardés sur
voiranime.cx.

## Installer l'extension (pas à pas)

Marche sur **Google Chrome** et les navigateurs basés sur Chrome (Edge, Brave, Opera, Vivaldi),
sur ordinateur. Pas sur téléphone : Chrome Android n'accepte pas les extensions.

L'extension n'est pas sur le Chrome Web Store : on l'installe à partir de ses fichiers, en
« mode développeur ». C'est sans risque et ça prend 2 minutes.

### Étape 1 : récupérer les fichiers

**Option A, sans rien installer (le plus simple)**

1. En haut de cette page GitHub, cliquer sur le bouton vert **Code**, puis
   **Download ZIP**.
2. Ouvrir le dossier des téléchargements et **extraire** le fichier `VA-Ext-main.zip`
   (clic droit → *Extraire tout…* sous Windows, double-clic sur Mac).
3. Déplacer le dossier obtenu à un endroit où il restera, par exemple
   `Documents/VA-Ext`.
   ⚠️ Ne pas le supprimer ensuite : Chrome lit l'extension directement dans ce dossier.

**Option B, avec git** (plus pratique pour les mises à jour)

```bash
git clone https://github.com/EnzoPasselegue1/VA-Ext.git
```

### Étape 2 : ouvrir la page des extensions

Dans la barre d'adresse de Chrome, taper `chrome://extensions` puis Entrée.
(Edge : `edge://extensions`, Brave : `brave://extensions`, Opera : `opera://extensions`.)

### Étape 3 : activer le mode développeur

En haut à droite de la page, activer l'interrupteur **Mode développeur**. Une barre de
boutons apparaît en haut à gauche. Sous Edge, l'interrupteur est dans le menu de gauche.

### Étape 4 : charger l'extension

1. Cliquer sur **Charger l'extension non empaquetée**.
2. Choisir le dossier de l'extension, **celui qui contient le fichier `manifest.json`**, puis
   **Sélectionner le dossier**.
   Avec le ZIP, il y a parfois un dossier dans le dossier (`VA-Ext-main/VA-Ext-main`) : il
   faut prendre le second, celui où on voit `manifest.json`.
3. La carte **VA Tracker** apparaît dans la liste : c'est installé.

### Étape 5 : épingler l'icône

Cliquer sur l'icône 🧩 (puzzle) à droite de la barre d'adresse, puis sur l'épingle 📌 à côté
de **VA Tracker**. L'icône reste visible dans la barre : un clic ouvre la liste de tes animes.

### Étape 6 : c'est parti

1. Ouvrir la popup et cliquer **Continuer avec Google** : un seul compte pour ton profil,
   tes conversations et la synchro de ta progression.
2. Aller sur [voiranime.cx](https://voiranime.cx) et lancer un épisode : il est ajouté tout
   seul à la liste.
3. Pour être prévenu des sorties, s'abonner à des séries avec la 🔔 dans l'onglet
   **Calendrier**. Si aucune notification n'arrive, vérifier que les notifications de Chrome
   sont autorisées dans les réglages du système (Windows : Paramètres → Notifications).

**Sur plusieurs PC** : la progression, les abonnements et les succès se synchronisent via le
compte Google, si Chrome est connecté et que la synchronisation des **Extensions** est activée
(Paramètres → Vous et Google → Synchronisation). Il faut installer l'extension sur chaque PC.

### Pourquoi ces autorisations ?

À l'installation, Chrome indique que l'extension peut accéder aux données des sites :
- **voiranime.cx** : pour suivre les épisodes et vérifier les sorties en VOSTFR ;
- **tous les sites** : les lecteurs vidéo de voiranime changent souvent d'adresse. L'extension
  ne s'active que dans les lecteurs intégrés à voiranime.cx, et ne lit rien ailleurs.

La connexion Google sert au compte VA Tracker (profil, amis, messages, hébergés chez Supabase)
et à la synchro dans ton Google Drive. Ta progression n'est envoyée nulle part ailleurs que
dans ton Drive. Détails : [règles de confidentialité](https://enzopasselegue1.github.io/VA-Ext/confidentialite.html).

### Ça ne marche pas ?

- **« Le fichier manifeste est manquant ou illisible »** : le mauvais dossier a été choisi.
  Reprendre l'étape 4 en choisissant celui qui contient `manifest.json`.
- **L'extension a disparu ou affiche une erreur** : le dossier a été déplacé ou supprimé.
  Le remettre en place (ou le recharger depuis son nouvel endroit), puis cliquer sur ↻.
- **Rien ne se passe sur voiranime** : recharger la page de l'épisode (F5) après
  l'installation.
- **Message « Désactiver les extensions en mode développeur »** au démarrage de Chrome :
  normal pour une extension installée ainsi, cliquer sur la croix (ne pas désactiver).

## Passer l'opening / l'ending

Pendant la lecture, un bouton **Passer l'opening** (ou **l'ending**) apparaît sur la vidéo :
- au bon moment quand l'épisode est référencé sur [AniSkip](https://aniskip.com)
  (anime retrouvé via AniList) ;
- sinon, pendant les premières (ou dernières) minutes, un bouton **Début de l'opening** :
  clique quand le générique commence, puis sur **Fin de l'opening** (rouge) quand il se
  termine. Le bouton passe au vert : les temps sont gardés pour cet épisode et, si l'anime est
  identifié avec certitude, partagés sur AniSkip après 10 s. **Annuler** reste disponible
  jusque-là.

Dans la popup, chaque épisode vu affiche un badge **OP** / **ED** par générique connu
(vert : enregistré par toi, orange : trouvé sur AniSkip). Mal placé ? Clique sur le badge : il
passe en pointillés, et au prochain visionnage le lecteur te propose de le marquer à nouveau
(re-clic pour annuler). Pendant la lecture, **Refaire** à côté de « Passer l'opening » fait de
même tout de suite. Si l'ancien venait d'AniSkip, il reçoit un vote négatif quand le nouveau
est partagé.

Les lecteurs vidéo changent souvent de domaine : l'extension demande donc l'accès à tous les
sites, mais ne s'active que dans les lecteurs intégrés à voiranime.cx.

## Calendrier des sorties

L'onglet **Calendrier** de la popup (données [AniList](https://anilist.co)) :
- **À la une** : les nouvelles séries et nouvelles saisons qui démarrent cette semaine, puis
  celles des semaines suivantes ;
- **Mes sorties** : le planning de la semaine des séries suivies, jour par jour (‹ › pour
  changer de semaine) ;
- **Mes abonnements** : le prochain épisode de chaque série, et une recherche pour en ajouter.

On s'abonne avec la 🔔 (sur les affiches, dans la recherche, ou sur la fiche d'un anime en
cours de diffusion). Les abonnements sont synchronisés entre les PC.

**Et en France ?** Les heures d'AniList sont celles du Japon. Après chaque diffusion,
l'extension surveille la série sur voiranime : dès que l'épisode y est, notification
« Disponible en VOSTFR » et l'épisode passe en vert dans le calendrier. Elle retient le délai
habituel de chaque série pour afficher l'heure de VOSTFR estimée (« VOSTFR ~18:40 »). Les
plateformes légales connues (Crunchyroll, ADN, Netflix…) sont indiquées pour chaque série.

## Succès

Le bouton 🏆 de la popup ouvre la **vitrine des succès** : une pièce par objectif, qui tourne
en 3D, avec un objet d'un anime culte (chapeau de paille, Dragon Ball, carnet noir…). Plus le
rang est élevé, plus la pièce est travaillée : bronze et argent gravés, or émaillé, platine
étincelant, légendaire holographique. Les pièces verrouillées montrent leur silhouette ; clique
sur une pièce pour la voir en grand. Un nouveau succès arrive en **pièce mystère « ? »** qui
vibre : clique dessus pour la révéler. La révélation dépend de la rareté, façon tirage : la
lueur monte de couleur en couleur jusqu'au rang obtenu, et plus il est rare, plus la charge est
longue et l'explosion spectaculaire (poussière pour le bronze… feux d'artifice et aurore pour
la légendaire). Le bouton 🏆 s'agite
tant qu'il reste des pièces à découvrir, et les succès débloqués en marquant un générique
s'annoncent directement sur la vidéo.

## Conversations et profil

Le bouton ✈ (en bas sur l'appli) ouvre les **Conversations** :
- **Ajouter un ami** : 👤+ en haut affiche ton code ami (à partager) et le champ pour entrer
  celui d'un ami. Pas de recherche publique : on ne peut t'ajouter qu'avec ton code.
- **Discuter** : messages texte, et 🍿 pour recommander un anime (carte cliquable). Le bouton
  « Recommander » existe aussi sur la fiche de chaque anime. « Vu » s'affiche quand ton ami a
  lu ; appuie sur un de tes messages pour le supprimer.
- Les messages sont effacés automatiquement au bout de **12 mois**.

Le **Profil** (ta photo en haut de la popup, ou ⚙ Réglages sur l'appli) : photo (celle de
Google, ou une autre), pseudo, anime préféré, synchro Drive, déconnexion et suppression du
compte. Tes amis voient ta photo, ton pseudo et ton anime préféré, jamais ta progression.

## Synchro Google Drive

La connexion Google active aussi la synchro avec ton Drive : progression,
abonnements, succès et génériques marqués sont gardés dans un fichier caché de ton Drive
(invisible dans Drive, accessible seulement à VA Tracker). Il sert à retrouver tes données sur
un autre PC ou dans l'appli Android.

- La synchro se fait toute seule : à l'ouverture de la popup, 30 s après chaque changement et
  tous les quarts d'heure. Dans le **Profil**, le bouton indique la dernière synchro (clic :
  synchroniser maintenant). « Se déconnecter » arrête la synchro.
- Si tu as utilisé deux appareils entre deux synchros, tout est fusionné : épisodes vus des
  deux côtés, abonnements ajoutés ou retirés, compteurs de succès.
- Sur PC, la synchro utilise le compte Google connecté à Chrome : connecte-toi au compte VA
  Tracker avec le même pour que tout soit au même endroit. Sur l'appli, c'est automatiquement
  le compte choisi à la connexion.
- N'importe quel compte Google peut se connecter. Google peut afficher l'adresse du projet
  au lieu du nom « VA Tracker » sur son écran de connexion : c'est normal.

**Sauvegarde** : **Exporter** télécharge toutes les données de l'extension dans un fichier,
**Importer** les restaure.

## Appli Android

La même chose sur téléphone : la liste de tes animes, voiranime dans l'appli avec le bouton
**Passer l'opening**, le calendrier avec notifications de sortie, les succès, les conversations
avec tes amis, et la synchro Google Drive avec le PC. Android 11 ou plus récent.

### Installer l'appli

1. Récupérer le fichier **`VA-Tracker-x.y.z.apk`** (envoyé par un ami, ou dans les
   [Releases](https://github.com/EnzoPasselegue1/VA-Ext/releases) du dépôt) et l'ouvrir sur
   le téléphone (depuis Téléchargements ou la conversation).
2. Android demande d'**autoriser l'installation d'applis inconnues** pour l'appli qui ouvre
   le fichier (Chrome, Fichiers, WhatsApp…) : **Paramètres** → activer **Autoriser depuis
   cette source**, puis revenir en arrière.
3. **Installer**. Si Play Protect affiche « Application inconnue » ou propose une analyse :
   **Plus de détails** → **Installer quand même** (l'appli n'est pas sur le Play Store, c'est
   normal).
4. Ouvrir **VA Tracker** et accepter les **notifications** (pour les sorties d'épisodes).

### Utiliser l'appli

- **📺** en haut ouvre voiranime dans l'appli : les épisodes regardés s'ajoutent tout seuls,
  le bouton **Passer l'opening** apparaît sur la vidéo, les pubs pop-up sont bloquées.
- **Site bloqué par l'opérateur** : l'appli cherche elle-même l'adresse des sites chez Cloudflare
  (DNS chiffré), donc voiranime s'ouvre sans rien régler. Si ce n'est pas le cas : ⚙ Réglages →
  **voiranime ne s'ouvre pas ?**
- **Reprendre** : le dernier anime regardé, avec un bouton pour lancer l'épisode suivant.
- Au premier lancement : **Continuer avec Google** (une seule fois, les mises à jour gardent
  la connexion).
- Barre du bas : Ma liste, Explorer, Calendrier, Conversations, Récap. Les succès sont en
  haut (🏆).
- Gestes : tirer la liste vers le bas pour synchroniser, glisser un anime vers la droite
  (favori) ou vers la gauche (terminé).
- **⚙ Réglages** : Profil (photo, pseudo, anime préféré, synchro Drive, déconnexion),
  Exporter, Importer.

### Mettre à jour l'appli

Quand une nouvelle version sort, l'appli le signale toute seule : une fenêtre **« VA Tracker
x.y.z disponible »** à l'ouverture (et une notification, même appli fermée). **Télécharger**
récupère le fichier ; l'ouvrir et **Mettre à jour** : les données sont gardées.

On peut aussi installer un `.apk` à la main par-dessus. Il doit être signé avec la même clé
que la version installée (sinon Android refuse : il faudrait désinstaller, et perdre ce qui
n'est pas synchronisé sur Drive).

### Publier une mise à jour (propriétaire du dépôt)

1. Dans [`android/app/build.gradle`](android/app/build.gradle), augmenter `versionCode`
   (+1) et `versionName` (ex. `1.1.0` → `1.2.0`).
2. Compiler (voir plus bas) et renommer le fichier en **`VA-Tracker-<versionName>.apk`**
   (ex. `VA-Tracker-1.2.0.apk`) : c'est ce nom que l'appli cherche.
3. Sur GitHub : **Releases** → **Draft a new release** → tag `app-v1.2.0` → glisser le
   `.apk` dans les fichiers joints → écrire les nouveautés (affichées dans la fenêtre de
   l'appli) → **Publish release**. Ne pas cocher « pre-release ».

Les applis installées le voient dans le quart d'heure (à l'ouverture) ou dans les 6 heures
(notification en arrière-plan).

### Compiler l'appli soi-même

Le code est dans [`android/`](android/) : une application Java qui affiche les pages de
l'extension (les fichiers de la racine sont copiés dans l'appli à la compilation) et
remplace les fonctions de Chrome par celles d'Android (`android/app/src/main/assets/android/`).

```bash
cd android
echo "sdk.dir=$HOME/Android/Sdk" > local.properties
./gradlew assembleRelease        # → app/build/outputs/apk/release/app-release.apk
```

Il faut le SDK Android (plateforme 36) et Java 17. La clé de signature n'est pas dans le
dépôt : `~/Android/va-tracker/signing.properties` (`storeFile`, `storePassword`, `keyAlias`,
`keyPassword`) et le fichier `.jks` à côté. Une autre clé donne une appli qui ne peut pas
remplacer celle déjà installée, et dont la connexion Google ne marche qu'une fois son
empreinte SHA-1 ajoutée au projet Google (client OAuth Android, package `fr.vatracker.app`).

## Mettre à jour l'extension

- **Installée avec le ZIP** : retélécharger le ZIP (étape 1), remplacer le contenu du dossier
  par les nouveaux fichiers (au même endroit), puis cliquer sur ↻ de VA Tracker dans
  `chrome://extensions`. Les données sont conservées.
- **Installée avec git** :

  ```bash
  cd VA-Ext && git pull
  ```

  Puis cliquer sur ↻ de VA Tracker dans `chrome://extensions`.
