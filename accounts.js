'use strict';
// =====================================================================
//  Comptes joueurs : pseudo + mot de passe, sessions, XP et niveaux.
//  Stockage : PostgreSQL si DATABASE_URL est défini (en ligne),
//             sinon un fichier JSON local (data/accounts.json).
// =====================================================================
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const SESSION_DAYS = 30;

// ----------------------------------------------------------- niveaux
// XP nécessaire pour passer du niveau n au niveau n+1 : 100 + 50 × (n − 1)
function levelInfo(xp) {
  let level = 1, need = 100, rest = xp;
  while (rest >= need) { rest -= need; level++; need = 100 + 50 * (level - 1); }
  return { level, xp, into: rest, need };
}
// Gains d'XP en fin de partie
const XP = { played: 20, win: 40, survived: 10 };

// Skins : accessoires portés par le personnage, débloqués en montant de niveau
// (la couleur du joueur ne change pas : on le reconnaît toujours).
const SKINS = [
  { id: 'classique', name: 'Classique', icon: '🙂', level: 1 },
  { id: 'paille', name: 'Chapeau de paille', icon: '👒', level: 2 },
  { id: 'bucheron', name: 'Bûcheron', icon: '🧣', level: 3 },
  { id: 'capuche', name: 'Cape à capuche', icon: '🧥', level: 4 },
  { id: 'plume', name: 'Chapeau à plume', icon: '🪶', level: 5 },
  { id: 'fleurs', name: 'Couronne de fleurs', icon: '🌸', level: 6 },
  { id: 'noble', name: 'Haut-de-forme', icon: '🎩', level: 8 },
  { id: 'roi', name: 'Couronne royale', icon: '👑', level: 10 },
  { id: 'heros', name: 'Super-héros', icon: '🦸', level: 12 },
  { id: 'armure', name: 'Armure high-tech', icon: '🤖', level: 14 },
  { id: 'lune', name: 'Lune de sang', icon: '🌕', level: 15 },
  { id: 'toon', name: 'Cartoon', icon: '👀', level: 18 },
  { id: 'aura', name: "Guerrier à l'aura", icon: '🔥', level: 20 },
  { id: 'degarni', name: 'Polo et crâne dégarni', icon: '👨‍🦲', level: 22 },
  { id: 'afro', name: 'Afro bleue et perles rouges', icon: '💙', level: 24 },
  { id: 'tetine', name: 'Bébé à la tétine', icon: '🍼', level: 26 },
  { id: 'perles', name: 'Mini-robe et perles', icon: '👗', level: 28 },
  { id: 'piques', name: 'Cheveux en piques', icon: '👕', level: 30 },
];
const skinOk = (id, level) => SKINS.some(k => k.id === id && k.level <= level);

// ------------------------------------------------------ mots de passe
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}
function checkPassword(password, user) {
  const { hash } = hashPassword(password, user.salt);
  const a = Buffer.from(hash, 'hex'), b = Buffer.from(user.hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ----------------------------------------------------------- stockage
function fileStore() {
  const dir = path.join(__dirname, 'data'), file = path.join(dir, 'accounts.json');
  let db = { users: {}, sessions: {} };
  try { db = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { /* nouveau fichier */ }
  let saveTimer = null;
  const save = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(file + '.tmp', JSON.stringify(db));
      fs.renameSync(file + '.tmp', file);
    }, 200);
  };
  return {
    kind: 'fichier local',
    async userByName(nameLower) { return Object.values(db.users).find(u => u.name_lower === nameLower) || null; },
    async userById(id) { return db.users[id] || null; },
    async userByPgu(pguId) { return Object.values(db.users).find(u => u.pgu_id === pguId) || null; },
    async usersByPgu(ids) { return Object.values(db.users).filter(u => u.pgu_id && ids.includes(u.pgu_id)); },
    async createUser(u) { db.users[u.id] = u; save(); return u; },
    async updateUser(id, f) { Object.assign(db.users[id], f); save(); },
    async deleteUser(id) { delete db.users[id]; for (const [t, s] of Object.entries(db.sessions)) if (s.user_id === id) delete db.sessions[t]; save(); },
    async createSession(token, userId, expires) { db.sessions[token] = { user_id: userId, expires_at: expires }; save(); },
    async session(token) { const s = db.sessions[token]; return s && new Date(s.expires_at) > new Date() ? s : null; },
    async deleteSession(token) { delete db.sessions[token]; save(); },
  };
}

