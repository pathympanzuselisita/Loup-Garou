<p align="center"><img src="public/img/logo.png" alt="Le Loup de Brumeval" width="320"></p>

# 🐺 Le Loup de Brumeval

🎮 **Jouer en ligne : https://loups-de-brumeval.onrender.com**

Jeu de loups-garous multijoueur **en 3D** dans le navigateur : un village avec **une maison par joueur** (16 max)
disposées en cercle autour de la place du conseil et de son feu de camp, la forêt et la tanière des loups.
**Chat de proximité** (écrit) et **nuits chronométrées** : chaque rôle doit faire son action
avant la fin du temps.

## Lancer le jeu sur ton ordinateur

1. Installe **Node.js** (version 18 ou plus) : https://nodejs.org
2. Double-clique sur **`lancer.bat`** (Windows) ou lance `./lancer.sh` (Mac/Linux).
   - Ou à la main : `npm install` puis `npm start`
3. Ouvre **http://localhost:3000** dans ton navigateur (Chrome, Edge ou Firefox).

## Comptes et niveaux

Pour jouer, il faut un **compte** (pseudo + mot de passe). Les mots de passe sont stockés
hachés (scrypt), jamais en clair. Chaque partie rapporte de l'**XP** : +20 pour avoir joué,
+40 en cas de victoire de son camp, +10 si on est encore en vie à la fin. Il faut 100 XP pour
passer au niveau 2, puis 50 de plus à chaque niveau.

### Skins

Chaque niveau débloque des accessoires visibles par tous en jeu. On les choisit depuis
l'accueil (bouton **🎭 Skins**) ; le serveur refuse un skin pas encore débloqué.

| Niveau | Skin |
|---|---|
| 1 | 🙂 Classique |
| 2 | 👒 Chapeau de paille |
| 3 | 🧣 Bûcheron (bonnet + écharpe) |
| 4 | 🧥 Cape à capuche |
| 5 | 🪶 Chapeau à plume |
| 6 | 🌸 Couronne de fleurs |
| 8 | 🎩 Haut-de-forme et monocle |
| 10 | 👑 Couronne royale |
| 12 | 🦸 Super-héros (cape, masque, emblème) |
| 14 | 🤖 Armure high-tech (casque à visière lumineuse) |
| 15 | 🌕 Lune de sang (auréole rougeoyante) |
| 18 | 👀 Cartoon (gros yeux ronds, mèches) |
| 20 | 🔥 Guerrier à l'aura (cheveux en pointes, bandeau, aura d'énergie) |

La liste se trouve dans `accounts.js` (`SKINS`), les modèles 3D dans `public/scene3d.js`
(`buildSkin`). Les silhouettes anonymes (la nuit, de loin) ne montrent pas leur skin.

- **En local**, les comptes sont enregistrés dans `data/accounts.json`.
- **En ligne**, il faut une base PostgreSQL : renseigner sa connexion dans la variable
  d'environnement `DATABASE_URL` (par exemple une base gratuite Neon, https://neon.tech).
  Sans elle, sur Render, les comptes sont effacés à chaque redémarrage.
  Si la base est partagée avec un autre jeu, `DB_SCHEMA=loupgarou` range les tables du
  Loup dans leur propre schéma (aucun risque de mélanger les comptes).

## À la manette

Branchez (ou connectez en Bluetooth) une manette Xbox ou PlayStation, puis appuyez sur un bouton :
le jeu la détecte et affiche les bons symboles.

| Action | Xbox | PlayStation |
|---|---|---|
| Se déplacer | Stick gauche | Stick gauche |
| Tourner la caméra (ou regarder derrière le rideau) | Stick droit | Stick droit |
| Zoomer / dézoomer | LT / RT | L2 / R2 |
| Action (griffer, boîte aux lettres, potion, protéger, huiler…) | Ⓐ | ✕ |
| Retour / fermer / refermer le rideau | Ⓑ | ○ |
| Téléphone des amoureux | Ⓧ | □ |
| Panneau du jeu (voter, choisir une cible…) | Ⓨ ou Menu | △ ou Options |
| Se déplacer dans le panneau / les menus | Croix | Croix |
| Emotes 👍 👎 👉 🤚 (hors panneau) | Croix ↑ ↓ → ← | Croix ↑ ↓ → ← |
| Emote 🖕 | View | Create |
| Rideau gauche / droit (Petite Fille) | LB / RB | L1 / R1 |

