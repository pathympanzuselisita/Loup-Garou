'use strict';
// =====================================================================
//  Le Loup de Brumeval — jeu de loups-garous multijoueur
//  avec actions de nuit chronométrées
// =====================================================================
const express = require('express');
const http = require('http');
const path = require('path');
const os = require('os');
const { Server } = require('socket.io');
const { openAccounts, SKINS, skinOk } = require('./accounts');
const pgu = require('./pgu');
const crypto = require('crypto');
const devFails = new Map();
let accounts = null; // ouvert au démarrage

const PORT = +process.env.PORT || 3000;

// ---------------------------------------------------------------- monde
const WORLD = { w: 2400, h: 1800 };
const CENTER = { x: 1200, y: 900 };
const DEN = { x: 330, y: 280 };          // tanière des loups
const VILLAGE_RADIUS = 620;               // rayon du cercle de maisons
const HOUSE_COUNT = 16;                  // maisons du village (= joueurs max)
const HOUSE_RING = { rx: VILLAGE_RADIUS, ry: VILLAGE_RADIUS };
// maisons disposées en cercle (une par joueur), porte tournée vers la place
// rayon du village : resserré quand il y a peu de joueurs (au moins ~200 px entre deux maisons)
const villageRadius = n => Math.round(Math.max(380, Math.min(VILLAGE_RADIUS, n > 1 ? 110 / Math.sin(Math.PI / n) : 380)));
function layoutHouses(n) {
  n = Math.max(1, Math.min(HOUSE_COUNT, n | 0));
  const R = villageRadius(n);
  return Array.from({ length: n }, (_, i) => {
    const a = -Math.PI / 2 + i * 2 * Math.PI / n;
    const x = Math.round(CENTER.x + Math.cos(a) * R), y = Math.round(CENTER.y + Math.sin(a) * R);
    return { i, x, y, face: Math.atan2(CENTER.y - y, CENTER.x - x) };
  });
}
const COUNCIL_RADIUS = 150;              // cercle du conseil (vote) sur la place
// chaque joueur a sa place dans le cercle, du côté de sa maison
const seatOf = h => { const a = Math.atan2(h.y - CENTER.y, h.x - CENTER.x); return { x: CENTER.x + Math.cos(a) * COUNCIL_RADIUS, y: CENTER.y + Math.sin(a) * COUNCIL_RADIUS }; };
const doorstep = (h, d = 80) => ({ x: h.x + Math.cos(h.face) * d, y: h.y + Math.sin(h.face) * d });
const HEAR_RADIUS = 420;                 // portée du chat de proximité (px)
const PEEK_RANGE = 520;                  // portée de vue de la Petite Fille
const PEEK_HALF_ANGLE = 0.33;            // demi-angle du cône (rad, ~19°)
const AJAR_SEEN = 340;                   // un loup à cette distance voit la porte entrouverte
const DETECT_RADIUS = 230;               // un loup à cette distance la repère peu à peu
const DETECT_TIME = 2;                   // secondes cumulées pour être repérée

const ROLE_INFO = {
  loup:       { name: 'Loup-Garou', team: 'loups', icon: '🐺',
                desc: "Quand c'est votre tour la nuit (30 s), sortez de votre maison et allez griffer la maison de votre victime (touche E, tout près de la maison). Si toute la meute griffe la même maison, le choix est fait tout de suite ; si personne ne griffe, personne ne meurt. Méfiez-vous de la Petite Fille : un rideau qui s'entrouvre trahit sa présence !" },
  villageois: { name: 'Villageois', team: 'village', icon: '🧑‍🌾',
                desc: "Vous n'avez aucun pouvoir, mais votre voix compte : discutez, démasquez les loups et votez pour les éliminer." },
  voyante:    { name: 'Voyante', team: 'village', icon: '🔮',
                desc: "Quand c'est votre tour la nuit (30 s), sortez de chez vous et ouvrez la boîte aux lettres d'une maison (touche E) : vous y lisez le rôle de son habitant. Ensuite vous rentrez dormir. Les joueurs démasqués gardent leur nom et leur rôle affichés au-dessus de leur tête pour vous. Les loups dorment pendant votre tour." },
  sorciere:   { name: 'Sorcière', team: 'village', icon: '🧪',
                desc: "Vous avez une potion de vie (sauver la victime des loups) et une potion de mort (tuer quelqu'un). Chacune ne sert qu'une fois dans la partie." },
  chasseur:   { name: 'Chasseur', team: 'village', icon: '🏹',
                desc: "Si vous mourez, vous avez quelques secondes pour tirer une dernière balle et emporter quelqu'un avec vous." },
  cupidon:    { name: 'Cupidon', team: 'village', icon: '💘',
                desc: "La première nuit, désignez deux amoureux. Si l'un meurt, l'autre meurt de chagrin. Si ce sont les deux derniers survivants, ils gagnent ensemble." },
  petitefille:{ name: 'Petite Fille', team: 'village', icon: '👧',
                desc: "La nuit, entrouvrez le rideau d'une de vos deux fenêtres (Q = gauche, D = droite, E = refermer) : vous voyez à la première personne, par une fente étroite, et lisez ce que disent les loups proches. Bougez la souris pour regarder. Vous ne reconnaissez un loup que s'il passe tout près. Attention : les loups voient les rideaux bouger, et s'ils restent trop près, ils vous repèrent !" },
  garde:      { name: 'Garde', team: 'village', icon: '🛡️',
                desc: "Quand c'est votre tour la nuit, sortez et allez devant la maison du joueur à protéger (touche E, vous pouvez vous protéger vous-même). Cette nuit, personne ne pourra le tuer (ni les loups, ni l'Assassin, ni le feu du Pyromane) — seule la potion de mort passe. Jamais la même personne deux nuits d'affilée." },
  assassin:   { name: 'Assassin', team: 'solo', icon: '🗡️',
                desc: "Vous jouez seul. Chaque nuit, sortez et allez poignarder l'habitant d'une maison (touche E). La Sorcière ne peut pas sauver vos victimes, mais le Garde peut les protéger. Les loups-garous ne peuvent pas vous tuer ; le village, lui, peut vous éliminer au vote. Vous gagnez si vous êtes le dernier survivant." },
  pyromane:   { name: 'Pyromane', team: 'solo', icon: '🔥',
                desc: "Vous jouez seul. Chaque nuit, sortez et huilez la maison d'un ou deux joueurs (touche E). Quand vous le voulez, allumez votre briquet : toutes les personnes huilées encore en vie brûlent à l'aube. Vous ne pouvez allumer le briquet qu'une seule fois par partie. Vous gagnez si vous êtes le dernier survivant." },
  ange:       { name: 'Ange', team: 'village', icon: '😇',
                desc: "Votre but : vous faire éliminer au PREMIER vote du village. Si vous y arrivez, vous gagnez seul et la partie s'arrête ! Sinon, après ce premier vote, vous devenez un simple Villageois et jouez avec le village." },
  spectateur: { name: 'Spectateur', team: '-', icon: '👻',
                desc: "Vous êtes arrivé en cours de partie : vous regardez en fantôme." },
};
const SPECIAL_ROLES = ['voyante', 'sorciere', 'chasseur', 'cupidon', 'petitefille', 'garde', 'assassin', 'pyromane', 'ange'];
const SOLO_ROLES = ['assassin', 'pyromane'];
const EMOTES = ['up', 'down', 'point', 'middle', 'maybe'];
// mode développeur : code secret (variable d'environnement DEV_CODE).
// En local (hors Render), un code par défaut est utilisé s'il n'est pas défini.
const DEV_CODE = process.env.DEV_CODE || (process.env.RENDER ? '' : 'brumeval-dev');
const COLORS = ['#e6194b', '#3cb44b', '#ffe119', '#4363d8', '#f58231', '#911eb4', '#46f0f0', '#f032e6',
  '#bcf60c', '#fabebe', '#008080', '#e6beff', '#9a6324', '#fffac8', '#aaffc3', '#ffd8b1', '#808000', '#ffffff'];

// --------------------------------------------------------------- serveur
const app = express();
app.use(express.static(path.join(__dirname, 'public')));
app.get('/api/pgu', (req, res) => res.json({ url: pgu.PGU_URL, game: pgu.GAME }));
app.use('/vendor/three', express.static(path.join(__dirname, 'node_modules', 'three', 'build')));
// tolérance plus longue : un navigateur très occupé (3D, vocal, onglet en arrière-plan)
// ne doit pas être déconnecté pour un « ping » en retard
const io = new Server({ maxHttpBufferSize: 2e5, pingInterval: 25000, pingTimeout: 60000 });
// chat vocal (WebRTC, de joueur à joueur) : STUN public + relais TURN facultatif pour les réseaux fermés (4G, box…)
// Relais Metered : renseigner TURN_USER et TURN_PASS (TURN_URL seulement pour un autre fournisseur)
const ICE_SERVERS = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
const METERED_URLS = ['turn:global.relay.metered.ca:80', 'turn:global.relay.metered.ca:80?transport=tcp',
  'turn:global.relay.metered.ca:443', 'turns:global.relay.metered.ca:443?transport=tcp'];
if (process.env.TURN_USER && process.env.TURN_PASS) {
  const urls = process.env.TURN_URL ? process.env.TURN_URL.split(',').map(u => u.trim()).filter(Boolean) : METERED_URLS;
  ICE_SERVERS.push({ urls, username: process.env.TURN_USER.trim(), credential: process.env.TURN_PASS.trim() });
}
const httpServer = http.createServer(app);
io.attach(httpServer);

// =====================================================================
//  SALONS : chaque salon (code à 4 lettres) a son propre village et sa partie.
//  Tout le code ci-dessous jusqu'à « fin du salon » est propre à un salon.
// =====================================================================
const rooms = new Map();
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // sans I ni O (confusion avec 1 et 0)
function newCode() {
  let c;
  do { c = Array.from({ length: 4 }, () => CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)]).join(''); } while (rooms.has(c));
  return c;
}

