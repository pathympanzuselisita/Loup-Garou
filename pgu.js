// Connexion avec le profil PGU (Pathy's Gaming Universe).
// Le launcher PGU ouvre Les Loups de Brumeval avec un « badge » signé dans l'adresse (#pgu=…) ; on vérifie ici sa signature
// avec la clé publique du launcher, puis le joueur est connecté à son compte du jeu (créé au premier passage).
//
// Variable d'environnement facultative : PGU_URL (adresse du launcher, par défaut ci-dessous).
const crypto = require('crypto');

const PGU_URL = (process.env.PGU_URL || 'https://pathysgaminguniverse.netlify.app').replace(/\/+$/, '');
const GAME = 'loups';

let keyP = null;
function publicKey() {
  if (!keyP) keyP = fetch(`${PGU_URL}/api/public-key`, { signal: AbortSignal.timeout(10000) })
    .then(r => { if (!r.ok) throw new Error(`clé PGU : HTTP ${r.status}`); return r.json(); })
    .then(j => crypto.createPublicKey({ key: Buffer.from(j.key, 'base64'), format: 'der', type: 'spki' }))
    .catch(e => { keyP = null; throw e; });
  return keyP;
}

const used = new Map(); // badges déjà utilisés (usage unique)
async function verify(token) {
  const [p, s] = String(token || '').split('.');
  if (!p || !s || p.length > 2000) return null;
  const key = await publicKey();
  if (!crypto.verify(null, Buffer.from(p), key, Buffer.from(s, 'base64url'))) return null;
  let c; try { c = JSON.parse(Buffer.from(p, 'base64url').toString()); } catch { return null; }
  if (c.iss !== 'pgu' || c.aud !== GAME || !(c.exp * 1000 > Date.now()) || typeof c.sub !== 'string' || typeof c.name !== 'string') return null;
  const now = Date.now();
  for (const [k, exp] of used) if (exp < now) used.delete(k);
  if (used.has(c.jti)) return null;
  used.set(c.jti, c.exp * 1000);
  return c;
}

// Photo du profil PGU (uniquement depuis le launcher, jamais une autre adresse)
async function fetchAvatar(url) {
  if (typeof url !== 'string' || !url.startsWith(`${PGU_URL}/api/avatar/`)) return null;
  const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!r.ok) return null;
  const buf = Buffer.from(await r.arrayBuffer());
  return buf.length <= 200 * 1024 ? buf : null;
}

module.exports = { PGU_URL, GAME, verify, fetchAvatar };