## Chat vocal de proximité (micro)

Bouton **🎙️ Micro** en haut de l'écran de jeu (touche **M** pour couper / rouvrir le micro).
En partie, on entend les joueurs proches, **de plus en plus fort en s'approchant**. En **salle
d'attente**, au conseil (votes) et en fin de partie, **tout le monde s'entend à plein volume**. La nuit, le
village dort et **ne peut pas parler** ; seuls les **loups** parlent pendant leur tour, avec une
voix normale entre eux ; seule la Petite Fille, derrière son rideau, les entend avec une **voix déformée** (sans savoir qui parle). Les
**amoureux** au 📞 ne sont entendus que l'un par l'autre. Les **morts ne parlent plus aux vivants** :
ils **s'entendent entre eux au micro** (à plein volume, bouton « 👻 Morts ») et écrivent dans le
**chat des morts**, que seuls les morts lisent (ils entendent encore les vivants proches). Un **anneau vert** s'allume sous celui qui
parle. Le son passe directement d'un joueur à l'autre (WebRTC) ; le micro demande le **https**
(c'est le cas sur Render) ou `localhost`.

**Choisir son micro** : ⚙️ **Paramètres** (accueil ou en jeu) → menu **🎙️ Micro**. Le bouton
**🎤 Tester** fait bouger une barre quand on parle. Le choix est retenu, et en pleine partie le
nouveau micro remplace l'ancien sans couper l'appel (s'il est débranché, retour au micro par défaut).
**Bandeau des rôles** (en haut de l'écran pendant la partie) : une vignette par rôle de la
composition (loups en rouge, village en bleu, rôles solitaires en violet). Tant qu'un joueur de ce
rôle est en vie, la vignette est en couleur ; à sa mort, elle est **grisée et barrée de rouge** (avec
un flash rouge). Le nombre de vivants et de morts est affiché de chaque côté ; votre rôle a un contour
doré. Après le premier vote, l'Ange restant devient un Villageois dans le bandeau.

**À vous de jouer !** Quand c'est votre tour (rôle de nuit, vote, élection, Chasseur…), une
**grande bannière** s'affiche avec un petit son (et une vibration sur téléphone), puis devient une
pastille avec le temps restant tant que vous n'avez pas agi. Si l'onglet est en arrière-plan, son
titre devient « 🔔 À vous de jouer ! ».

**🎥 Caméra** (Paramètres) : **Suivie** (elle revient d'elle-même derrière le personnage) ou
**Libre** (elle reste où on la place). Dans les mêmes Paramètres : **🔊 Volume des voix** (général, de 0 à 200 %) et, en partie, un
réglage **par joueur** (curseur + bouton 🔊/🔇 pour le couper), retenu d'une partie à l'autre.

Entre certains réseaux (4G, box très fermées, écoles), la connexion directe est impossible : il faut
un **relais TURN**, par exemple l'offre gratuite de Metered (https://www.metered.ca/stun-turn).
Renseigner sur Render, dans *Environment* : `TURN_USER` et `TURN_PASS` (identifiants Metered), et
`TURN_URL` seulement pour un autre fournisseur. Au démarrage, le journal affiche
« Relais vocal (TURN) : activé ».

## Graphismes et petits ordinateurs

Dans **⚙️ Paramètres** (bouton de l'accueil, ou ⚙️ en haut de l'écran pendant la partie), la
**qualité graphique** se choisit : Auto (par défaut), Élevée, Moyenne ou Basse. Le choix est mémorisé.
En **Auto**, le jeu estime la puissance de l'ordinateur au démarrage, puis baisse lui-même la
qualité d'un cran dès qu'il tourne à moins de 30 images/s pendant quelques secondes (un message
le signale dans le chat). La qualité basse réduit la résolution, coupe les ombres, l'anticrénelage,
les lumières des lanternes et le décor lointain : le jeu reste jouable sur un petit portable.

## Sur téléphone

Le jeu se joue sur téléphone et tablette **en mode paysage** (en portrait, un message demande de
tourner l'écran ; sur Android, le jeu passe en plein écran au premier appui). Commandes :
**joystick** en bas à gauche pour se déplacer, **glisser** sur l'écran pour tourner la caméra,
**pincer** pour zoomer, **bouton d'action** en bas à droite (griffer, ouvrir une boîte aux lettres,
protéger, huiler, rideau de la Petite Fille…), 📋 pour le panneau, 💬 pour écrire, 😀 pour les emotes,
📞 pour le téléphone des amoureux. Mode développeur : 5 appuis rapides sur le logo de l'accueil.

**Plein écran** : bouton **⛶ Jouer en plein écran** sur l'accueil et bouton **⛶** en haut de l'écran
de jeu (🗗 pour en sortir). Sur Android et iPad, le jeu passe aussi en plein écran au premier appui.
Sur **iPhone**, Safari n'autorise pas le plein écran pour un site : le bouton explique comment
l'ajouter à l'écran d'accueil (Partager → « Sur l'écran d'accueil »). Lancé depuis cette icône, le
jeu s'ouvre sans barre d'adresse, en paysage (`public/manifest.webmanifest`). Android peut aussi
l'installer ainsi (menu ⋮ → « Ajouter à l'écran d'accueil »).

## Emotes

Chaque personnage a deux **mains volantes**. Touches **1 à 5** (ou la barre en bas de l'écran) :
👍 pouce vers le haut · 👎 pouce vers le bas · 👉 pointer du doigt · 🖕 doigt d'honneur · 🤚 « bof ».
Les joueurs qui vous voient voient le geste (la nuit, seuls les loups pendant leur tour peuvent en faire).

## Mode développeur

**Ctrl + Maj + D** (une fois connecté) ouvre le mode développeur, protégé par un **code secret** :
partie de test seul avec 2 à 15 **bots** qui jouent tous les rôles (déplacements, griffures,
boîtes aux lettres, votes, chat, emotes). On peut choisir son rôle et la durée des tours.
Les parties de test ne rapportent pas d'XP.

- **En local**, le code par défaut est `brumeval-dev`.
- **En ligne**, définir la variable d'environnement `DEV_CODE` (sur Render : *Environment*) avec
  un code que vous seul connaissez. Sans elle, le mode développeur est désactivé.

## Salons

Sur l'écran d'accueil : **« Créer une partie »** ouvre un nouveau salon avec un **code de 4 lettres**
(ex. `XACX`). Partage ce code, ou le lien du bouton **« 🔑 Salon · Copier le lien »**
(`…?salon=XACX`), à tes amis : ils entrent le code et cliquent sur **« Rejoindre »**.
Chaque salon a son propre village et sa propre partie (16 joueurs max par partie).
Un salon vide est fermé automatiquement au bout de 10 minutes.

## Faire jouer tes amis

- **Même Wi-Fi / même réseau** : le serveur affiche une adresse du type `http://192.168.x.x:3000`
  que tes amis ouvrent dans leur navigateur.
- **Par Internet** : héberge le jeu en ligne (par exemple sur Render), ou utilise un tunnel comme
  `ngrok http 3000` (https://ngrok.com) et partage l'adresse obtenue.

Pour tester seul, ouvre plusieurs onglets **en navigation privée** (chaque onglet = un joueur).

## Règles

- **Commandes** : ZQSD / WASD / flèches pour bouger (par rapport à la caméra), **glisser la souris**
  pour tourner la caméra, **molette** pour zoomer, **Entrée** pour écrire.
- **Caméra à la 3e personne** : elle suit le personnage de dos. On peut la tourner librement (souris,
  doigt ou stick droit) ; dès qu'on lâche, elle revient d'elle-même derrière le personnage.
- Chaque joueur a **sa maison** (son nom est affiché au-dessus). La nuit, on y est enfermé et on
  voit l'intérieur par le dessus ; au matin, on ressort devant sa porte.
- **Chat de proximité** : seuls les joueurs dans ton cercle pointillé lisent tes messages.
- **Nuit** : chaque joueur rentre dans sa maison. Les villageois y dorment : ils ne voient rien
  et ne peuvent pas parler. Les loups sortent discrètement de chez eux, rôdent dans le village et
  se parlent entre eux.
- **Petite Fille** : la nuit, **Q** ou **D** entrouvre le rideau de sa fenêtre gauche ou droite
  (**E** pour refermer). Elle regarde alors dehors **à la première personne**, par une fente
  étroite, en bougeant la souris, et lit ce que disent les loups proches. Aucune lumière ne sort de la
  maison : seul le mouvement du rideau peut la trahir. Un loup n'est qu'une
  **silhouette au pseudo flouté** (de fausses lettres) et elle entend sa **voix déformée** : à elle de deviner qui c'est. Mais les loups voient le rideau
  s'entrouvrir, et s'ils restent trop près trop longtemps, la meute découvre qui elle est.
- Chaque maison a deux fenêtres à rideaux et une **boîte aux lettres** avec le nom de l'habitant.
- **La nuit se joue en tours** : Cupidon (1ʳᵉ nuit), puis la Voyante, puis les Loups-Garous, puis
  la Sorcière. Chaque rôle a **30 secondes** (réglable) ; son tour se termine **dès que l'action
  est faite**. Action non faite = action perdue.
- **Loups-Garous** : au début de leur tour, ils se retrouvent **directement dehors, devant leur porte**
  (comme la Voyante, la Sorcière, le Garde, l'Assassin et le Pyromane pendant le leur), puis vont **griffer la maison** de leur victime
  (touche **E**, tout près de la maison). Si toute la meute griffe la même maison, le choix est
  fait aussitôt ; si personne ne griffe, personne ne meurt. Ils peuvent aussi griffer la maison
  d'un **autre loup**, ou **leur propre maison** : la meute peut se dévorer elle-même. Les loups ne voient pas la Voyante.
- **Jour** : tout le monde se déplace et débat. Si plus de la moitié clique « Passer au vote »,
  le vote commence plus tôt.
- **Partie de test avec des amis** : dans le mode développeur, choisir « Attendre mes amis » ;
  le salon s'ouvre avec les bots, vos amis le rejoignent avec le code, vous pouvez ajouter ou
  retirer des bots, puis vous lancez la partie.
- **Vote — le conseil du village** : tous les vivants sont réunis en cercle autour du feu, au centre
  de la place, et **ne peuvent pas quitter le cercle** jusqu'à la fin du vote. Tout le cercle
  s'entend. On vote en **cliquant sur un joueur** (ou dans la liste) — on peut **voter contre soi-même**, ou cliquer **🚫 Pas de vote** pour s'abstenir ; le nombre de voix s'affiche
  au-dessus des têtes. En cas d'égalité, personne n'est éliminé.
- **Morts** : deviennent des fantômes, voient tous les rôles, entendent les vivants proches
  et ne parlent qu'aux autres fantômes (chat des morts et micro entre morts).

| Rôle | Pouvoir |
|---|---|
| 🐺 Loup-Garou | Griffe chaque nuit la maison de sa victime |
| 🧑‍🌾 Villageois | Aucun, mais vote le jour |
| 🎖️ Maire | Élu par le village au conseil du **premier jour** : son élection est toujours le **premier vote de la journée**, même si tout le monde passe le débat. En cas d'égalité lors d'un vote, **sa voix compte double**. S'il meurt, **il désigne lui-même son successeur** (sinon tirage au sort) |
| 🛡️ Garde | Chaque nuit, protège un joueur (E devant sa maison, lui-même compris) contre les loups, l'Assassin et le feu ; jamais la même personne deux nuits d'affilée |
| 🗡️ Assassin | **Joue seul.** Poignarde un joueur chaque nuit (la Sorcière ne peut pas le sauver, le Garde si). Les loups ne peuvent pas le tuer ; le vote, si. Gagne s'il est le dernier survivant |
| 🔥 Pyromane | **Joue seul.** Huile 1 ou 2 maisons par nuit ; une seule fois par partie, allume son briquet : tous les huilés brûlent à l'aube. Les joueurs huilés l'apprennent au réveil (message, tache d'huile devant leur maison, alerte dans le panneau). Gagne s'il est le dernier survivant |
| 😇 Ange | Doit se faire **éliminer au premier vote** du village : il gagne alors **seul** et la partie s'arrête. S'il survit à ce premier vote (ou si personne n'est éliminé), il devient un **simple Villageois** |
| 🔮 Voyante | La nuit, sort de chez elle et ouvre la boîte aux lettres d'une maison (E) pour lire le rôle de l'habitant, puis rentre dormir. Les rôles découverts restent affichés pour elle |
| 🧪 Sorcière | Pendant son tour, sort chercher la maison griffée par les loups (E) — si c'est sa propre maison, elle est prévenue et peut se sauver sans sortir : potion de vie pour sauver la victime, ou potion de mort chez quelqu'un d'autre (qui meurt en plus), ou rien. Une action par nuit |
| 🏹 Chasseur | En mourant, abat un joueur. Il tire à l'aveugle : tant qu'il n'a pas tiré, il ne voit pas les rôles comme un fantôme (pareil pour le maire qui désigne son successeur) |
| 💘 Cupidon | Lie deux amoureux la 1ʳᵉ nuit. Les amoureux ont un **téléphone** (touche T) pour se parler en secret la nuit, au micro ou par écrit (eux seuls entendent et lisent) ; au matin, le village apprend que « les amoureux se sont appelés » |
| 👧 Petite Fille | Entrouvre sa porte (E) la nuit pour espionner les loups dans un cône étroit — risque d'être repérée (les loups apprennent alors qui elle est, mais elle peut continuer à espionner) |

**Victoire** : le village gagne quand tous les loups sont morts ; les loups quand il ne reste
qu'eux ; un couple d'amoureux s'il est seul survivant.

L'hôte (👑, premier connecté) règle le nombre de loups, les rôles et les chronos, et peut
écourter une phase avec le bouton « Terminer cette phase ».

## Créer un serveur sur Render

Le dépôt contient un fichier `render.yaml` : sur https://dashboard.render.com, **New → Blueprint**,
choisir ce dépôt, puis renseigner `DATABASE_URL` (base des comptes) et `DEV_CODE` (code du mode
développeur) quand Render les demande.

## Options

Le rendu 3D utilise Three.js (inclus, fonctionne sans Internet). Une carte graphique récente
est conseillée ; sur un vieux PC, réduisez la taille de la fenêtre si c'est lent.

Port modifiable : `PORT=4000 npm start`

## Profil PGU (Play Games Universe)

Les comptes se créent sur le launcher **PGU** : un seul profil pour tous les jeux.
Le launcher ouvre le jeu avec un badge signé (`#pgu=…`) ; le serveur le vérifie (`pgu.js`, clé publique
du launcher sur `/api/public-key`) puis connecte le joueur à son compte, créé au premier passage avec le pseudo PGU.
Le pseudo suit les changements faits sur PGU. Le panneau « 👥 Amis PGU » montre les amis connectés et leur salon
(Rejoindre / Inviter). « Supprimer mon compte » efface le compte du jeu (confirmation : retaper son pseudo).

- Variable d'environnement facultative : `PGU_URL` (adresse du launcher, par défaut `https://playgamesuniverse.netlify.app`).
- Les anciens événements `register` et `login` sont désactivés.