function createRoom(code) {
let lastActive = Date.now();
// ----------------------------------------------------------------- état
const game = {
  houses: layoutHouses(1),
  lastGuarded: null, oiled: [], lit: false,
  phase: 'lobby', // lobby | night | witch | hunter | day | vote | end
  players: new Map(),
  hostId: null,
  settings: {
    wolves: 0, // 0 = automatique
    roles: { voyante: true, sorciere: true, chasseur: true, cupidon: false, petitefille: true, garde: false, assassin: false, pyromane: false },
    timers: { night: 30, witch: 30, day: 150, vote: 45, hunter: 30 }, // night = durée du tour de chaque rôle
  },
  day: 0,
  timer: null, timerFn: null, timerEnd: 0,
  night: null,
  potions: { life: true, death: true },
  lovers: null,
  votes: {},
  readyVote: new Set(),
  hunter: null,
  hunterQueue: [],
  winner: null,
};

const rnd = (a, b) => a + Math.random() * (b - a);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const all = () => [...game.players.values()];
const alive = () => all().filter(p => p.alive);
const get = id => game.players.get(id);
const isWolf = p => p && p.role === 'loup';
const isNight = () => game.phase === 'night' || game.phase === 'witch';
const isGirl = p => p && p.role === 'petitefille';
const step = () => (game.phase === 'night' && game.night ? game.night.step : null); // rôle dont c'est le tour
const peeking = p => isGirl(p) && p.alive && step() === 'loups' && p.peek && p.peek.open;
// position (px) des deux fenêtres de façade : [0] gauche, [1] droite (vues de l'intérieur)
const WIN_LOCAL = [35, -35], FRONT = 46;
function windowPos(h, win) {
  const lx = WIN_LOCAL[win] ?? 0, sf = Math.sin(h.face), cf = Math.cos(h.face);
  return { x: h.x + lx * sf + FRONT * cf, y: h.y - lx * cf + FRONT * sf };
}
function inCone(girl, t) {
  const o = girl.house ? windowPos(girl.house, girl.peek.win) : girl; // on regarde depuis la fenêtre
  const dx = t.x - o.x, dy = t.y - o.y, d = Math.hypot(dx, dy);
  if (d > PEEK_RANGE) return false;
  if (d < 40) return true;
  let da = Math.atan2(dy, dx) - girl.peek.angle;
  da = Math.atan2(Math.sin(da), Math.cos(da));
  return Math.abs(da) <= PEEK_HALF_ANGLE;
}
// boîte aux lettres devant chaque maison (même position que dans le rendu 3D)
function mailboxPos(h) {
  const lx = 50, lz = 72, sf = Math.sin(h.face), cf = Math.cos(h.face);
  return { x: h.x + lx * sf + lz * cf, y: h.y - lx * cf + lz * sf };
}
const MAILBOX_REACH = 70;
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const roleName = r => (ROLE_INFO[r] ? ROLE_INFO[r].icon + ' ' + ROLE_INFO[r].name : '?');

// ------------------------------------------------------- règles d'écoute
// Peut-on entendre/lire « speaker » quand on est « listener » ?
function canHear(listener, speaker) {
  if (listener.id === speaker.id) return false;
  if (game.phase === 'lobby' || game.phase === 'end') return true;
  const near = dist(listener, speaker) <= HEAR_RADIUS;
  // téléphone des amoureux : seule l'autre moitié du couple entend, personne d'autre
  if (onPhone(speaker)) return listener.id === speaker.lover;
  if (!speaker.alive) return ghostSight(listener) && !pendingDecision(speaker); // les fantômes ne parlent qu'aux fantômes
  if (!listener.alive) return near;                     // les fantômes entendent les vivants proches
  if (isNight()) {
    return isWolf(speaker) && step() === 'loups' && near && (isWolf(listener) || peeking(listener)); // la nuit, seuls les loups parlent (et la Petite Fille écoute)
  }
  if (game.phase === 'vote' || game.phase === 'mayor') return true; // au conseil, tout le cercle s'entend
  return near;
}
// Peut-on voir « target » sur la carte ?
function canSee(viewer, target) {
  if (viewer.id === target.id) return true;
  if (game.phase === 'lobby' || game.phase === 'end') return true;
  if (!viewer.alive) return true;
  if (!target.alive) return false;
  if (isNight()) {
    if (isWolf(viewer)) return isWolf(target); // les loups ne voient que la meute (pas la Voyante)
    if (peeking(viewer)) return isWolf(target) && inCone(viewer, target);
    return false; // les villageois dorment chez eux
  }
  return true;
}
// la Voyante peut sortir la nuit pour ouvrir UNE boîte aux lettres
const seerRoaming = p => step() === 'voyante' && p.alive && p.role === 'voyante' && !game.night.seerDone;
// la Sorcière sort pendant son tour pour trouver la maison griffée
const witchRoaming = p => game.phase === 'witch' && p.alive && p.role === 'sorciere' && game.night && !game.night.witchDone;
// amoureux : téléphone la nuit
const onPhone = p => isNight() && p.alive && p.lover && game.night && game.night.call && get(p.lover)?.alive;
// Garde, Assassin, Pyromane : sortent pendant leur tour tant qu'ils n'ont pas agi
const roleRoaming = p => p.alive && ['garde', 'assassin', 'pyromane'].includes(p.role) && step() === p.role && !game.night.done[p.role];
function canMove(p) {
  if (game.phase === 'lobby' || game.phase === 'end' || !p.alive) return true;
  if (isNight()) return (isWolf(p) && step() === 'loups') || seerRoaming(p) || witchRoaming(p) || roleRoaming(p);
  if (game.phase === 'vote' || game.phase === 'mayor') return false; // on ne quitte pas le cercle du conseil
  return true;
}

// --------------------------------------------------------------- timers
function setTimer(sec, fn) {
  clearTimeout(game.timer);
  game.timerEnd = Date.now() + sec * 1000;
  game.timerFn = fn;
  game.timer = setTimeout(() => { game.timerFn = null; fn(); }, sec * 1000);
}
function clearTimer() { clearTimeout(game.timer); game.timer = null; game.timerFn = null; game.timerEnd = 0; }

// ----------------------------------------------------------- messages
function sys(text, kind = 'info', to = null) {
  const msg = { text, kind };
  if (to) { const p = get(to); if (p && p.connected) io.to(p.socketId).emit('sys', msg); }
  else io.to(code).emit('sys', msg);
}
function announce(title, text, to = null) {
  const msg = { title, text };
  if (to) { const p = get(to); if (p && p.connected) io.to(p.socketId).emit('announce', msg); }
  else io.to(code).emit('announce', msg);
}
function teleport(p, x, y, look = null) {
  p.x = x; p.y = y;
  if (p.connected) io.to(p.socketId).emit('teleport', { x, y, look });
}

// ------------------------------------------------------ vue par joueur
// un mort qui doit encore agir (chasseur qui tire, maire qui désigne son successeur) ne voit pas
// encore les rôles comme un fantôme : sinon il choisirait sa cible en connaissant tout le monde
function pendingDecision(p) {
  return game.hunterQueue.includes(p.id) || (game.hunter && game.hunter.id === p.id)
    || game.mayorQueue === p.id || (game.heir && game.heir.id === p.id);
}
const ghostSight = p => !p.alive && !pendingDecision(p);
function knownRole(viewer, q) {
  if (q.id === viewer.id || game.phase === 'end' || ghostSight(viewer)) return q.role;
  if (!q.alive) return q.role; // les rôles des morts sont annoncés à tous
  if (isWolf(viewer) && isWolf(q)) return 'loup';
  if (viewer.seen[q.id]) return viewer.seen[q.id];
  return null;
}
function viewFor(p) {
  const v = {
    phase: game.phase, day: game.day, timerEnd: game.timerEnd, houses: game.houses, dev: !!game.dev, serverNow: Date.now(),
    hostId: game.hostId, settings: game.settings, winner: game.winner,
    // composition publique ; après le premier vote, l'Ange restant est devenu un simple villageois
    composition: game.phase === 'lobby' || !game.composition ? null : game.voteRound ? game.composition.map(r => (r === 'ange' ? 'villageois' : r)) : game.composition,
    me: { id: p.id, role: p.role, alive: p.alive, lover: p.lover, spectator: p.spectator },
    players: all().map(q => ({
      id: q.id, name: q.name, color: q.color, alive: q.alive, connected: q.connected,
      spectator: q.spectator, house: q.house, role: knownRole(p, q), level: q.level || 1, skin: q.skin || 'classique',
    })),
  };
  const seeAll = game.phase === 'end' || ghostSight(p);
  if (game.lovers && (seeAll || p.role === 'cupidon' || game.lovers.includes(p.id))) v.lovers = game.lovers;
  const n = game.night;
  if (isNight() && n && p.alive) {
    if (isWolf(p)) { v.wolfVotes = n.wolfVotes; v.scratched = [...new Set(Object.values(n.wolfVotes))].map(id => get(id)?.house?.i); }
    if (p.role === 'voyante') v.seerTarget = n.seer;
    if (p.lover) v.call = !!n.call;
    if (isGirl(p)) { v.peek = !!(p.peek && p.peek.open); v.peekWin = p.peek ? p.peek.win : 0; v.spotted = !!n.spotted; }
    if (p.role === 'cupidon' && game.day === 1) v.cupid = n.cupid;
    if (p.role === 'garde') v.guard = { target: n.guardTarget, last: game.lastGuarded, done: !!n.done.garde };
    if (p.role === 'assassin') v.assassin = { target: n.assassinTarget, done: !!n.done.assassin };
    if (p.role === 'pyromane') v.pyro = { oiled: game.oiled, today: n.oilToday, lit: game.lit, light: !!n.burn, done: !!n.done.pyromane };
    if (p.role === 'sorciere' && game.phase === 'witch') {
      v.witch = { potions: game.potions, done: n.witchDone, mine: n.victim === p.id };
      // elle voit les griffures sur la maison de la victime (à elle de la trouver)
      const vic = n.victim && get(n.victim);
      v.scratched = vic && vic.house ? [vic.house.i] : [];
    }
  }
  if (isNight() && n) v.step = n.step;
  if (game.phase !== 'lobby') v.canMove = canMove(p);
  // repères visibles par certains rôles : huile (Pyromane), bouclier (Garde)
  if (p.alive && p.role === 'pyromane') v.oilHouses = game.oiled.map(id => get(id)).filter(q => q && q.alive && q.house).map(q => q.house.i);
  // un joueur huilé le sait (au réveil) : il voit l'huile sur sa propre maison
  else if (p.alive && game.oiled.includes(p.id) && alive().some(q => q.role === 'pyromane') && !(isNight() && game.night && game.night.oiledTonight.includes(p.id))) {
    v.oiledMe = true; if (p.house) v.oilHouses = [p.house.i];
  }
  if (p.alive && p.role === 'garde' && n && isNight() && n.guardTarget) v.shieldHouse = get(n.guardTarget)?.house?.i;
  if (isNight() && n && ghostSight(p)) { v.wolfVotes = n.wolfVotes; v.wolfVictim = n.victim; } // les fantômes suivent tout
  if (game.phase === 'vote' || game.phase === 'mayor') v.votes = game.votes;
  v.mayor = game.mayor;
  if (game.phase === 'heir' && game.heir) v.heirFrom = game.heir.id;
  if (game.phase === 'day') v.ready = [...game.readyVote];
  if (game.phase === 'hunter' && game.hunter) v.hunterId = game.hunter.id;
  return v;
}
let stateQueued = false;
function broadcastState() {
  // en salle d'attente, le village a une maison par joueur présent
  if (game.phase === 'lobby') { const n = Math.max(1, all().length); if (game.houses.length !== n) game.houses = layoutHouses(n); }
  if (stateQueued) return;
  stateQueued = true;
  setImmediate(() => {
    stateQueued = false;
    for (const p of all()) if (p.connected) io.to(p.socketId).emit('state', viewFor(p));
  });
}

// --------------------------------------------------------- déroulement
function buildRoles(n) {
  const s = game.settings;
  let wolves = s.wolves > 0 ? s.wolves : Math.max(1, Math.floor(n / 4));
  wolves = Math.min(wolves, n - 1);
  const list = Array(wolves).fill('loup');
  for (const r of SPECIAL_ROLES) if (s.roles[r] && list.length < n) list.push(r);
  while (list.length < n) list.push('villageois');
  return shuffle(list);
}

function startGame(force = null) {
  for (const p of all()) if (!p.connected) game.players.delete(p.id);
  const shuffled = shuffle(all());
  const players = shuffled.slice(0, HOUSE_COUNT);
  for (const p of shuffled.slice(HOUSE_COUNT)) Object.assign(p, { alive: false, spectator: true, role: 'spectateur', house: null });
  if (players.length < 3) return sys('Il faut au moins 3 joueurs pour commencer.', 'warn', game.hostId);
  game.houses = layoutHouses(players.length); // autant de maisons que de joueurs
  const roles = buildRoles(players.length);
  // mode développeur : on peut imposer son propre rôle
  if (force && force.role && ROLE_INFO[force.role] && force.role !== 'spectateur') {
    const idx = players.findIndex(p => p.id === force.id);
    if (idx >= 0) {
      const j = roles.indexOf(force.role);
      if (j >= 0) [roles[idx], roles[j]] = [roles[j], roles[idx]];
      else {
        const old = roles[idx]; roles[idx] = force.role;
        if (old === 'loup' && !roles.includes('loup')) { const k = roles.findIndex((r, x) => x !== idx); roles[k] = 'loup'; }
      }
    }
  }
  players.forEach((p, i) => {
    p.house = game.houses[i];
    p.role = roles[i]; p.alive = true; p.spectator = false; p.lover = null; p.seen = {};
  });
  Object.assign(game, { day: 0, lastGuarded: null, oiled: [], lit: false, potions: { life: true, death: true }, lovers: null,
    votes: {}, hunterQueue: [], hunter: null, winner: null, mayor: null, heir: null, mayorQueue: null, voteRound: 0, angel: null, composition: null });
  game.readyVote.clear();
  for (const p of players) {
    const r = ROLE_INFO[p.role];
    let extra = '';
    if (isWolf(p)) {
      const others = players.filter(q => isWolf(q) && q.id !== p.id).map(q => q.name);
      extra = others.length ? `\n\nVos frères loups : ${others.join(', ')}.` : '\n\nVous êtes le seul loup.';
    }
    announce(`Vous êtes ${r.icon} ${r.name}`, r.desc + extra, p.id);
  }
  game.composition = roles.slice(); // composition annoncée à tous (bandeau des rôles)
  sys(`La partie commence avec ${players.length} joueurs. Composition : ${countRoles(roles)}.`, 'phase');
  startNight();
}
function countRoles(roles) {
  const c = {};
  roles.forEach(r => c[r] = (c[r] || 0) + 1);
  return Object.entries(c).map(([r, k]) => `${k} ${ROLE_INFO[r].name}`).join(', ');
}

// La nuit se joue en tours : chaque rôle a son propre chrono (30 s par défaut),
// et son tour se termine dès que l'action est faite.
const NIGHT_STEPS = ['cupidon', 'voyante', 'garde', 'assassin', 'pyromane', 'loups'];
const STEP_LABEL = { cupidon: '💘 Cupidon se réveille', voyante: '🔮 La Voyante se réveille', garde: '🛡️ Le Garde se réveille',
  assassin: '🗡️ L\'Assassin se réveille', pyromane: '🔥 Le Pyromane se réveille', loups: '🐺 Les Loups-Garous se réveillent' };
function startNight() {
  game.day++;
  game.phase = 'night';
  game.night = { step: null, done: {}, guardTarget: null, assassinTarget: null, oilToday: 0, oiledTonight: [], burn: false,
    wolfVotes: {}, seer: null, seerDone: false, cupid: null, victim: null,
    witchSave: false, witchKill: null, witchDone: false, detect: 0, spotted: false, anon: new Map() };
  for (const p of all()) p.peek = { open: false, angle: Math.PI / 2, win: 0 };
  for (const p of alive()) teleport(p, p.house.x, p.house.y); // chacun rentre chez soi
  sys(`🌙 Nuit ${game.day} : chacun rentre chez soi et le village s'endort.`, 'phase');
  nextNightStep();
}
function stepActive(st) {
  const a = alive();
  if (st === 'cupidon') return game.day === 1 && a.some(p => p.role === 'cupidon');
  if (st === 'voyante') return a.some(p => p.role === 'voyante');
  if (st === 'garde') return a.some(p => p.role === 'garde');
  if (st === 'assassin') return a.some(p => p.role === 'assassin');
  if (st === 'pyromane') return !game.lit && a.some(p => p.role === 'pyromane');
  if (st === 'loups') return a.some(isWolf);
  return false;
}
function nextNightStep() {
  const n = game.night;
  let i = n.step ? NIGHT_STEPS.indexOf(n.step) + 1 : 0;
  while (i < NIGHT_STEPS.length && !stepActive(NIGHT_STEPS[i])) i++;
  if (i >= NIGHT_STEPS.length) { n.step = null; return endNightMain(); }
  n.step = NIGHT_STEPS[i];
  // ceux qui agissent dehors sortent directement devant leur porte
  for (const p of alive()) {
    if (!p.house) continue;
    if ((n.step === 'loups' && isWolf(p)) || (n.step === 'voyante' && p.role === 'voyante') || (['garde', 'assassin', 'pyromane'].includes(n.step) && p.role === n.step)) {
      const d = doorstep(p.house); teleport(p, d.x, d.y);
    }
  }
  sys(`${STEP_LABEL[n.step]}… ${game.settings.timers.night} s pour agir.`, 'phase');
  setTimer(game.settings.timers.night, endStep);
  broadcastState();
}
function endStep() {
  const n = game.night;
  if (!n || game.phase !== 'night') return;
  // fin du tour : chacun retourne dormir chez soi
  for (const p of alive()) {
    if ((n.step === 'voyante' && p.role === 'voyante') || (n.step === 'loups' && isWolf(p)) || p.role === n.step) teleport(p, p.house.x, p.house.y);
    if (n.step === 'loups' && p.peek) p.peek.open = false;
  }
  nextNightStep();
}
// le rôle a agi : on passe au tour suivant sans attendre la fin des 30 s
function stepDone(delay = 2) { if (game.phase === 'night') setTimer(delay, endStep); }

function endNightMain() {
  const n = game.night;
  // une Voyante restée dehors rentre chez elle
  for (const p of alive()) if (p.role === 'voyante' && dist(p, p.house) > 62) teleport(p, p.house.x, p.house.y);
  // victime des loups : majorité, égalité tirée au sort
  const tally = {};
  for (const [w, t] of Object.entries(n.wolfVotes)) { const wp = get(w); if (wp && wp.alive && t) tally[t] = (tally[t] || 0) + 1; }
  const max = Math.max(0, ...Object.values(tally));
  const top = Object.keys(tally).filter(t => tally[t] === max);
  n.victim = max > 0 ? top[Math.floor(Math.random() * top.length)] : null;
  for (const p of alive()) if (isWolf(p)) {
    sys(n.victim ? `🐺 La meute a choisi : ${get(n.victim).name}.` : '🐺 La meute n\'a choisi personne cette nuit…', 'wolf', p.id);
  }

  const witch = alive().find(p => p.role === 'sorciere');
  if (witch && (game.potions.life || game.potions.death)) {
    game.phase = 'witch';
    if (witch.house) { const d = doorstep(witch.house); teleport(witch, d.x, d.y); } // elle sort directement chercher la maison griffée
    sys('🧪 La sorcière se réveille…', 'phase');
    setTimer(game.settings.timers.witch, resolveNight);
    broadcastState();
  } else resolveNight();
}

function kill(id, cause, deaths) {
  const p = get(id);
  if (!p || !p.alive) return;
  p.alive = false;
  deaths.push({ id, name: p.name, role: p.role, cause });
  if (p.role === 'chasseur') game.hunterQueue.push(id);
  if (game.mayor === id) game.mayorQueue = id; // le maire mort désignera son successeur
  if (p.lover) kill(p.lover, 'amour', deaths);
}
const CAUSES = { loups: 'dévoré par les loups', poison: 'empoisonné', vote: 'éliminé par le village',
  assassin: 'poignardé par l\'Assassin', feu: 'brûlé par le Pyromane',
  chasseur: 'abattu par le chasseur', amour: 'mort de chagrin' };
function deathText(deaths) {
  return deaths.map(d => `💀 ${d.name} (${roleName(d.role)}) — ${CAUSES[d.cause]}`).join('\n');
}

function resolveNight() {
  const n = game.night, deaths = [];
  const safe = id => id && id === n.guardTarget; // protégé par le Garde cette nuit
  // les loups ne peuvent pas tuer l'Assassin
  if (n.victim && !n.witchSave && !safe(n.victim) && get(n.victim)?.role !== 'assassin') kill(n.victim, 'loups', deaths);
  // la Sorcière ne peut pas sauver la victime de l'Assassin, mais le Garde la protège
  if (n.assassinTarget && !safe(n.assassinTarget)) kill(n.assassinTarget, 'assassin', deaths);
  if (n.witchKill) kill(n.witchKill, 'poison', deaths);
  // briquet du Pyromane : toutes les personnes huilées brûlent
  if (n.burn) { for (const id of game.oiled) if (!safe(id)) kill(id, 'feu', deaths); game.oiled = []; }
  game.lastGuarded = n.guardTarget;
  // au réveil, tout le monde sort de chez soi
  for (const p of all()) p.peek = { open: false, angle: 0 };
  for (const p of alive()) { const d = doorstep(p.house); teleport(p, d.x, d.y); }
  if (n.called) sys('📞 Les amoureux se sont appelés cette nuit…', 'phase');
  // les joueurs huilés cette nuit (et toujours en vie) le découvrent au réveil
  for (const id of n.oiledTonight) {
    const q = get(id);
    if (q && q.alive && game.oiled.includes(id)) sys('🛢️ Votre maison a été arrosée d\'huile cette nuit… Le Pyromane rôde : s\'il allume son briquet, vous brûlerez !', 'warn', id);
  }
  const text = deaths.length ? deathText(deaths) : 'Miracle : personne n\'est mort cette nuit.';
  announce(`☀️ Jour ${game.day} : le village se réveille`, text);
  sys(`☀️ Le village se réveille. ${deaths.length ? deaths.map(d => d.name + ' est mort(e)').join(', ') : 'Personne n\'est mort.'}`, 'phase');
  game.phase = 'day'; // pour que les joueurs puissent bouger pendant un éventuel tir du chasseur
  afterDeaths(startDay);
}

function afterDeaths(next) {
  if (game.hunterQueue.length) return startHunter(next);
  if (checkWin()) return;
  if (game.mayorQueue) return startHeir(next);
  next();
}
// le maire mort désigne son successeur (sinon tirage au sort)
function startHeir(next) {
  const from = get(game.mayorQueue);
  game.mayorQueue = null;
  game.mayor = null;
  const a = alive();
  if (!a.length) return next();
  game.phase = 'heir';
  game.heir = { id: from.id, next };
  sys(`🎖️ ${from.name} était le maire ! Il/elle a ${game.settings.timers.hunter} s pour désigner son successeur…`, 'phase');
  setTimer(game.settings.timers.hunter, () => setMayor(a[Math.floor(Math.random() * a.length)].id, 'tiré au sort'));
  broadcastState();
}
function setMayor(id, how) {
  const next = game.heir && game.heir.next;
  clearTimer();
  game.mayor = id;
  game.heir = null;
  const m = get(id);
  announce('🎖️ Nouveau maire', `${m.name} est le nouveau maire (${how}). En cas d'égalité au vote, sa voix compte double.`);
  sys(`🎖️ ${m.name} devient maire (${how}).`, 'phase');
  game.phase = 'day';
  if (next) afterDeaths(next);
}
function startHunter(next) {
  const hid = game.hunterQueue.shift();
  const h = get(hid);
  game.phase = 'hunter';
  game.hunter = { id: hid, next };
  sys(`🏹 ${h.name} était chasseur ! Il/elle a ${game.settings.timers.hunter} s pour tirer une dernière balle…`, 'phase');
  setTimer(game.settings.timers.hunter, () => {
    sys(`🏹 ${h.name} n'a pas tiré.`, 'info');
    game.hunter = null;
    afterDeaths(next);
  });
  broadcastState();
}

function startDay() {
  game.phase = 'day';
  game.readyVote.clear();
  sys('🗣️ Débat : déplacez-vous pour parler aux autres. Le vote suivra.', 'phase');
  setTimer(game.settings.timers.day, endDebate);
  broadcastState();
}
// fin du débat : s'il n'y a pas de maire en vie, son élection est toujours le premier vote de la journée
function endDebate() {
  if (game.phase !== 'day') return;
  return game.mayor && get(game.mayor)?.alive ? startVote() : startMayorVote();
}
function gatherCouncil() { for (const p of alive()) if (p.house) { const s = seatOf(p.house); teleport(p, s.x, s.y, 'circle'); } }
function startMayorVote() {
  game.phase = 'mayor';
  game.votes = {};
  gatherCouncil();
  sys('🎖️ Élection du maire ! Le village se réunit sur la place : votez pour la personne qui deviendra maire (vous pouvez voter pour vous). En cas d\'égalité au vote, la voix du maire comptera double.', 'phase');
  setTimer(game.settings.timers.vote, resolveMayorVote);
  broadcastState();
}
function resolveMayorVote() {
  const tally = {};
  for (const [v, t] of Object.entries(game.votes)) { const vp = get(v); if (vp && vp.alive && get(t)?.alive) tally[t] = (tally[t] || 0) + 1; }
  const max = Math.max(0, ...Object.values(tally));
  let pool = Object.keys(tally).filter(t => tally[t] === max);
  if (!pool.length) pool = alive().map(p => p.id);
  const id = pool[Math.floor(Math.random() * pool.length)];
  const how = max === 0 ? 'tiré au sort, personne n\'a voté' : pool.length > 1 ? `égalité à ${max} voix, tiré au sort` : `élu avec ${max} voix`;
  game.mayor = id;
  announce('🎖️ Le village a un maire', `${get(id).name} est élu(e) maire (${how}). En cas d'égalité au vote, sa voix compte double.`);
  sys(`🎖️ ${get(id).name} est maire (${how}).`, 'phase');
  setTimeout(startVote, 2500);
  broadcastState();
}
function startVote() {
  game.phase = 'vote';
  game.votes = {};
  gatherCouncil(); // tous les vivants se réunissent en cercle sur la place
  sys('🗳️ Le conseil du village se réunit sur la place ! Personne ne quitte le cercle avant la fin du vote. Cliquez sur un joueur pour voter contre lui.', 'phase');
  setTimer(game.settings.timers.vote, resolveVote);
  broadcastState();
}
function resolveVote() {
  const tally = {};
  for (const [v, t] of Object.entries(game.votes)) { const vp = get(v); if (vp && vp.alive && t && t !== 'none' && get(t)) tally[t] = (tally[t] || 0) + 1; }
  let max = Math.max(0, ...Object.values(tally));
  let top = Object.keys(tally).filter(t => tally[t] === max);
  let mayorNote = '';
  // égalité : la voix du maire compte double
  const mv = game.mayor && get(game.mayor)?.alive && game.votes[game.mayor] !== 'none' ? game.votes[game.mayor] : null;
  if (top.length > 1 && mv && top.includes(mv)) {
    tally[mv]++; max = tally[mv]; top = [mv];
    mayorNote = `\n🎖️ Égalité départagée par la voix du maire (${get(game.mayor).name}), qui compte double.`;
  }
  const deaths = [];
  const firstVote = !game.voteRound; game.voteRound = (game.voteRound || 0) + 1;
  // l'Ange éliminé au premier vote gagne seul
  if (firstVote && max > 0 && top.length === 1 && get(top[0])?.role === 'ange') {
    const a = get(top[0]);
    kill(a.id, 'vote', deaths);
    sys(`😇 ${a.name} était l'Ange : éliminé(e) au premier vote, il/elle gagne la partie !`, 'phase');
    return endGame('ange', a.id);
  }
  if (max === 0) announce('🗳️ Résultat du vote', 'Personne n\'a voté. Personne n\'est éliminé.');
  else if (top.length > 1) announce('🗳️ Résultat du vote', `Égalité entre ${top.map(t => get(t).name).join(' et ')}. Personne n'est éliminé.`);
  else {
    kill(top[0], 'vote', deaths);
    announce('🗳️ Résultat du vote', `${get(top[0]).name} est éliminé(e) avec ${max} voix.${mayorNote}\n\n${deathText(deaths)}`);
  }
  sys(deaths.length ? `🗳️ ${deaths.map(d => `${d.name} (${roleName(d.role)})`).join(', ')} quitte(nt) la partie.` : '🗳️ Personne n\'est éliminé.', 'phase');
  // l'Ange qui a survécu au premier vote devient un simple villageois
  if (firstVote) for (const a of alive().filter(p => p.role === 'ange')) {
    a.role = 'villageois';
    sys('😇 Le premier vote est passé sans vous éliminer : vous devenez un simple Villageois. Aidez le village à trouver les loups !', 'seer', a.id);
  }
  game.phase = 'day';
  afterDeaths(startNight);
}

function checkWin() {
  const a = alive(), w = a.filter(isWolf).length;
  let winner = null;
  const solo = a.filter(p => SOLO_ROLES.includes(p.role));
  if (a.length === 0) winner = 'personne';
  else if (a.length === 1 && solo.length === 1) winner = solo[0].role; // l'Assassin ou le Pyromane, seul survivant
  else if (w === 0 && solo.length === 0) winner = 'village';
  else if (w === a.length) winner = 'loups';
  else if (a.length === 2 && a[0].lover === a[1].id) winner = 'amoureux';
  if (!winner) return false;
  endGame(winner);
  return true;
}
function endGame(winner, angelId = null) {
  clearTimer();
  game.phase = 'end';
  game.winner = winner;
  game.angel = angelId;
  const T = { village: '🏡 Le village a gagné !', loups: '🐺 Les loups-garous ont gagné !',
    amoureux: '💘 Les amoureux ont gagné !', personne: '☠️ Tout le monde est mort…',
    assassin: '🗡️ L\'Assassin a gagné seul !', pyromane: '🔥 Le Pyromane a gagné seul !',
    ange: '😇 L\'Ange a gagné seul : éliminé dès le premier vote !' };
  const recap = all().filter(p => p.role && !p.spectator).map(p => `${p.alive ? '✅' : '💀'} ${p.name} : ${roleName(p.role)}`).join('\n');
  announce(T[winner], recap);
  sys(T[winner], 'phase');
  broadcastState();
  // XP : chaque joueur de la partie gagne de l'expérience (pas en partie de test)
  for (const p of all()) {
    if (!p.role || p.spectator || p.bot || game.dev) continue;
    const won = winner === 'village' ? ROLE_INFO[p.role].team === 'village'
      : winner === 'loups' ? isWolf(p) : winner === 'amoureux' ? !!(game.lovers && game.lovers.includes(p.id))
      : winner === 'ange' ? p.id === game.angel
      : SOLO_ROLES.includes(winner) ? p.role === winner : false;
    accounts.reward(p.id, { won, survived: p.alive }).then(r => {
      if (!r) return;
      p.level = r.user.level;
      sys(`⭐ +${r.gained} XP${won ? ' (victoire !)' : ''} — niveau ${r.user.level} (${r.user.into}/${r.user.need} XP)`, 'seer', p.id);
      if (r.levelUp) announce(`🎉 Niveau ${r.user.level} !`, `Bravo ${p.name}, vous passez au niveau ${r.user.level} !` +
        (r.unlocked && r.unlocked.length ? `\n\n🎭 Nouveau skin débloqué : ${r.unlocked.map(k => `${k.icon} ${k.name}`).join(', ')} ! Choisissez-le depuis l'accueil.` : ''), p.id);
      if (p.connected) io.to(p.socketId).emit('account', r.user);
      broadcastState();
    }).catch(e => console.error('XP', e.message));
  }
}
function backToLobby() {
  clearTimer();
  for (const p of all()) if (!p.connected) game.players.delete(p.id);
  Object.assign(game, { phase: 'lobby', day: 0, night: null, lovers: null, winner: null, hunter: null, hunterQueue: [] });
  for (const p of all()) {
    Object.assign(p, { role: null, alive: true, spectator: false, lover: null, seen: {}, house: null });
    teleport(p, CENTER.x + rnd(-120, 120), CENTER.y + rnd(-120, 120));
  }
  broadcastState();
}

// ------------------------------------------------------------ sockets
function attach(socket, joinData) {
  let me = null;
  socket.join(code);
  lastActive = Date.now();

  const onJoin = () => {
    const user = socket.data.user; // compte connecté
    const id = user.id, name = user.name;
    me = get(id);
    if (me) {
      if (me.connected && me.socketId !== socket.id) io.sockets.sockets.get(me.socketId)?.disconnect(true);
      me.level = user.level; me.skin = user.skin;
    } else {
      const used = new Set(all().map(p => p.color));
      me = { id, name, color: COLORS.find(c => !used.has(c)) || COLORS[game.players.size % COLORS.length],
        x: CENTER.x + rnd(-120, 120), y: CENTER.y + rnd(-120, 120), alive: true, role: null,
        house: null, lover: null, seen: {}, spectator: false, voice: false, level: user.level, skin: user.skin || 'classique', bot: !!user.bot };
      if (game.phase !== 'lobby') { me.alive = false; me.spectator = true; me.role = 'spectateur'; }
      game.players.set(id, me);
      sys(`${name} rejoint le village.`);
    }
    me.socketId = socket.id;
    me.connected = true;
    me.voice = false;
    if (!user.bot && (!game.hostId || !get(game.hostId)?.connected || get(game.hostId)?.bot)) game.hostId = id;
    socket.emit('welcome', { id, room: code, iceServers: ICE_SERVERS, roleInfo: ROLE_INFO, world: WORLD, center: CENTER, den: DEN,
      ring: HOUSE_RING, houses: game.houses, hearRadius: HEAR_RADIUS, councilRadius: COUNCIL_RADIUS, peek: { range: PEEK_RANGE, half: PEEK_HALF_ANGLE } });
    socket.emit('teleport', { x: me.x, y: me.y });
    broadcastState();
    // partie de test du développeur : on ajoute les bots et on lance
    if (game.dev && game.dev.owner === id && !game.dev.launched) {
      game.dev.launched = true;
      const o = game.dev.opts;
      addBots(o.bots);
      Object.assign(game.settings, o.settings);
      if (o.autostart) setTimeout(() => { if (game.phase === 'lobby') startGame({ id, role: o.role }); }, 1500);
      else sys(`🛠️ Salon de test prêt : donnez le code ${code} à vos amis, ajoutez ou retirez des bots, puis lancez la partie.`, 'phase', id);
    }
  };

  const guard = fn => (...args) => { if (me && game.players.get(me.id) === me) { try { fn(...args); } catch (e) { console.error(e); } } };
  const isHost = () => me && game.hostId === me.id;

  socket.on('move', guard(({ x, y } = {}) => {
    if (!canMove(me) || !Number.isFinite(x) || !Number.isFinite(y)) return;
    me.x = Math.max(20, Math.min(WORLD.w - 20, x));
    me.y = Math.max(20, Math.min(WORLD.h - 20, y));
  }));

  socket.on('chat', guard(text => {
    text = String(text || '').trim().slice(0, 300);
    if (!text) return;
    const msg = { from: me.id, name: (onPhone(me) ? '📞 ' : '') + me.name, color: me.color, text, ghost: !me.alive, phone: !!onPhone(me),
      wolf: isNight() && isWolf(me) && me.alive };
    if (isNight() && me.alive && !(isWolf(me) && step() === 'loups') && !onPhone(me)) return sys(me.lover ? 'Vous dormez… appelez votre amoureux (touche T) pour lui parler.' : 'Vous dormez… impossible de parler la nuit.', 'warn', me.id);
    for (const q of all()) {
      if (!q.connected || !(q.id === me.id || canHear(q, me))) continue;
      // au téléphone, les messages ne vont qu'à l'amoureux : l'appel reste secret
      if (msg.phone && q.id !== me.id && q.id !== me.lover) continue;
      if (msg.wolf && peeking(q)) io.to(q.socketId).emit('chat', { ...msg, from: anonId(me), name: 'Loup ?', color: '#888888' });
      else io.to(q.socketId).emit('chat', msg);
    }
  }));

  // --- lobby / hôte
  socket.on('settings', guard(s => {
    if (!isHost() || game.phase !== 'lobby' || !s) return;
    const st = game.settings;
    if (Number.isInteger(s.wolves)) st.wolves = Math.max(0, Math.min(6, s.wolves));
    if (s.roles) for (const r of SPECIAL_ROLES) if (r in s.roles) st.roles[r] = !!s.roles[r];
    if (s.timers) for (const k of Object.keys(st.timers)) if (Number.isFinite(+s.timers[k])) st.timers[k] = Math.max(10, Math.min(600, Math.round(+s.timers[k])));
    broadcastState();
  }));
  socket.on('start', guard(() => {
    if (!isHost() || game.phase !== 'lobby') return;
    if (game.dev) startGame({ id: game.dev.owner, role: game.dev.opts.role }); // rôle imposé par le développeur
    else startGame();
  }));
  // salon de test : l'hôte développeur ajoute / retire des bots en salle d'attente
  socket.on('dev-bot', guard(add => {
    if (!socket.data.dev || !game.dev || game.phase !== 'lobby' || !isHost()) return;
    if (add) { if (all().length < HOUSE_COUNT) addBots(1); } else removeBot();
  }));
  socket.on('skip', guard(() => {
    if (!isHost() || !game.timerFn) return;
    const fn = game.timerFn; clearTimer(); fn();
  }));
  socket.on('restart', guard(() => { if (isHost() && game.phase === 'end') backToLobby(); }));

  // --- actions de nuit
  const nightActor = role => game.phase === 'night' && me.alive && me.role === role;
  const aliveTarget = t => { const p = get(t); return p && p.alive ? p : null; };

  // les loups griffent la maison de leur victime (il faut être tout près)
  socket.on('scratch', guard(i => {
    if (!nightActor('loup') || step() !== 'loups') return;
    const h = game.houses[i];
    const p = h && alive().find(q => q.house === h);
    if (!p) return; // (un loup peut aussi griffer la maison d'un loup, même la sienne : la meute peut se dévorer)
    if (dist(me, h) > 120) return sys('Approchez-vous de la maison pour la griffer.', 'warn', me.id);
    game.night.wolfVotes[me.id] = p.id;
    for (const w of alive()) if (isWolf(w)) {
      const who = p.id === w.id ? 'votre propre maison' : p.id === me.id ? `sa propre maison` : `la maison de ${p.name}${isWolf(p) ? ' (un loup !)' : ''}`;
      sys(`🐾 ${w.id === me.id ? 'Vous griffez' : me.name + ' griffe'} ${p.id === me.id && w.id === me.id ? 'votre propre maison' : who}.`, 'wolf', w.id);
    }
    broadcastState();
    // toute la meute a griffé la même maison : le choix est fait
    const wolves = alive().filter(isWolf);
    if (wolves.every(w => game.night.wolfVotes[w.id] === p.id)) {
      for (const w of wolves) sys(`🐺 Toute la meute a griffé la maison de ${p.name} : le choix est fait.`, 'wolf', w.id);
      stepDone(2);
    }
  }));
  // la Voyante ouvre la boîte aux lettres d'une maison : elle y lit le rôle de l'habitant
  socket.on('seer-mailbox', guard(i => {
    if (!nightActor('voyante') || step() !== 'voyante' || game.night.seerDone) return;
    const h = game.houses[i];
    const p = h && all().find(q => q.house === h && q.alive && q.id !== me.id);
    if (!p) return sys('Cette boîte aux lettres est vide.', 'warn', me.id);
    const mb = mailboxPos(h);
    if (dist(me, mb) > MAILBOX_REACH) return sys('Approchez-vous de la boîte aux lettres.', 'warn', me.id);
    game.night.seer = p.id; game.night.seerDone = true;
    me.seen[p.id] = p.role;
    socket.emit('mailbox-open', { i, name: p.name, role: p.role });
    sys(`🔮 Dans la boîte aux lettres : ${p.name} est ${roleName(p.role)}. Vous rentrez dormir…`, 'seer', me.id);
    broadcastState();
    setTimeout(() => { // elle retourne se coucher
      if (step() === 'voyante') stepDone(0.1); // elle rentre dormir, tour suivant
    }, 4500);
  }));
  socket.on('peek', guard(({ open, angle, win } = {}) => {
    if (step() !== 'loups' || !me.alive || !isGirl(me) || !me.house) return;
    const was = me.peek && `${me.peek.open}:${me.peek.win}`;
    // on ne peut regarder que vers l'extérieur, à travers la fenêtre
    let da = Number.isFinite(angle) ? Math.atan2(Math.sin(angle - me.house.face), Math.cos(angle - me.house.face)) : 0;
    da = Math.max(-0.7, Math.min(0.7, da));
    me.peek = { open: !!open, angle: me.house.face + da, win: win === 1 ? 1 : 0 };
    if (was !== `${me.peek.open}:${me.peek.win}`) broadcastState();
  }));
  socket.on('cupid', guard(ids => {
    if (!nightActor('cupidon') || step() !== 'cupidon' || game.night.cupid || !Array.isArray(ids)) return;
    const ps = [...new Set(ids)].map(aliveTarget).filter(Boolean);
    if (ps.length !== 2) return;
    game.night.cupid = ps.map(p => p.id);
    sys(`💘 ${ps[0].name} et ${ps[1].name} sont désormais amoureux.`, 'seer', me.id);
    // les amoureux sont liés tout de suite : ils peuvent s'appeler dès cette nuit
    const [a, b] = ps;
    a.lover = b.id; b.lover = a.id; game.lovers = [a.id, b.id];
    const txt = o => `Cupidon vous a lié à ${o.name}. Si l'un de vous meurt, l'autre meurt de chagrin.\n\n📞 La nuit, appelez-vous avec la touche T pour vous écrire en secret.`;
    announce('💘 Vous êtes amoureux !', txt(b), a.id);
    announce('💘 Vous êtes amoureux !', txt(a), b.id);
    broadcastState(); stepDone(1.5);
  }));
  // la Sorcière agit devant une maison : potion de vie sur la maison griffée, potion de mort ailleurs
  const witchFinish = text => {
    game.night.witchDone = true;
    sys(text + ' Vous rentrez dormir…', 'seer', me.id);
    broadcastState();
    setTimeout(() => { if (game.phase === 'witch') { if (me.alive) teleport(me, me.house.x, me.house.y); setTimer(1, resolveNight); } }, 2500);
  };
  socket.on('witch-house', guard(i => {
    if (!witchRoaming(me)) return;
    const n = game.night, h = game.houses[i];
    const p = h && alive().find(q => q.house === h);
    if (!p) return;
    if (dist(me, h) > 120) return sys('Approchez-vous de la maison.', 'warn', me.id);
    if (p.id === n.victim && game.potions.life) {
      n.witchSave = true; game.potions.life = false;
      return witchFinish(`💚 Vous versez la potion de vie : ${p.name} est sauvé(e).`);
    }
    if (p.id !== me.id && p.id !== n.victim && game.potions.death) {
      n.witchKill = p.id; game.potions.death = false;
      return witchFinish(`☠️ Vous glissez la potion de mort chez ${p.name}.`);
    }
  }));
  // Garde, Assassin, Pyromane : action devant une maison (touche E)
  const roleFinish = text => {
    const st = step();
    game.night.done[me.role] = true;
    sys(text + ' Vous rentrez chez vous…', 'seer', me.id);
    broadcastState();
    setTimeout(() => { if (step() === st) { if (me.alive) teleport(me, me.house.x, me.house.y); stepDone(0.1); } }, 2500);
  };
  socket.on('house-act', guard(i => {
    if (!roleRoaming(me)) return;
    const n = game.night, h = game.houses[i];
    const p = h && alive().find(q => q.house === h);
    if (!p) return;
    if (dist(me, h) > 120) return sys('Approchez-vous de la maison.', 'warn', me.id);
    if (me.role === 'garde') {
      if (p.id === game.lastGuarded) return sys(`Vous avez déjà protégé ${p.name} la nuit dernière : choisissez quelqu'un d'autre.`, 'warn', me.id);
      n.guardTarget = p.id;
      return roleFinish(`🛡️ Vous veillez sur ${p.id === me.id ? 'vous-même' : p.name} cette nuit.`);
    }
    if (me.role === 'assassin' && p.id !== me.id) {
      n.assassinTarget = p.id;
      return roleFinish(`🗡️ Vous vous glissez chez ${p.name}…`);
    }
    if (me.role === 'pyromane' && p.id !== me.id && !game.oiled.includes(p.id) && n.oilToday < 2) {
      game.oiled.push(p.id); n.oilToday++; n.oiledTonight.push(p.id);
      sys(`🛢️ Vous huilez la maison de ${p.name} (${n.oilToday}/2 cette nuit).`, 'seer', me.id);
      if (n.oilToday >= 2) return roleFinish('Vous avez huilé deux maisons.');
      broadcastState();
    }
  }));
  socket.on('role-skip', guard(() => { if (roleRoaming(me)) roleFinish('Vous ne faites rien de plus cette nuit.'); }));
  socket.on('pyro-light', guard(() => {
    if (!roleRoaming(me) || me.role !== 'pyromane' || game.lit) return;
    if (!game.oiled.some(id => get(id)?.alive)) return sys('Personne n\'est huilé pour l\'instant.', 'warn', me.id);
    game.lit = true; game.night.burn = true;
    roleFinish('🔥 Vous allumez votre briquet… les maisons huilées brûleront à l\'aube.');
  }));
  socket.on('witch-skip', guard(() => {
    if (!witchRoaming(me)) return;
    witchFinish('Vous ne faites rien cette nuit.');
  }));
  // amoureux : décrocher / raccrocher le téléphone
  socket.on('phone', guard(() => {
    if (!isNight() || !me.alive || !me.lover) return;
    const l = get(me.lover);
    if (!l || !l.alive) return;
    game.night.call = !game.night.call;
    if (game.night.call) game.night.called = true; // annoncé au village le matin
    // rien dans le chat : seuls les amoureux voient leur bandeau d'appel (et entendent la sonnerie)
    if (game.night.call && l.connected) io.to(l.socketId).emit('ring', { from: me.name });
    broadcastState();
  }));

  // --- jour
  socket.on('ready-vote', guard(() => {
    if (game.phase !== 'day' || !me.alive) return;
    game.readyVote.has(me.id) ? game.readyVote.delete(me.id) : game.readyVote.add(me.id);
    const a = alive().filter(p => p.connected);
    if ([...game.readyVote].filter(id => get(id)?.alive).length > a.length / 2) { clearTimer(); return endDebate(); }
    broadcastState();
  }));
  socket.on('vote', guard(t => {
    if ((game.phase !== 'vote' && game.phase !== 'mayor') || !me.alive) return;
    if (t === 'none') game.votes[me.id] = 'none'; // « pas de vote » : on s'abstient
    else {
      const p = aliveTarget(t); // on peut voter pour soi-même
      if (!p) return;
      game.votes[me.id] = p.id;
    }
    broadcastState();
    const a = alive().filter(p => p.connected);
    if (a.every(p => game.votes[p.id])) setTimer(3, game.phase === 'mayor' ? resolveMayorVote : resolveVote);
  }));
  // le maire mort désigne son successeur
  socket.on('mayor-heir', guard(t => {
    if (game.phase !== 'heir' || !game.heir || game.heir.id !== me.id) return;
    const p = aliveTarget(t);
    if (p) setMayor(p.id, `désigné(e) par ${me.name}`);
  }));
  // emotes avec les mains : visibles par ceux qui voient le joueur
  let lastEmote = 0;
  socket.on('emote', guard(type => {
    if (!EMOTES.includes(type) || Date.now() - lastEmote < 700) return;
    if (isNight() && me.alive && !(isWolf(me) && step() === 'loups')) return; // on dort
    lastEmote = Date.now();
    for (const q of all()) {
      if (!q.connected || (q.id !== me.id && !canSee(q, me))) continue;
      const id = q.id !== me.id && peeking(q) ? anonId(me) : me.id;
      io.to(q.socketId).emit('emote', { id, type });
    }
  }));
  socket.on('hunter-shoot', guard(t => {
    if (game.phase !== 'hunter' || !game.hunter || game.hunter.id !== me.id) return;
    const p = aliveTarget(t);
    if (!p) return;
    const { next } = game.hunter;
    clearTimer();
    game.hunter = null;
    const deaths = [];
    kill(p.id, 'chasseur', deaths);
    announce('🏹 Le chasseur a tiré !', deathText(deaths));
    sys(`🏹 ${me.name} abat ${p.name} (${roleName(p.role)}).`, 'phase');
    game.phase = 'day';
    afterDeaths(next);
  }));

  // --- voix : signalisation WebRTC (le son passe directement d'un joueur à l'autre)
  socket.on('voice-join', guard(() => {
    me.voice = true;
    socket.emit('voice-peers', all().filter(q => q.voice && q.connected && q.id !== me.id).map(q => q.id));
  }));
  socket.on('voice-leave', guard(() => { me.voice = false; io.to(code).emit('voice-gone', me.id); }));
  socket.on('rtc', guard(({ to, data } = {}) => {
    const q = get(to);
    if (q && q.connected && q.voice && data && typeof data === 'object') io.to(q.socketId).emit('rtc', { from: me.id, data });
  }));

  socket.on('disconnect', () => {
    if (!me || me.socketId !== socket.id) return;
    me.connected = false;
    if (me.voice) { me.voice = false; io.to(code).emit('voice-gone', me.id); }
    if (game.phase === 'lobby') { game.players.delete(me.id); sys(`${me.name} a quitté le village.`); }
    if (game.hostId === me.id) game.hostId = all().find(p => p.connected && !p.bot)?.id || null;
    lastActive = Date.now();
    broadcastState();
  });

  onJoin();
}

// position des joueurs visibles, 15 fois par seconde
// pseudo brouillé : même longueur et même forme, mais lettres tirées au hasard (stable pendant la nuit)
function blurredName(p) {
  const n = game.night;
  if (!n) return '?';
  if (!n.anonName) n.anonName = new Map();
  if (!n.anonName.has(p.id)) {
    const rl = up => String.fromCharCode((up ? 65 : 97) + Math.floor(Math.random() * 26));
    n.anonName.set(p.id, [...p.name].map(ch => /[\p{L}\p{N}]/u.test(ch) ? rl(ch === ch.toUpperCase() && ch !== ch.toLowerCase()) : ch).join(''));
  }
  return n.anonName.get(p.id);
}
function anonId(p) {
  const n = game.night;
  if (!n) return 'anon_x';
  if (!n.anon.has(p.id)) n.anon.set(p.id, 'anon_' + Math.random().toString(36).slice(2, 8));
  return n.anon.get(p.id);
}
const posTimer = setInterval(() => {
  const ps = all();
  for (const p of ps) {
    if (!p.connected) continue;
    const list = [];
    const girl = peeking(p);
    for (const q of ps) {
      if (!((q.connected || game.phase !== 'lobby') && canSee(p, q))) continue;
      // la Petite Fille ne voit que des silhouettes au pseudo flouté (de fausses lettres : rien à tricher)
      if (girl && q.id !== p.id) list.push([anonId(q), q.x | 0, q.y | 0, blurredName(q)]);
      else list.push([q.id, q.x | 0, q.y | 0]);
    }
    io.to(p.socketId).emit('pos', list);
  }
}, 66);

// informations de nuit propres à chaque joueur
// + détection de la Petite Fille, 5 fois par seconde
const hearTimer = setInterval(() => {
  const ps = all();
  const n = game.night;
  const girl = ps.find(peeking);
  let danger = 0;
  if (girl && n && !n.spotted) {
    for (const w of alive().filter(isWolf)) if (dist(w, girl) < DETECT_RADIUS) danger++;
    if (danger) n.detect += 0.2 * danger;
    if (n.detect >= DETECT_TIME) {
      n.spotted = true;
      for (const w of alive().filter(isWolf)) {
        w.seen[girl.id] = girl.role;
        sys(`👀 Vous avez surpris la Petite Fille qui vous espionnait : c'est ${girl.name} !`, 'wolf', w.id);
      }
      sys('😱 Les loups vous ont repérée : ils savent qui vous êtes ! Vous pouvez continuer à espionner… à vos risques.', 'warn', girl.id);
      broadcastState();
    }
  }
  for (const p of ps) {
    if (!p.connected) continue;
    const msg = {};
    // voix : mêmes règles que le chat écrit (canHear). out = à qui j'envoie ma voix ; vol = à quel volume j'entends chacun
    if (p.voice) {
      msg.out = []; msg.vol = {}; msg.anon = [];
      // les morts ne parlent plus aux vivants, mais s'entendent entre eux (canHear décide)
      msg.ghost = !p.alive && game.phase !== 'lobby' && game.phase !== 'end';
      const council = game.phase === 'vote' || game.phase === 'mayor';
      for (const q of ps) {
        if (!q.connected || !q.voice || q.id === p.id) continue;
        const qGhost = !q.alive && game.phase !== 'lobby' && game.phase !== 'end';
        if (canHear(q, p)) msg.out.push(q.id);
        if (canHear(p, q)) {
          // salle d'attente, conseil, fin, appel des amoureux et morts entre eux : plein volume
          const full = game.phase === 'lobby' || game.phase === 'end' || council || (onPhone(q) && p.id === q.lover) || (msg.ghost && qGhost);
          const v = full ? 1 : Math.max(0, Math.min(1, 1.3 * (1 - dist(p, q) / HEAR_RADIUS))); // plus on est loin, moins on entend
          if (v > 0) msg.vol[q.id] = +v.toFixed(2);
          if (peeking(p) && isWolf(q)) msg.anon.push(q.id); // la Petite Fille ne doit pas savoir à qui est cette voix
        }
      }
    }
    // les loups proches voient la lumière d'une porte entrouverte
    if (girl && isWolf(p) && p.alive && dist(p, girl) < AJAR_SEEN) msg.ajar = { i: girl.house.i, win: girl.peek.win };
    if (p === girl && n) { msg.detect = Math.min(1, n.detect / DETECT_TIME); msg.danger = danger; }
    io.to(p.socketId).emit('hear', msg);
  }
}, 200);

// ------------------------------------------------- bots (mode développeur)
const bots = new Map();
let botTimer = null;
const BOT_NAMES = ['Gaspard', 'Margot', 'Basile', 'Rosalie', 'Anatole', 'Capucine', 'Firmin', 'Léonie', 'Hector', 'Philomène', 'Octave', 'Zélie', 'Ambroise', 'Clémence', 'Séraphin'];
const BOT_LINES = ['Je trouve ça louche…', 'Ce n\'est pas moi, je le jure !', 'Qui a entendu quelque chose cette nuit ?', 'Je soupçonne {n}.', 'Faites-moi confiance.', 'Hmm… {n} est bien silencieux.', '{n}, tu étais où cette nuit ?', 'On devrait voter contre {n}.'];
const pick = a => a[Math.floor(Math.random() * a.length)];
// faux « socket » : les bots passent par exactement les mêmes règles que les joueurs
function fakeSocket(user) {
  const h = {};
  return { id: 'bot:' + user.id, data: { user, room: code }, handshake: { headers: {}, address: 'bot' },
    join() {}, emit() {}, on(ev, fn) { h[ev] = fn; }, trigger(ev, ...a) { if (h[ev]) h[ev](...a); } };
}
let botSeq = 0;
function addBots(n) {
  n = Math.max(1, Math.min(HOUSE_COUNT - 1, n | 0));
  for (let j = 0; j < n; j++) {
    const k = botSeq++;
    const level = 1 + Math.floor(Math.random() * 21);
    const owned = SKINS.filter(sk => sk.level <= level);
    const user = { id: `bot_${code}_${k}`, name: '🤖 ' + BOT_NAMES[k % BOT_NAMES.length], level, skin: owned[Math.floor(Math.random() * owned.length)].id, bot: true };
    const sock = fakeSocket(user);
    bots.set(user.id, { sock, user, t: {} });
    attach(sock);
  }
  if (!botTimer) botTimer = setInterval(botTick, 150);
}
function removeBot() {
  const last = [...bots.keys()].pop();
  if (!last) return;
  bots.delete(last); game.players.delete(last);
  sys('Un bot quitte le village.');
  broadcastState();
}
function botTick() {
  const now = Date.now();
  for (const b of bots.values()) {
    const p = get(b.user.id);
    if (!p) continue;
    const T = b.t;
    const key = `${game.phase}:${game.day}:${step() || ''}`;
    const once = (k, min, max, fn) => { k = key + k; if (T.done === k) return; if (T.k !== k) { T.k = k; T.at = now + rnd(min, max); } if (now >= T.at) { T.done = k; fn(); } };
    const moveTo = (x, y) => { // 220 px/s, renvoie true une fois arrivé
      const dx = x - p.x, dy = y - p.y, d = Math.hypot(dx, dy);
      if (d < 10) return true;
      const st = Math.min(d, 33); b.sock.trigger('move', { x: p.x + dx / d * st, y: p.y + dy / d * st }); return false;
    };
    if (game.phase === 'hunter' && game.hunter && game.hunter.id === p.id) once('hunt', 1500, 4000, () => { const o = alive(); if (o.length) b.sock.trigger('hunter-shoot', pick(o).id); });
    if (game.phase === 'heir' && game.heir && game.heir.id === p.id) once('heir', 1500, 4000, () => { const o = alive(); if (o.length) b.sock.trigger('mayor-heir', pick(o).id); });
    if (!p.alive) continue;
    const others = alive().filter(q => q.id !== p.id);
    if (game.phase === 'day' || game.phase === 'lobby') {
      if (!b.wander || b.wanderKey !== key || now > b.wanderUntil) {
        const a = Math.random() * Math.PI * 2, r = rnd(120, 520);
        b.wander = { x: CENTER.x + Math.cos(a) * r, y: CENTER.y + Math.sin(a) * r }; b.wanderKey = key; b.wanderUntil = now + rnd(4000, 9000);
      }
      moveTo(b.wander.x, b.wander.y);
      if (game.phase === 'day') once('ready', 10000, 25000, () => b.sock.trigger('ready-vote'));
      if (now > (b.nextTalk || 0)) {
        b.nextTalk = now + rnd(7000, 16000);
        if (Math.random() < .55 && others.length) b.sock.trigger('chat', pick(BOT_LINES).replace('{n}', pick(others).name));
        else b.sock.trigger('emote', pick(EMOTES));
      }
    }
    if (game.phase === 'mayor' && p.alive) once('mayor', 1500, 6000, () => b.sock.trigger('vote', pick(alive()).id));
    if (game.phase === 'vote') once('vote', 2000, 7000, () => {
      const opts = others.filter(q => !(isWolf(p) && isWolf(q)));
      if (opts.length) { b.sock.trigger('vote', pick(opts).id); if (Math.random() < .6) b.sock.trigger('emote', pick(['point', 'down', 'middle'])); }
    });
    if (game.phase === 'night' && game.night && roleRoaming(p)) {
      // Garde / Assassin / Pyromane bots
      const n = game.night, gk = `${key}:${n.oilToday}`;
      if (b.goalKey !== gk) {
        b.goalKey = gk; b.goal = null;
        let t = null;
        if (p.role === 'garde') t = pick(alive().filter(q => q.id !== game.lastGuarded));
        if (p.role === 'assassin') t = pick(others);
        if (p.role === 'pyromane') {
          const oiledAlive = game.oiled.filter(id => get(id)?.alive).length;
          if (!game.lit && oiledAlive >= 2 && Math.random() < .45) { b.sock.trigger('pyro-light'); continue; }
          if (n.oilToday === 1 && Math.random() < .4) { b.sock.trigger('role-skip'); continue; }
          t = pick(others.filter(q => !game.oiled.includes(q.id)));
          if (!t) { b.sock.trigger('role-skip'); continue; }
        }
        if (t) b.goal = { i: t.house.i, x: t.house.x + Math.cos(t.house.face) * 90, y: t.house.y + Math.sin(t.house.face) * 90 };
      }
      if (b.goal && moveTo(b.goal.x, b.goal.y)) b.sock.trigger('house-act', b.goal.i);
    }
    if (game.phase === 'night' && game.night) {
      const st = step(), n = game.night;
      if (st === 'cupidon' && p.role === 'cupidon') once('cupid', 1500, 4000, () => { const a = shuffle(alive().slice()); if (a.length > 1) b.sock.trigger('cupid', [a[0].id, a[1].id]); });
      if (st === 'voyante' && p.role === 'voyante' && !n.seerDone && others.length) {
        if (b.goalKey !== key) { const t = pick(others); b.goal = { i: t.house.i, ...mailboxPos(t.house) }; b.goalKey = key; }
        if (moveTo(b.goal.x, b.goal.y)) b.sock.trigger('seer-mailbox', b.goal.i);
      }
      if (st === 'loups' && isWolf(p) && !n.wolfVotes[p.id]) {
        // les bots suivent le choix déjà fait par un autre loup, sinon choisissent une victime commune
        const already = Object.values(n.wolfVotes)[0];
        if (!n.botPrey) { const prey = others.filter(q => !isWolf(q)); n.botPrey = prey.length ? pick(prey).id : null; }
        const victim = get(already || n.botPrey);
        if (victim && victim.alive) {
          const h = victim.house;
          if (moveTo(h.x + Math.cos(h.face) * 90, h.y + Math.sin(h.face) * 90)) b.sock.trigger('scratch', h.i);
        }
      }
    }
    if (witchRoaming(p)) {
      // la Sorcière bot choisit : sauver la victime, empoisonner quelqu'un, ou rien
      if (b.goalKey !== key) {
        b.goalKey = key;
        const vic = get(game.night.victim), r = Math.random();
        const target = vic && game.potions.life && r < .5 ? vic : (game.potions.death && r < .75 ? pick(others.filter(q => q.id !== game.night.victim)) : null);
        b.goal = target ? { i: target.house.i, x: target.house.x + Math.cos(target.house.face) * 90, y: target.house.y + Math.sin(target.house.face) * 90 } : null;
      }
      if (!b.goal) once('wskip', 2000, 4000, () => b.sock.trigger('witch-skip'));
      else if (moveTo(b.goal.x, b.goal.y)) b.sock.trigger('witch-house', b.goal.i);
    }
    // amoureux bots : un petit coup de fil la nuit
    if (isNight() && p.lover && get(p.lover)?.alive) {
      once('call', 3000, 8000, () => { if (!game.night.call) b.sock.trigger('phone'); });
      if (onPhone(p) && now > (b.nextCall || 0)) { b.nextCall = now + rnd(4000, 8000); b.sock.trigger('chat', pick(['Tu es là ? 💕', 'Je n\'arrive pas à dormir…', 'J\'ai entendu des pas dehors…', 'Fais attention à toi cette nuit.', 'Je pense qu\'il faut voter contre ' + pick(others).name + ' demain.'])); }
    }
  }
}

function connectedCount() { return all().filter(p => p.connected && !p.bot).length; }
function destroy() { clearInterval(posTimer); clearInterval(hearTimer); clearInterval(botTimer); clearTimer(); }
function setSkin(id, skin) { const p = get(id); if (p) { p.skin = skin; broadcastState(); } }
function setDev(owner, opts) { game.dev = { owner, opts, launched: false }; }
return { code, attach, destroy, connectedCount, setDev, setSkin, get lastActive() { return lastActive; }, get game() { return game; } };
} // ------------------------------------------------------- fin du salon