async function pgStore(url) {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: url, max: 5 });
  // DB_SCHEMA : isole les tables du jeu dans leur propre schéma (base partagée avec un autre jeu)
  const schema = (process.env.DB_SCHEMA || '').replace(/[^a-z0-9_]/gi, '').toLowerCase();
  if (schema) await pool.query(`CREATE SCHEMA IF NOT EXISTS ${schema}`);
  const T = n => (schema ? `${schema}.${n}` : n);
  const USERS = T('users'), SESSIONS = T('sessions');
  await pool.query(`CREATE TABLE IF NOT EXISTS ${USERS} (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, name_lower TEXT UNIQUE NOT NULL,
    hash TEXT NOT NULL, salt TEXT NOT NULL, xp INTEGER NOT NULL DEFAULT 0,
    games INTEGER NOT NULL DEFAULT 0, wins INTEGER NOT NULL DEFAULT 0,
    skin TEXT NOT NULL DEFAULT 'classique', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await pool.query(`CREATE TABLE IF NOT EXISTS ${SESSIONS} (
    token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES ${USERS}(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL)`);
  await pool.query(`DELETE FROM ${SESSIONS} WHERE expires_at < now()`);
  // Profil PGU (Pathy's Gaming Universe) relié au compte
  await pool.query(`ALTER TABLE ${USERS} ADD COLUMN IF NOT EXISTS pgu_id TEXT`);
  await pool.query(`ALTER TABLE ${USERS} ADD COLUMN IF NOT EXISTS pgu_friends TEXT`);
  await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS users_pgu ON ${USERS} (pgu_id)`);
  const one = async (q, v) => (await pool.query(q, v)).rows[0] || null;
  return {
    kind: schema ? `PostgreSQL (schéma ${schema})` : 'PostgreSQL',
    userByName: n => one(`SELECT * FROM ${USERS} WHERE name_lower = $1`, [n]),
    userById: id => one(`SELECT * FROM ${USERS} WHERE id = $1`, [id]),
    userByPgu: pguId => one(`SELECT * FROM ${USERS} WHERE pgu_id = $1`, [pguId]),
    async usersByPgu(ids) { return (await pool.query(`SELECT * FROM ${USERS} WHERE pgu_id = ANY($1::text[])`, [ids])).rows; },
    async createUser(u) {
      await pool.query(`INSERT INTO ${USERS} (id, name, name_lower, hash, salt, pgu_id) VALUES ($1,$2,$3,$4,$5,$6)`, [u.id, u.name, u.name_lower, u.hash, u.salt, u.pgu_id || null]);
      return u;
    },
    async deleteUser(id) { await pool.query(`DELETE FROM ${USERS} WHERE id = $1`, [id]); }, // sessions supprimées en cascade
    async updateUser(id, f) {
      const keys = Object.keys(f).filter(k => ['xp', 'games', 'wins', 'skin', 'name', 'name_lower', 'pgu_friends'].includes(k));
      if (!keys.length) return;
      await pool.query(`UPDATE ${USERS} SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1`, [id, ...keys.map(k => f[k])]);
    },
    async createSession(token, userId, expires) { await pool.query(`INSERT INTO ${SESSIONS} VALUES ($1,$2,$3)`, [token, userId, expires]); },
    session: t => one(`SELECT * FROM ${SESSIONS} WHERE token = $1 AND expires_at > now()`, [t]),
    async deleteSession(t) { await pool.query(`DELETE FROM ${SESSIONS} WHERE token = $1`, [t]); },
  };
}

