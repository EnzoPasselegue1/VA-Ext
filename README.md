# VA Tracker

Extension Chrome perso qui garde le fil des épisodes d'anime regardés sur voiranime.cx.

## Installer sur un PC

```bash
git clone git@github.com:EnzoPasselegue1/VA-Ext.git
```

1. Ouvrir `chrome://extensions`
2. Activer le **Mode développeur** (en haut à droite)
3. **Charger l'extension non empaquetée** → choisir le dossier `VA-Ext`

La progression se synchronise entre les PC via le compte Google
(Chrome connecté + synchronisation des **Extensions** activée).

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

## Mettre à jour

```bash
cd VA-Ext && git pull
```

Puis cliquer sur ↻ de VA Tracker dans `chrome://extensions`.