// connexion : créer un salon ou en rejoindre un avec son code
io.on('connection', socket => {
  const ip = String(socket.handshake.headers['x-forwarded-for'] || socket.handshake.address || '').split(',')[0].trim();
  const reply = (ack, p) => p.then(r => typeof ack === 'function' && ack(r)).catch(e => typeof ack === 'function' && ack({ error: e.message || 'Erreur du serveur.' }));
  const signedIn = res => { socket.data.user = res.user; if (res.token) socket.data.token = res.token; return res; };
  // ---- comptes
  // Les comptes se créent et se connectent sur le launcher PGU (un seul profil pour tous les jeux)
  const PGU_ONLY = Promise.reject(new Error('Les comptes se créent maintenant sur Play Games Universe : utilisez « Se connecter avec PGU ».'));
  PGU_ONLY.catch(() => {});
  socket.on('register', (d, ack) => reply(ack, PGU_ONLY));
  socket.on('login', (d, ack) => reply(ack, PGU_ONLY));
  socket.on('pgu-login', (badge, ack) => reply(ack, (async () => {
    const now = Date.now();
    if (now - (socket.data.lastPgu || 0) < 1000) throw new Error('Doucement…');
    socket.data.lastPgu = now;
    let c;
    try { c = await pgu.verify(badge); } catch (e) { console.error('PGU :', e.message); throw new Error('Le service PGU ne répond pas, réessayez dans un instant.'); }
    if (!c) throw new Error('Lien de connexion PGU invalide ou expiré : relancez le jeu depuis le launcher.');
    return signedIn(await accounts.pguLogin(c));
  })()));
  socket.on('delete-account', (confirm, ack) => reply(ack, (async () => {
    if (!socket.data.user) throw new Error('Non connecté.');
    await accounts.deleteAccount(socket.data.user.id, confirm);
    socket.data.user = null;
    return { ok: true };
  })()));
  // ---- amis PGU : en ligne ? dans quel salon ? (+ invitations)
  const presence = uid => { let online = false, room = null; for (const s of io.sockets.sockets.values()) if (s.data.user?.id === uid) { online = true; room = s.data.room || room; } return { online, room }; };
  socket.on('pgu-friends', (x, ack) => reply(ack, (async () => {
    if (!socket.data.user) throw new Error('Non connecté.');
    const { friends, missing } = await accounts.pguFriends(socket.data.user.id);
    return { missing, friends: friends.map(f => ({ ...f, ...presence(f.id) })) };
  })()));
  socket.on('pgu-invite', (friendId, ack) => reply(ack, (async () => {
    const me = socket.data.user, code = socket.data.room, now = Date.now();
    if (!me || !code) throw new Error('Rejoignez d\'abord un salon.');
    if (now - (socket.data.lastInvite || 0) < 1500) throw new Error('Doucement…');
    socket.data.lastInvite = now;
    const { friends } = await accounts.pguFriends(me.id);
    if (!friends.some(f => f.id === friendId)) throw new Error('Ce joueur n\'est pas dans vos amis PGU.');
    let sent = 0;
    for (const s of io.sockets.sockets.values()) if (s.data.user?.id === friendId && s.data.room !== code) { s.emit('pgu-invite', { from: me.name, code }); sent++; }
    return { sent };
  })()));
  socket.on('resume', (token, ack) => reply(ack, accounts.resume(token).then(user => {
    if (!user) return { error: 'Session expirée, reconnectez-vous.' };
    return signedIn({ user });
  })));
  // skins : liste et choix (vérifié selon le niveau)
  socket.on('skins', (x, ack) => typeof ack === 'function' && ack({ skins: SKINS }));
  socket.on('set-skin', (skin, ack) => reply(ack, (async () => {
    if (!socket.data.user) throw new Error('Connectez-vous d\'abord.');
    const user = await accounts.setSkin(socket.data.user.id, String(skin || ''));
    socket.data.user = { ...socket.data.user, skin: user.skin };
    const room = socket.data.room && rooms.get(socket.data.room);
    if (room) room.setSkin(user.id, user.skin); // en jeu : visible tout de suite
    return { user };
  })()));
  socket.on('logout', (token, ack) => reply(ack, accounts.logout(token).then(() => { socket.data.user = null; return { ok: true }; })));

  socket.emit('roles-info', ROLE_INFO);
  // ---- mode développeur (code secret)
  socket.on('dev-auth', (code, ack) => {
    if (typeof ack !== 'function') return;
    if (!socket.data.user) return ack({ error: 'Connectez-vous d\'abord.' });
    if (!DEV_CODE) return ack({ error: 'Mode développeur désactivé sur ce serveur (variable DEV_CODE absente).' });
    const f = devFails.get(ip) || { n: 0, t: 0 };
    if (f.n >= 5 && Date.now() - f.t < 10 * 60e3) return ack({ error: 'Trop d\'essais, réessayez plus tard.' });
    const a = crypto.createHash('sha256').update(String(code || '')).digest(), b = crypto.createHash('sha256').update(DEV_CODE).digest();
    if (!crypto.timingSafeEqual(a, b)) { devFails.set(ip, { n: f.n + 1, t: Date.now() }); return ack({ error: 'Code incorrect.' }); }
    devFails.delete(ip);
    socket.data.dev = true;
    console.log(`Mode développeur ouvert par ${socket.data.user.name}`);
    ack({ ok: true });
  });
  socket.on('dev-create', (o = {}, ack) => {
    if (typeof ack !== 'function') return;
    if (!socket.data.dev || !socket.data.user) return ack({ error: 'Mode développeur non autorisé.' });
    const code = newCode();
    const room = createRoom(code);
    rooms.set(code, room);
    const roles = {};
    for (const r of SPECIAL_ROLES) roles[r] = !!(o.roles && o.roles[r]);
    const t = v => Math.max(5, Math.min(600, +v || 30));
    room.setDev(socket.data.user.id, {
      bots: Math.max(1, Math.min(15, +o.bots || 7)),
      autostart: o.autostart !== false,
      role: ROLE_INFO[o.role] ? o.role : null,
      settings: { wolves: Math.max(0, Math.min(6, +o.wolves || 0)), roles,
        timers: { night: t(o.turn), witch: t(o.turn), hunter: t(o.turn), day: t(o.day || 60), vote: t(o.vote || 30) } },
    });
    console.log(`Salon de test ${code} créé par ${socket.data.user.name}`);
    ack({ code });
  });

  // ---- salons (réservés aux joueurs connectés)
  socket.on('create-room', ack => {
    if (!socket.data.user) return typeof ack === 'function' && ack({ error: 'Connectez-vous d\'abord.' });
    if (rooms.size >= 500) return typeof ack === 'function' && ack({ error: 'Trop de salons ouverts, réessayez plus tard.' });
    const code = newCode();
    rooms.set(code, createRoom(code));
    console.log(`Salon ${code} créé (${rooms.size} salon(s))`);
    if (typeof ack === 'function') ack({ code });
  });
  socket.on('join', (data = {}) => {
    if (socket.data.room) return;
    if (!socket.data.user) return socket.emit('join-error', 'Connectez-vous d\'abord.');
    const code = String(data.room || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
    const room = rooms.get(code);
    if (!room) return socket.emit('join-error', `Le salon « ${code || '?'} » n'existe pas (ou a fermé). Vérifiez le code ou créez une nouvelle partie.`);
    if (room.connectedCount() >= 30) return socket.emit('join-error', 'Ce salon est plein.');
    socket.data.room = code;
    room.attach(socket, data);
  });
});

// fermeture des salons vides depuis 10 minutes
setInterval(() => {
  for (const [code, room] of rooms) {
    if (room.connectedCount() === 0 && Date.now() - room.lastActive > 10 * 60 * 1000) {
      room.destroy(); rooms.delete(code);
      console.log(`Salon ${code} fermé (inactif)`);
    }
  }
}, 60 * 1000);

// ----------------------------------------------------------- démarrage
function lanIPs() {
  return Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address);
}
(async () => {
  accounts = await openAccounts();
  console.log(`  Comptes joueurs : ${accounts.kind}`);
  console.log(`  Relais vocal (TURN) : ${ICE_SERVERS.length > 1 ? 'activé' : 'non configuré (TURN_USER / TURN_PASS)'}`);
  if (!process.env.DATABASE_URL && process.env.RENDER) console.warn('  ⚠ Pas de DATABASE_URL : les comptes seront effacés à chaque redémarrage du serveur !');
  httpServer.listen(PORT, onListen);
})().catch(e => { console.error('Impossible d\'ouvrir la base des comptes :', e.message); process.exit(1); });
async function onListen() {
  const ips = lanIPs();
  console.log('\n  🐺  Le Loup de Brumeval — serveur lancé !\n');
  console.log(`  Sur cet ordinateur :      http://localhost:${PORT}`);
  for (const ip of ips) console.log(`  Amis sur le même réseau : http://${ip}:${PORT}`);
  console.log('\n  Ctrl+C pour arrêter.\n');
}