// ------------------------------------------------------------- API
async function openAccounts() {
  const store = process.env.DATABASE_URL ? await pgStore(process.env.DATABASE_URL) : fileStore();

  const publicUser = u => ({ id: u.id, name: u.name, skin: u.skin || 'classique', games: u.games || 0, wins: u.wins || 0, ...levelInfo(u.xp || 0) });
  async function newSession(user) {
    const token = crypto.randomBytes(32).toString('hex');
    await store.createSession(token, user.id, new Date(Date.now() + SESSION_DAYS * 864e5).toISOString());
    return { token, user: publicUser(user) };
  }

  // anti-force brute : 10 échecs max par adresse IP / 10 min
  const fails = new Map();
  const blocked = ip => { const f = fails.get(ip); return f && f.n >= 10 && Date.now() - f.t < 10 * 60e3; };
  const fail = ip => { const f = fails.get(ip); if (!f || Date.now() - f.t > 10 * 60e3) fails.set(ip, { n: 1, t: Date.now() }); else f.n++; };

  return {
    kind: store.kind,
    SKINS,
    levelInfo,
    async register(name, password, ip) {
      name = String(name || '').trim();
      password = String(password || '');
      if (!/^[A-Za-zÀ-ÿ0-9_-]{3,16}$/.test(name)) throw new Error('Pseudo : 3 à 16 caractères (lettres, chiffres, - ou _).');
      if (password.length < 6 || password.length > 100) throw new Error('Mot de passe : au moins 6 caractères.');
      if (blocked(ip)) throw new Error('Trop de tentatives, réessayez dans quelques minutes.');
      if (await store.userByName(name.toLowerCase())) throw new Error('Ce pseudo est déjà pris.');
      const { hash, salt } = hashPassword(password);
      const user = await store.createUser({ id: 'u' + crypto.randomBytes(9).toString('hex'), name, name_lower: name.toLowerCase(), hash, salt, xp: 0, games: 0, wins: 0, skin: 'classique' });
      return newSession(user);
    },
    async login(name, password, ip) {
      if (blocked(ip)) throw new Error('Trop de tentatives, réessayez dans quelques minutes.');
      const user = await store.userByName(String(name || '').trim().toLowerCase());
      if (!user || !checkPassword(String(password || ''), user)) { fail(ip); throw new Error('Pseudo ou mot de passe incorrect.'); }
      return newSession(user);
    },
    async resume(token) {
      const s = token && await store.session(String(token));
      const user = s && await store.userById(s.user_id);
      return user ? publicUser(user) : null;
    },
    async logout(token) { if (token) await store.deleteSession(String(token)); },

    // Connexion avec un badge PGU vérifié (voir pgu.js) : compte créé au premier passage, pseudo et amis repris de PGU
    async pguLogin(c) {
      const NAME = /^[A-Za-zÀ-ÿ0-9_-]{3,16}$/;
      const freeName = async (base, selfId) => {
        let name = NAME.test(base) ? base : 'Joueur', i = 1;
        for (;;) {
          const other = await store.userByName(name.toLowerCase());
          if (!other || other.id === selfId) return name;
          const n = String(++i); name = base.slice(0, 16 - n.length) + n; // déjà pris ici : Pathy -> Pathy2
        }
      };
      let user = await store.userByPgu(c.sub);
      if (!user) {
        const name = await freeName(c.name);
        const { hash, salt } = hashPassword(crypto.randomBytes(24).toString('hex')); // pas de mot de passe propre au jeu
        user = await store.createUser({ id: 'u' + crypto.randomBytes(9).toString('hex'), name, name_lower: name.toLowerCase(), hash, salt, xp: 0, games: 0, wins: 0, skin: 'classique', pgu_id: c.sub });
      } else if (user.name !== c.name) { // pseudo changé sur PGU
        const name = await freeName(c.name, user.id);
        if (name !== user.name) { await store.updateUser(user.id, { name, name_lower: name.toLowerCase() }); user = { ...user, name, name_lower: name.toLowerCase() }; }
      }
      if (Array.isArray(c.friends)) await store.updateUser(user.id, { pgu_friends: JSON.stringify(c.friends.filter(x => typeof x === 'string' && x.length <= 64).slice(0, 300)) });
      return newSession(user);
    },
    // Amis PGU qui ont déjà un compte dans le jeu (+ nombre de ceux qui ne sont pas encore venus)
    async pguFriends(userId) {
      const u = await store.userById(userId);
      let ids = []; try { ids = JSON.parse(u?.pgu_friends || '[]'); } catch (e) { /* liste vide */ }
      if (!ids.length) return { friends: [], missing: 0 };
      const rows = await store.usersByPgu(ids);
      return { friends: rows.map(publicUser).sort((a, b) => a.name.localeCompare(b.name, 'fr')), missing: ids.length - rows.length };
    },
    // Supprimer son compte (confirmation : retaper son pseudo)
    async deleteAccount(userId, confirm) {
      const u = await store.userById(userId);
      if (!u) throw new Error('Compte introuvable.');
      if (String(confirm || '').trim().toLowerCase() !== u.name.toLowerCase()) throw new Error('Tapez votre pseudo exactement pour confirmer.');
      await store.deleteUser(userId);
    },
    // choisir son skin (seulement s'il est débloqué à son niveau)
    async setSkin(userId, skin) {
      const u = await store.userById(userId);
      if (!u) throw new Error('Compte introuvable.');
      const lv = levelInfo(u.xp || 0).level;
      if (!skinOk(skin, lv)) throw new Error('Ce skin n\'est pas encore débloqué.');
      await store.updateUser(userId, { skin });
      return publicUser({ ...u, skin });
    },
    // fin de partie : ajoute l'XP et renvoie { user, gained, levelUp }
    async reward(userId, { won, survived }) {
      const u = await store.userById(userId);
      if (!u) return null;
      const gained = XP.played + (won ? XP.win : 0) + (survived ? XP.survived : 0);
      const before = levelInfo(u.xp || 0).level;
      const f = { xp: (u.xp || 0) + gained, games: (u.games || 0) + 1, wins: (u.wins || 0) + (won ? 1 : 0) };
      await store.updateUser(userId, f);
      const user = publicUser({ ...u, ...f });
      const unlocked = SKINS.filter(k => k.level > before && k.level <= user.level);
      return { user, gained, levelUp: user.level > before, unlocked };
    },
  };
}

module.exports = { openAccounts, levelInfo, SKINS, skinOk };
