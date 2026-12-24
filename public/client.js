/* global io */
import { createScene } from './scene3d.js';
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const socket = io();
let myId = null;      // = identifiant du compte
let account = null;   // { id, name, level, xp, into, need, games, wins, skin }
let token = null;
try { token = localStorage.getItem('lg-token'); } catch (e) { /* ignore */ }

let CFG = null;        // infos statiques envoyées par le serveur
let S = null;          // dernier état reçu
let clockOffset = 0;
const me = { x: 1200, y: 900 };
const others = new Map(); // id -> {x,y,tx,ty}
let visible = new Set();
const bubbles = new Map(); // id -> {text, until}
const keys = new Set();
let joined = false;
// écran tactile (téléphone / tablette) : commandes au doigt
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
if (isTouch) document.body.classList.add('touch');
const roomBtnText = () => isTouch ? `🔑 ${roomCode}` : `🔑 Salon ${roomCode} · 📋 Copier le lien`;

// ------------------------------------------------------------ connexion
// ---- salons : code dans l'URL (?salon=ABCD) pour inviter ses amis
let roomCode = (new URLSearchParams(location.search).get('salon') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
if (roomCode) {
  $('#codeIn').value = roomCode;
  $('#inviteHint').hidden = false;
  $('#inviteHint').textContent = `🎟️ Vous êtes invité dans le salon ${roomCode} : connectez-vous puis cliquez sur « Rejoindre ».`;
}
function loginError(msg) { const el = $('#loginErr'); el.textContent = msg || ''; el.hidden = !msg; }

// ---- comptes : connexion avec le profil PGU (Play Games Universe)
// Le launcher PGU ouvre le jeu avec un badge signé (#pgu=…), échangé ici contre une session.
let PGU_URL = 'https://playgamesuniverse.netlify.app';
const pguReady = fetch('/api/pgu').then(r => r.json()).then(c => { PGU_URL = c.url; }).catch(() => {});
let pguBadge = (/[#&]pgu=([A-Za-z0-9_\-.]+)/.exec(location.hash) || [])[1] || null;
if (pguBadge) history.replaceState(null, '', location.pathname + location.search); // le badge ne reste pas dans l'adresse
$('#pguBtn').onclick = async () => { await pguReady; location.href = `${PGU_URL}/?connect=loups`; };
function showAuth() { $('#authBox').hidden = false; $('#homeBox').hidden = true; }
function renderAccount() {
  if (!account) return;
  $('#accName').textContent = '👤 ' + account.name;
  $('#accLv').textContent = 'Niveau ' + account.level;
  $('#accXp').style.width = Math.round(account.into / account.need * 100) + '%';
  $('#accStats').textContent = `${account.into} / ${account.need} XP vers le niveau ${account.level + 1} · ${account.games} partie${account.games > 1 ? 's' : ''} · ${account.wins} victoire${account.wins > 1 ? 's' : ''}`;
}
function signedIn(user) {
  account = user; myId = user.id;
  $('#authBox').hidden = true; $('#homeBox').hidden = false;
  loginError('');
  renderAccount();
}
socket.on('account', user => { account = user; renderAccount(); });
$('#logoutBtn').onclick = () => {
  socket.emit('logout', token, () => {});
  token = null; account = null;
  try { localStorage.removeItem('lg-token'); } catch (e) { /* ignore */ }
  showAuth();
};

function join(code) {
  if (!account) return showAuth();
  code = String(code || '').toUpperCase().replace(/[^A-Z]/g, '');
  if (code.length !== 4) { loginError('Le code d\'un salon fait 4 lettres.'); return $('#codeIn').focus(); }
  loginError('');
  roomCode = code;
  joined = true;
  socket.emit('join', { room: code });
}
$('#codeIn').addEventListener('keydown', e => { if (e.key === 'Enter') join($('#codeIn').value); });
$('#codeIn').addEventListener('input', e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4); });
$('#joinBtn').onclick = () => join($('#codeIn').value);
$('#createBtn').onclick = () => {
  socket.emit('create-room', res => {
    if (!res || res.error) return loginError(res ? res.error : 'Erreur du serveur.');
    join(res.code);
  });
};
socket.on('join-error', msg => { joined = false; loginError(msg); });
// à chaque (re)connexion : badge PGU éventuel, puis on reprend la session, puis le salon si on y était
socket.on('connect', () => {
  if (pguBadge) {
    const b = pguBadge; pguBadge = null;
    return socket.emit('pgu-login', b, res => {
      if (!res || res.error) { loginError(res ? res.error : 'Erreur du serveur.'); return showAuth(); }
      token = res.token;
      try { localStorage.setItem('lg-token', token); } catch (err) { /* ignore */ }
      signedIn(res.user);
      if (roomCode) join(roomCode);
    });
  }
  if (!token) return showAuth();
  socket.emit('resume', token, res => {
    if (!res || res.error) {
      token = null; try { localStorage.removeItem('lg-token'); } catch (e) { /* ignore */ }
      if (joined) location.reload();
      return showAuth();
    }
    signedIn(res.user);
    devResume();
    if (joined) socket.emit('join', { room: roomCode });
  });
});
// ---- supprimer son compte (confirmation : retaper son pseudo)
$('#deleteBtn').onclick = () => {
  if (!account) return;
  const c = prompt(`Supprimer définitivement votre compte (niveau, XP, victoires) ? Votre profil PGU n'est pas touché.\n\nTapez « ${account.name} » pour confirmer :`);
  if (c === null) return;
  socket.emit('delete-account', c, res => {
    if (!res || res.error) return loginError(res ? res.error : 'Erreur du serveur.');
    token = null; account = null;
    try { localStorage.removeItem('lg-token'); } catch (e) { /* ignore */ }
    showAuth(); loginError(''); alert('Votre compte a été supprimé.');
  });
};

// ---- amis PGU : qui est connecté, dans quel salon ; rejoindre / inviter
let friendsTimer = null;
function closeFriends() { $('#friendsModal').hidden = true; clearInterval(friendsTimer); }
function openFriends() { $('#friendsModal').hidden = false; renderFriends(); clearInterval(friendsTimer); friendsTimer = setInterval(renderFriends, 8000); }
function renderFriends() {
  socket.emit('pgu-friends', null, d => {
    const card = $('#friendsCard');
    if (!d || d.error) { card.innerHTML = `<p>${esc(d ? d.error : 'Erreur du serveur.')}</p><button class="small" data-close>Fermer</button>`; return; }
    const inRoom = joined && roomCode;
    const rows = d.friends.sort((a, b) => b.online - a.online).map(f => {
      const st = !f.online ? 'hors ligne' : f.room ? `dans le salon ${f.room}` : 'en ligne';
      const btn = inRoom && f.online && f.room !== roomCode ? `<button class="small" data-invite="${esc(f.id)}">Inviter</button>`
        : !inRoom && f.room ? `<button class="small primary" data-join="${esc(f.room)}">Rejoindre</button>` : '';
      return `<div class="friend-row"><span class="dot ${f.online ? 'on' : ''}"></span><div class="friend-info"><b>${esc(f.name)}</b><small>Niveau ${f.level} · ${st}</small></div>${btn}</div>`;
    }).join('');
    card.innerHTML = `<h3>👥 Amis PGU</h3><p class="pgu-hint">${inRoom ? `Invitez vos amis connectés dans le salon ${roomCode}.` : 'Vos amis de Play Games Universe qui jouent au Loup de Brumeval.'}</p>
      <div class="friends-list">${rows || '<p class="pgu-hint">Aucun de vos amis PGU n\'a encore joué au Loup de Brumeval.</p>'}</div>
      ${d.missing ? `<p class="pgu-hint">${d.missing} ami${d.missing > 1 ? 's' : ''} PGU ${d.missing > 1 ? 'n\'ont' : 'n\'a'} pas encore de compte ici.</p>` : ''}
      <div class="pgu-actions"><button class="small" data-pgu>Ajouter des amis sur PGU ↗</button><button class="small" data-close>Fermer</button></div>`;
  });
}
$('#friendsCard').addEventListener('click', e => {
  const t = e.target.closest('button'); if (!t) return;
  if (t.dataset.close !== undefined) return closeFriends();
  if (t.dataset.pgu !== undefined) return pguReady.then(() => window.open(PGU_URL, '_blank', 'noopener'));
  if (t.dataset.join) { closeFriends(); return join(t.dataset.join); }
  if (t.dataset.invite) socket.emit('pgu-invite', t.dataset.invite, res => { t.textContent = res && !res.error ? (res.sent ? 'Invité ✓' : 'Indisponible') : (res ? res.error : 'Erreur'); });
});
$('#friendsModal').onclick = e => { if (e.target.id === 'friendsModal') closeFriends(); };
$('#friendsBtn').onclick = openFriends;

// ---------------------------------------------------------------- graphismes
// Auto (par défaut) : le jeu baisse lui-même la qualité s'il rame (petit ordinateur)
const GFX_NAMES = ['Basse', 'Moyenne', 'Élevée'];
function gfxPref() {
  let v = 'auto'; try { v = localStorage.getItem('lg-gfx') || 'auto'; } catch (e) { /* ignore */ }
  return v === 'auto' ? 'auto' : Math.max(0, Math.min(2, +v || 0));
}
function showGfxNow() {
  $('#gfxNow').textContent = scene3d ? `Qualité actuelle : ${GFX_NAMES[scene3d.quality].toLowerCase()}.` : '';
}
// petit ordinateur (qualité basse) : interface sans flou, plus légère à dessiner
function syncFx() { document.body.classList.toggle('lowfx', scene3d ? scene3d.quality === 0 : gfxPref() === 0); }
document.body.classList.toggle('lowfx', gfxPref() === 0); // au démarrage (la scène 3D n'existe pas encore)
$('#gfxSel').value = String(gfxPref());
$('#gfxSel').onchange = () => {
  const v = $('#gfxSel').value;
  try { localStorage.setItem('lg-gfx', v); } catch (e) { /* ignore */ }
  if (scene3d) { scene3d.autoQuality = v === 'auto'; if (v !== 'auto') scene3d.setQuality(+v); }
  showGfxNow(); syncFx();
};
// ---------------------------------------------------------------- caméra suivie / libre
function camPref() { try { return localStorage.getItem('lg-cam') || 'follow'; } catch (e) { return 'follow'; } }
$('#camSel').onchange = () => {
  const v = $('#camSel').value;
  try { localStorage.setItem('lg-cam', v); } catch (e) { /* ignore */ }
  if (scene3d) scene3d.camFollow = v === 'follow';
};

// ---------------------------------------------------------------- choix du micro
function micPref() { try { return localStorage.getItem('lg-mic') || ''; } catch (e) { return ''; } }
function micAudio(useDefault) {
  const id = useDefault ? '' : micPref();
  return { echoCancellation: true, noiseSuppression: true, autoGainControl: true, ...(id ? { deviceId: { exact: id } } : {}) };
}
// le micro choisi ; s'il a été débranché, celui par défaut
async function getMic() {
  try { return await navigator.mediaDevices.getUserMedia({ audio: micAudio() }); }
  catch (e) { if (micPref() && e.name !== 'NotAllowedError') return navigator.mediaDevices.getUserMedia({ audio: micAudio(true) }); throw e; }
}
async function fillMics() {
  const sel = $('#micSel'), note = $('#micNote');
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
    sel.disabled = true; note.textContent = 'Le micro ne marche qu\'en https.'; return;
  }
  let mics = [];
  try { mics = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput' && d.deviceId !== 'default' && d.deviceId !== 'communications'); } catch (e) { /* ignore */ }
  const pref = micPref(), named = mics.some(d => d.label);
  sel.innerHTML = '<option value="">Micro par défaut</option>' + mics.map((d, i) =>
    `<option value="${esc(d.deviceId)}">${esc(d.label || `Micro ${i + 1}`)}</option>`).join('');
  sel.value = mics.some(d => d.deviceId === pref) ? pref : '';
  const cur = voice.track && voice.track.label;
  note.textContent = !mics.length ? 'Aucun micro trouvé : branchez-en un puis rouvrez les Paramètres.'
    : !named ? 'Appuyez sur « Tester » pour autoriser le micro et voir le nom de chacun.'
    : cur ? `Micro utilisé en jeu : ${cur}.` : 'Parlez après « Tester » : la barre doit bouger.';
}
// test du micro : une barre qui bouge quand on parle
const micTest = { stream: null, an: null, ctx: null, timer: 0 };
function stopMicTest() {
  if (micTest.stream) micTest.stream.getTracks().forEach(t => t.stop());
  if (micTest.ctx) micTest.ctx.close().catch(() => {});
  micTest.stream = micTest.an = micTest.ctx = null;
  $('#micTest').textContent = '🎤 Tester';
}
async function startMicTest() {
  stopMicTest();
  try {
    micTest.stream = await getMic();
    micTest.ctx = new (window.AudioContext || window.webkitAudioContext)();
    const src = micTest.ctx.createMediaStreamSource(micTest.stream);
    const an = micTest.ctx.createAnalyser(); an.fftSize = 512; src.connect(an);
    micTest.an = { an, buf: new Uint8Array(an.fftSize) };
    $('#micTest').textContent = '⏹️ Arrêter';
    fillMics();
  } catch (e) {
    $('#micNote').textContent = 'Micro refusé ou introuvable : autorisez le micro dans le navigateur (icône à gauche de l\'adresse).';
  }
}
$('#micTest').onclick = () => (micTest.stream ? stopMicTest() : startMicTest());
$('#micSel').onchange = async () => {
  try { localStorage.setItem('lg-mic', $('#micSel').value); } catch (e) { /* ignore */ }
  if (micTest.stream) startMicTest();
  if (voice.on) {
    try { await openMic(); addLog(`🎙️ Micro changé : ${voice.track.label || 'micro par défaut'}.`, 'sys'); }
    catch (e) { addLog('🎙️ Impossible d\'ouvrir ce micro : choisissez-en un autre dans les Paramètres.', 'sys warnm'); }
  }
};
if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) navigator.mediaDevices.addEventListener('devicechange', () => { if (!$('#settingsModal').hidden) fillMics(); });
function micMeter() {
  if ($('#settingsModal').hidden) return;
  const a = micTest.an || (voice.on && voice.track && !voice.muted ? voice.localAn : null);
  $('#micBar').style.width = `${Math.min(100, level(a) * 400)}%`;
  requestAnimationFrame(micMeter);
}

// ---------------------------------------------------------------- volume des autres joueurs
// volume général des voix + un réglage par joueur (retenu par nom), de 0 à 200 %
const volPrefs = (() => { try { return JSON.parse(localStorage.getItem('lg-vol')) || {}; } catch (e) { return {}; } })();
volPrefs.all = volPrefs.all ?? 100; volPrefs.p = volPrefs.p || {};
const saveVol = () => { try { localStorage.setItem('lg-vol', JSON.stringify(volPrefs)); } catch (e) { /* ignore */ } };
const peerName = id => (P(id) || {}).name || '';
function volFactor(id) {
  if (voice.anon.has(id)) return volPrefs.all / 100; // voix anonyme (Petite Fille) : pas de réglage par joueur qui trahirait le loup
  const n = peerName(id), per = n && volPrefs.p[n] != null ? volPrefs.p[n] : 100;
  return (volPrefs.all / 100) * (per / 100);
}
$('#volAll').oninput = () => {
  volPrefs.all = +$('#volAll').value; $('#volAllLbl').textContent = `${volPrefs.all} %`;
  saveVol(); routeVoice();
};
let volListKey = '';
function fillVolPlayers(force) {
  const ids = [...voice.peers.keys()].filter(id => peerName(id) && !voice.anon.has(id));
  const key = ids.map(peerName).join('|');
  if (!force && key === volListKey) return;
  volListKey = key;
  $('#volNote').textContent = ids.length ? 'Réglez chaque joueur (0 % = vous ne l\'entendez plus).'
    : voice.on ? 'Aucun autre joueur n\'a activé son micro pour l\'instant.'
    : 'Activez 🎙️ Micro en jeu : les joueurs qui parlent apparaîtront ici pour régler leur volume un par un.';
  $('#volPlayers').innerHTML = ids.map(id => {
    const n = peerName(id), v = volPrefs.p[n] ?? 100;
    return `<div class="vol-row" data-n="${esc(n)}"><span class="vol-name">${esc(n)}</span>
      <input type="range" min="0" max="200" step="5" value="${v}"><b>${v} %</b>
      <button class="small" type="button" title="Couper / remettre">${v ? '🔊' : '🔇'}</button></div>`;
  }).join('');
  for (const row of $('#volPlayers').children) {
    const n = row.dataset.n, r = row.querySelector('input'), lbl = row.querySelector('b'), b = row.querySelector('button');
    const set = v => {
      if (v === 100) delete volPrefs.p[n]; else volPrefs.p[n] = v;
      r.value = v; lbl.textContent = `${v} %`; b.textContent = v ? '🔊' : '🔇';
      saveVol(); routeVoice();
    };
    r.oninput = () => set(+r.value);
    b.onclick = () => { if (+r.value) { row.dataset.prev = r.value; set(0); } else set(+row.dataset.prev || 100); };
  }
}
setInterval(() => { if (!$('#settingsModal').hidden) fillVolPlayers(); }, 1000);

const openSettings = () => { $('#gfxSel').value = String(gfxPref()); $('#camSel').value = camPref(); showGfxNow(); fillMics();
  $('#volAll').value = volPrefs.all; $('#volAllLbl').textContent = `${volPrefs.all} %`; fillVolPlayers(true);
  $('#settingsModal').hidden = false; micMeter(); };
const closeSettings = () => { $('#settingsModal').hidden = true; stopMicTest(); };
$('#settingsBtn').onclick = openSettings;
$('#settingsBtnGame').onclick = openSettings;
$('#settingsClose').onclick = closeSettings;
$('#settingsModal').onclick = e => { if (e.target.id === 'settingsModal') closeSettings(); };

// ---------------------------------------------------------------- skins
let skinList = null;
function renderSkins(msg = '') {
  const card = $('#skinsCard'), lv = account ? account.level : 1, cur = account && account.skin || 'classique';
  card.innerHTML = `<h3>🎭 Skins</h3><p class="skin-sub">Montez de niveau pour débloquer de nouveaux accessoires. Vous êtes niveau <b>${lv}</b>.</p><div class="skin-grid"></div><p class="err skin-err" ${msg ? '' : 'hidden'}></p><button class="small" type="button" id="skinsClose">Fermer</button>`;
  if (msg) card.querySelector('.skin-err').textContent = msg;
  const grid = card.querySelector('.skin-grid');
  for (const k of skinList || []) {
    const locked = k.level > lv, b = document.createElement('button');
    b.type = 'button'; b.className = 'skin' + (k.id === cur ? ' on' : '') + (locked ? ' locked' : '');
    b.innerHTML = `<span class="skin-ic">${locked ? '🔒' : k.icon}</span><span class="skin-nm"></span><span class="skin-lv">${k.id === cur ? '✔ Équipé' : locked ? 'Niveau ' + k.level : 'Choisir'}</span>`;
    b.querySelector('.skin-nm').textContent = k.name;
    b.disabled = locked;
    b.onclick = () => socket.emit('set-skin', k.id, r => {
      if (r && r.user) { account = r.user; renderAccount(); renderSkins(); } else renderSkins((r && r.error) || 'Impossible de changer de skin.');
    });
    grid.appendChild(b);
  }
  $('#skinsClose').onclick = () => { $('#skinsModal').hidden = true; };
}
$('#skinsBtn').onclick = () => {
  $('#skinsModal').hidden = false; renderSkins();
  if (!skinList) socket.emit('skins', null, r => { skinList = r && r.skins || []; renderSkins(); });
};
$('#skinsModal').onclick = e => { if (e.target.id === 'skinsModal') $('#skinsModal').hidden = true; };
$('#inviteBtn').onclick = openFriends;
socket.on('pgu-invite', inv => {
  const c = $('#inviteCard');
  c.innerHTML = `<div><b>${esc(inv.from)} vous invite</b><small>Salon ${esc(inv.code)}</small></div><button class="small primary" id="invYes">Rejoindre</button><button class="small" id="invNo">Plus tard</button>`;
  c.hidden = false; clearTimeout(c._t); c._t = setTimeout(() => { c.hidden = true; }, 30000);
  $('#invNo').onclick = () => { c.hidden = true; };
  $('#invYes').onclick = () => {
    c.hidden = true;
    if (joined) location.href = `${location.pathname}?salon=${inv.code}`; // on quitte le salon actuel pour celui de l'ami
    else join(inv.code);
  };
});

function inviteLink() { return `${location.origin}${location.pathname}?salon=${roomCode}`; }
$('#roomBtn').onclick = async () => {
  try { await navigator.clipboard.writeText(inviteLink()); $('#roomBtn').textContent = '✅ Lien copié !'; }
  catch (e) { prompt('Lien d\'invitation :', inviteLink()); }
  setTimeout(() => { $('#roomBtn').textContent = roomBtnText(); }, 2000);
};
$('#leaveBtn').onclick = () => { if (confirm('Quitter ce salon ?')) location.href = location.pathname; };
// indicateur de connexion
socket.on('disconnect', () => { if (joined) { $('#netLbl').hidden = false; } });
socket.on('welcome', cfg => {
  document.body.classList.add('ingame');
  $('#netLbl').hidden = true;
  CFG = cfg;
  roomCode = cfg.room;
  history.replaceState(null, '', `?salon=${roomCode}`);
  $('#roomBtn').textContent = roomBtnText();
  document.title = `Salon ${roomCode} — Le Loup de Brumeval`;
  setTimeout(rejoinVoice, 300); // vocal : (re)branché une fois dans le salon
  $('#login').hidden = true;
  $('#game').hidden = false;
  if (!scene3d) scene3d = createScene(cv, cfg, { mobile: isTouch, quality: gfxPref(), camFollow: camPref() === 'follow', onQuality: (lv, fps) => {
    addLog(`🖥️ Le jeu ralentissait (${fps} images/s) : graphismes passés en qualité ${GFX_NAMES[lv].toLowerCase()} pour rester fluide.`, 'sys');
    syncFx();
  }, onPick: id => {
    // pendant le vote : cliquer sur un joueur = voter contre lui
    if (S && S.phase === 'vote' && S.me.alive && P(id)?.alive) socket.emit('vote', id); // on peut voter contre soi-même
    if (S && S.phase === 'mayor' && S.me.alive && P(id)?.alive) socket.emit('vote', id); // élection : on peut voter pour soi
    if (S && S.phase === 'heir' && S.heirFrom === myId && P(id)?.alive) socket.emit('mayor-heir', id);
  } });
  syncFx();
  window.dbg = { get S() { return S; }, me, get voice() { return voice; }, get visible() { return visible; }, emit: (...a) => socket.emit(...a), get scene() { return scene3d; }, heading: () => scene3d.myHeading, reconnect: () => { socket.disconnect(); setTimeout(() => socket.connect(), 1500); } };
});
socket.on('teleport', p => {
  me.x = p.x; me.y = p.y;
  if (scene3d) p.look === 'circle' ? scene3d.faceCenterFrom(p.x, p.y) : scene3d.faceHouseFrom(p.x, p.y);
});
const anonNames = new Map(); // silhouettes vues par la Petite Fille -> pseudo flouté
socket.on('pos', list => {
  visible = new Set();
  for (const [id, x, y, blurName] of list) {
    visible.add(id);
    if (blurName) anonNames.set(id, blurName);
    if (id === myId) continue;
    const o = others.get(id);
    if (!o || Math.hypot(o.x - x, o.y - y) > 400) others.set(id, { x, y, tx: x, ty: y });
    else { o.tx = x; o.ty = y; }
  }
});
socket.on('state', st => {
  const prevPhase = S && S.phase;
  S = st;
  clockOffset = st.serverNow - Date.now();
  const deadChat = st.me && !st.me.alive && st.phase !== 'lobby' && st.phase !== 'end';
  chatIn.placeholder = deadChat ? '👻 Chat des morts (seuls les morts le lisent)…' : isTouch ? 'Message (joueurs proches)…' : 'Entrée pour parler (proximité)…';
  if (scene3d && st.houses) scene3d.setHouses(st.houses); // une maison par joueur
  if (prevPhase !== st.phase) { cupidSel = []; witchSel = { save: false, kill: null }; }
  renderAll();
  // téléphone : le panneau s'ouvre tout seul quand il faut agir (salle d'attente, vote, action de nuit…)
  const stepKey = `${st.phase}:${st.step || ''}:${st.day}`;
  if (isTouch && stepKey !== lastStepKey) {
    lastStepKey = stepKey;
    $('#panel').classList.toggle('open', st.phase === 'lobby' || st.phase === 'vote' || st.phase === 'mayor' || st.phase === 'end' || needsAction() || (st.phase === 'night' && st.step === st.me.role));
  }
});
socket.on('chat', m => {
  // conversation téléphonique : bien visible ; surprise depuis la rue si on n'est pas dans l'appel
  const overheard = m.phone && S && m.from !== myId && m.from !== S.me.lover;
  addLog(`${overheard ? '👂 <i>On entend parler dans une maison…</i> ' : ''}<b style="color:${esc(m.color)}">${m.ghost ? '👻 ' : ''}${m.wolf ? '🐺 ' : ''}${esc(m.name)}</b> : ${esc(m.text)}`,
    m.phone ? 'phone' : m.ghost ? 'ghost' : m.wolf ? 'wolf' : '');
  bubbles.set(m.from, { text: m.text, until: Date.now() + 4500 + m.text.length * 50 });
});
socket.on('emote', m => { if (scene3d) scene3d.playEmote(m.id, m.type); });
socket.on('mailbox-open', m => { const r = R(m.role); if (scene3d) scene3d.openMailbox(m.i, `${m.name} : ${r ? r.icon + ' ' + r.name : '?'}`); });
socket.on('sys', m => addLog(esc(m.text), m.kind === 'warn' ? 'sys warnm' : m.kind === 'phone' ? 'phone' : 'sys ' + m.kind));
// sonnerie quand l'amoureux appelle
let ringUntil = 0, ringCtx = null;
socket.on('ring', () => {
  ringUntil = Date.now() + 3000;
  try {
    const ac = ringCtx || (ringCtx = new (window.AudioContext || window.webkitAudioContext)());
    for (let k = 0; k < 4; k++) {
      const o = ac.createOscillator(), g = ac.createGain(), t0 = ac.currentTime + k * .5;
      o.frequency.value = k % 2 ? 480 : 440; o.connect(g); g.connect(ac.destination);
      g.gain.setValueAtTime(.0001, t0); g.gain.exponentialRampToValueAtTime(.15, t0 + .02); g.gain.exponentialRampToValueAtTime(.0001, t0 + .35);
      o.start(t0); o.stop(t0 + .4);
    }
  } catch (e) { /* pas de son */ }
});
socket.on('announce', m => showModal(m.title, m.text));

function addLog(html, cls = '') {
  const log = $('#chatlog');
  const d = document.createElement('div');
  d.className = cls;
  d.innerHTML = html;
  log.appendChild(d);
  while (log.children.length > 150) log.firstChild.remove();
  log.scrollTop = log.scrollHeight;
}
let modalTimer = null;
function showModal(title, text) {
  $('#modalTitle').textContent = title;
  $('#modalText').textContent = text;
  $('#modal').hidden = false;
  clearTimeout(modalTimer);
  modalTimer = setTimeout(() => { $('#modal').hidden = true; }, 9000);
}
$('#modalOk').onclick = () => { $('#modal').hidden = true; };

// ---------------------------------------------------------------- chat
const chatIn = $('#chatIn');
chatIn.addEventListener('keydown', e => {
  if (e.key === 'Enter') {
    const t = chatIn.value.trim();
    if (t && !socket.connected) { addLog('🔌 Connexion perdue : message non envoyé, réessayez dans un instant.', 'sys warnm'); return; }
    if (t) socket.emit('chat', t);
    chatIn.value = '';
    chatIn.blur();
    $('#chat').classList.remove('typing');
  } else if (e.key === 'Escape') chatIn.blur();
  e.stopPropagation();
});
// ---- mode développeur : Ctrl + Maj + D
window.addEventListener('keydown', e => {
  if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'd') { e.preventDefault(); openDev(); }
}, true);
let devOk = false, devCodeMem = '';
try { devCodeMem = sessionStorage.getItem('lg-dev') || ''; } catch (e) { /* ignore */ }
function devError(m) { $('#devErr').textContent = m || ''; $('#devErr').hidden = !m; }
function openDev() {
  if (!account) return loginError('Connectez-vous d\'abord pour ouvrir le mode développeur.');
  $('#devModal').hidden = false; devError('');
  $('#devAuth').hidden = devOk; $('#devOpts').hidden = !devOk;
  if (!devOk) setTimeout(() => $('#devCode').focus(), 50);
  if (CFG_ROLES && !$('#devRole').options[1]) {
    for (const [k, r] of Object.entries(CFG_ROLES)) if (k !== 'spectateur') $('#devRole').add(new Option(`${r.icon} ${r.name}`, k));
    $('#devRoles').innerHTML = ['voyante', 'sorciere', 'chasseur', 'cupidon', 'petitefille', 'garde', 'assassin', 'pyromane', 'ange'].map(k =>
      `<label><input type="checkbox" data-devrole="${k}" checked> ${CFG_ROLES[k].icon} ${CFG_ROLES[k].name}</label>`).join('');
  }
}
let CFG_ROLES = null;
socket.on('roles-info', r => { CFG_ROLES = r; });
$('#devClose').onclick = () => { $('#devModal').hidden = true; };
$('#devCode').addEventListener('keydown', e => { if (e.key === 'Enter') $('#devAuthBtn').click(); e.stopPropagation(); });
$('#devAuthBtn').onclick = () => {
  const code = $('#devCode').value;
  socket.emit('dev-auth', code, res => {
    if (!res || res.error) return devError(res ? res.error : 'Erreur.');
    devOk = true; devCodeMem = code; $('#devCode').value = '';
    try { sessionStorage.setItem('lg-dev', code); } catch (e) { /* ignore */ }
    openDev();
  });
};
$('#devGo').onclick = () => {
  const roles = {};
  document.querySelectorAll('[data-devrole]').forEach(c => { roles[c.dataset.devrole] = c.checked; });
  socket.emit('dev-create', { bots: +$('#devBots').value, role: $('#devRole').value, wolves: +$('#devWolves').value, roles,
    turn: +$('#devTurn').value, day: +$('#devDay').value, vote: +$('#devVote').value, autostart: $('#devStart').value === 'now' }, res => {
    if (!res || res.error) return devError(res ? res.error : 'Erreur.');
    $('#devModal').hidden = true;
    if (joined) { location.href = `${location.pathname}?salon=${res.code}`; return; }
    join(res.code);
  });
};
// accès développeur repris automatiquement (reconnexion, rechargement de l'onglet)
function devResume() {
  if (!devCodeMem) return;
  socket.emit('dev-auth', devCodeMem, res => { devOk = !!(res && res.ok); if (!devOk) { devCodeMem = ''; try { sessionStorage.removeItem('lg-dev'); } catch (e) { /* ignore */ } } lastPanelKey = ''; if (S) renderPanel(); });
}

// ---- emotes (touches 1 à 5 ou barre en bas)
const EMOTE_KEYS = { '1': 'up', '2': 'down', '3': 'point', '4': 'middle', '5': 'maybe' };
function emote(type) { if (joined) socket.emit('emote', type); }
document.querySelectorAll('#emoteBar [data-emote]').forEach(b => { b.onclick = () => { emote(b.dataset.emote); b.blur(); }; });

window.addEventListener('keydown', e => {
  if (!joined || !$('#login').hidden) return;
  if (document.activeElement && ['INPUT', 'SELECT'].includes(document.activeElement.tagName)) return;
  if (e.key === 'Enter') { chatIn.focus(); e.preventDefault(); return; }
  if (EMOTE_KEYS[e.key] && !e.repeat && !e.ctrlKey) { emote(EMOTE_KEYS[e.key]); return; }
  if (isGirlNight() && S.step === 'loups' && !e.repeat) { // Petite Fille : Q/A = rideau gauche, D = rideau droit, E/S = refermer
    const k = e.key.toLowerCase();
    if (k === 'q' || k === 'a' || k === 'arrowleft') return openCurtain(0);
    if (k === 'd' || k === 'arrowright') return openCurtain(1);
    if (k === 'e' || k === 's' || k === 'arrowdown') return closeCurtain();
  }
  if (e.key.toLowerCase() === 'e' && !e.repeat) { const a = eAction(); if (a && !a.girl) a.run(); }
  if (e.key.toLowerCase() === 't' && !e.repeat && canPhone()) socket.emit('phone');
  keys.add(e.key.toLowerCase());
  if (e.key.startsWith('Arrow')) e.preventDefault();
});
window.addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => keys.clear());

// ------------------------------------------------------- Petite Fille
let peekAngle = Math.PI / 2, peekPitch = 0, peekWin = 0, lastPeekSend = 0, lastPeekKey = '';
const isGirlNight = () => S && S.me.role === 'petitefille' && S.me.alive && isNightPhase();
function openCurtain(win) {
  if (!isGirlNight() || S.step !== 'loups') return;
  const h = myHouse(); if (h && !S.peek) { peekAngle = h.face; peekPitch = 0; }
  S.peek = true; peekWin = win; S.peekWin = win;
  sendPeek(true);
  lastPanelKey = ''; renderPanel();
}
function closeCurtain() {
  if (!isGirlNight() || !S.peek) return;
  S.peek = false;
  sendPeek(true);
  lastPanelKey = ''; renderPanel();
}
function sendPeek(force) {
  const k = `${S.peek ? 1 : 0}:${peekWin}:${peekAngle.toFixed(2)}`;
  const now = performance.now();
  if (k === lastPeekKey || (!force && now - lastPeekSend < 80)) return;
  lastPeekKey = k; lastPeekSend = now;
  socket.emit('peek', { open: !!S.peek, angle: peekAngle, win: peekWin });
}
// à la première personne : la souris tourne la tête (dans les limites de la fenêtre)
window.addEventListener('pointermove', e => {
  if (!isGirlNight() || !S.peek) return;
  const h = myHouse(); if (!h) return;
  const fx = Math.max(-1, Math.min(1, (e.clientX / innerWidth - .5) * 2));
  peekAngle = h.face + fx * 0.7;
  peekPitch = Math.max(-.35, Math.min(.25, (.5 - e.clientY / innerHeight) * .7));
  sendPeek(false);
});
// cache « rideaux » : seule une fente étroite reste visible
function updateCurtainView() {
  const on = !!(scene3d && isGirlNight() && S.peek);
  const cv2 = $('#curtainView');
  cv2.hidden = !on;
  if (!on) return;
  const frac = Math.min(1, Math.tan(CFG.peek.half) / Math.tan(scene3d.hHalfFov()));
  const side = (1 - frac) / 2 * 100;
  cv2.querySelector('.cl').style.width = side + '%';
  cv2.querySelector('.cr').style.width = side + '%';
}

// -------------------------------------------------------------- helpers
const P = id => S && S.players.find(p => p.id === id);
const R = role => (CFG && CFG.roleInfo[role]) || null;
const meP = () => S && P(myId);
const isNightPhase = () => S && (S.phase === 'night' || S.phase === 'witch');
const amWolf = () => S && S.me.role === 'loup';
function canMoveClient() {
  if (!S) return false;
  if (S.phase === 'lobby' || S.phase === 'end' || !S.me.alive) return true;
  if (isNightPhase()) return !!S.canMove; // le serveur sait qui a le droit de sortir
  if (S.phase === 'vote' || S.phase === 'mayor') return false; // on ne quitte pas le cercle du conseil
  return true;
}
// ------------------------------------------------------- Voyante
const seerRoaming = () => S && S.phase === 'night' && S.step === 'voyante' && S.me.alive && S.me.role === 'voyante' && !S.seerTarget;
// loups : maison la plus proche qu'on peut griffer (habitée par un non-loup)
const wolfActive = () => S && S.phase === 'night' && S.step === 'loups' && S.me.alive && amWolf();
function nearHouseToScratch() {
  if (!wolfActive()) return null;
  let best = null, bd = 115;
  for (const p of S.players) {
    if (!p.house || !p.alive) continue; // les loups peuvent griffer n'importe quelle maison, même la leur
    const d = Math.hypot(p.house.x - me.x, p.house.y - me.y);
    if (p.id === myId && d < 52) continue; // encore chez soi : pas de griffure par accident
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}
const STEP_NAMES = { cupidon: '💘 Cupidon', voyante: '🔮 la Voyante', garde: '🛡️ le Garde', assassin: '🗡️ l\'Assassin', pyromane: '🔥 le Pyromane', loups: '🐺 les Loups-Garous' };
// Garde / Assassin / Pyromane dehors pendant leur tour : maison la plus proche et action possible
const roleOut = () => S && S.phase === 'night' && S.me.alive && S.step === S.me.role && ['garde', 'assassin', 'pyromane'].includes(S.me.role) && S.canMove;
function roleTarget() {
  if (!roleOut()) return null;
  let best = null, bd = 115;
  for (const p of S.players) {
    if (!p.house || !p.alive) continue;
    const d = Math.hypot(p.house.x - me.x, p.house.y - me.y);
    if (d < bd) { bd = d; best = p; }
  }
  if (!best) return null;
  const r = S.me.role;
  if (r === 'garde') return best.id === (S.guard && S.guard.last) ? { p: best, label: `🚫 Déjà protégé la nuit dernière` } : { p: best, label: `🛡️ E : protéger ${best.id === myId ? 'votre maison' : best.name}` };
  if (best.id === myId) return null;
  if (r === 'assassin') return { p: best, label: `🗡️ E : poignarder ${best.name}` };
  if (r === 'pyromane') return (S.pyro.oiled || []).includes(best.id) ? { p: best, label: '🛢️ Déjà huilée' } : { p: best, label: `🛢️ E : huiler la maison de ${best.name}` };
  return null;
}
function mailboxPos(h) { const sf = Math.sin(h.face), cf = Math.cos(h.face); return { x: h.x + 50 * sf + 72 * cf, y: h.y - 50 * cf + 72 * sf }; }
// boîte aux lettres la plus proche (habitée par un autre joueur vivant)
function nearMailbox() {
  if (!seerRoaming()) return null;
  let best = null, bd = 70;
  for (const p of S.players) {
    if (!p.house || !p.alive || p.id === myId) continue;
    const m = mailboxPos(p.house), d = Math.hypot(m.x - me.x, m.y - me.y);
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}
// Voyante encore dehors (avant ou juste après avoir lu une boîte aux lettres)
// Sorcière dehors pendant son tour
const witchRoaming = () => S && S.phase === 'witch' && S.me.alive && S.me.role === 'sorciere' && S.witch && !S.witch.done;
// maison la plus proche où la Sorcière peut agir, et l'action possible
function witchTarget() {
  if (!witchRoaming()) return null;
  let best = null, bd = 115;
  for (const p of S.players) {
    if (!p.house || !p.alive) continue;
    const d = Math.hypot(p.house.x - me.x, p.house.y - me.y);
    if (d < bd) { bd = d; best = p; }
  }
  if (!best) return null;
  const scratched = (S.scratched || []).includes(best.house.i), pot = S.witch.potions;
  if (scratched && pot.life) return { p: best, act: 'save' };
  if (!scratched && best.id !== myId && pot.death) return { p: best, act: 'kill' };
  return null;
}
// amoureux : téléphone (touche T)
const canPhone = () => S && isNightPhase() && S.me.alive && S.me.lover && P(S.me.lover)?.alive;
function seerOutside() {
  if (!S || !isNightPhase() || !S.me.alive || !['voyante', 'sorciere', 'garde', 'assassin', 'pyromane'].includes(S.me.role)) return false;
  const h = myHouse(); return !!h && Math.hypot(me.x - h.x, me.y - h.y) > 62;
}
function roleText(p) {
  if (!S || S.phase === 'lobby' || !p.role) return '';
  const r = R(p.role); return r ? `${r.icon} ${r.name}` : '';
}
function posOf(id) {
  if (id === myId) return me;
  if (!visible.has(id)) return null;
  return others.get(id) || null;
}
function timeLeft() { return S && S.timerEnd ? Math.max(0, Math.ceil((S.timerEnd - (Date.now() + clockOffset)) / 1000)) : null; }

// --------------------------------------------------------- panneaux UI
let cupidSel = [];
let witchSel = { save: false, kill: null };
let lastPanelKey = '';
let lastListKey = '';

function renderAll() {
  if (!S || !CFG) return;
  const PH = { lobby: '🏡 Salle d\'attente', night: `🌙 Nuit ${S.day}${S.step ? ' — ' + STEP_NAMES[S.step] : ''}`, witch: `🧪 Nuit ${S.day} — la sorcière`,
    hunter: '🏹 Le chasseur vise…', day: `☀️ Jour ${S.day} — débat`, vote: `🗳️ Jour ${S.day} — vote`, mayor: `🎖️ Jour ${S.day} — élection du maire`, heir: '🎖️ Le maire désigne son successeur', end: '🏁 Fin de partie' };
  $('#phaseLbl').textContent = PH[S.phase] || S.phase;
  renderRoster();
  // carte de rôle
  const rc = $('#rolecard');
  const r = R(S.me.role);
  if (r) {
    rc.hidden = false;
    const lover = S.me.lover && P(S.me.lover);
    rc.innerHTML = `<div class="rn">${r.icon} ${esc(r.name)}${S.me.alive ? '' : ' <small>(mort)</small>'}</div>
      ${lover ? `<div>💘 Amoureux de <b>${esc(lover.name)}</b></div>` : ''}<div class="rd">${esc(r.desc)}</div>`;
  } else rc.hidden = true;
  renderPanel();
  renderList();
}
$('#rolecard').onclick = () => $('#rolecard').classList.toggle('small');

const voteWarn = mine => (mine === 'none' ? '<p>🚫 Vous ne votez pas.</p>' : mine ? '' : '<p class="warn">⚠ Vous n\'avez pas voté.</p>');
const noVoteBtn = mine => `<button data-act="vote-none" class="${mine === 'none' ? 'sel' : ''}" style="width:100%;margin-top:6px">🚫 Pas de vote</button>`;
function targetBtns(list, act, opts = {}) {
  if (!list.length) return '<p>Aucune cible possible.</p>';
  return `<div class="targets">${list.map(p => `<button data-act="${act}" data-id="${p.id}" class="${opts.sel && opts.sel(p) ? 'sel' : ''}" ${opts.disabled && opts.disabled(p) ? 'disabled' : ''}>
    <span><span style="color:${esc(p.color)}">●</span> ${esc(p.name)}</span><span>${opts.extra ? opts.extra(p) : ''}</span></button>`).join('')}</div>`;
}

function renderPanel() {
  const isHost = S.hostId === myId;
  const living = S.players.filter(p => p.alive);
  const others = living.filter(p => p.id !== myId);
  let h = '';
  const ph = S.phase;
  if (ph === 'lobby') {
    const st = S.settings;
    const n = S.players.length;
    const autoW = Math.max(1, Math.floor(n / 4));
    h += `<h4>Salle d'attente (${n} joueur${n > 1 ? 's' : ''})</h4>
      <p class="roomcode">Code du salon : <b>${esc(roomCode)}</b><br><small>Partagez ce code ou le lien (bouton en haut) à vos amis.</small></p>`;
    if (S.dev) {
      const nb = S.players.filter(p => p.name.startsWith('🤖')).length;
      h += `<div class="devbots"><b>🛠️ Partie de test</b> (pas d'XP)<br>🤖 ${nb} bot${nb > 1 ? 's' : ''}`;
      if (isHost && devOk) h += `<div class="row"><button data-act="bot-add" style="flex:1">+ Ajouter un bot</button><button data-act="bot-del" style="flex:1" ${nb ? '' : 'disabled'}>− Retirer</button></div>`;
      h += `</div>`;
    }
    if (isHost) {
      h += `<p>Vous êtes l'hôte 👑. Réglez la partie puis lancez-la (3 joueurs minimum).</p>
      <div class="row"><label>Loups-garous</label><select data-set="wolves">
        <option value="0" ${st.wolves === 0 ? 'selected' : ''}>Auto (${autoW})</option>
        ${[1, 2, 3, 4, 5, 6].map(k => `<option value="${k}" ${st.wolves === k ? 'selected' : ''}>${k}</option>`).join('')}
      </select></div>
      ${['voyante', 'sorciere', 'chasseur', 'cupidon', 'petitefille', 'garde', 'assassin', 'pyromane', 'ange'].map(rk => `<div class="row"><label>${R(rk).icon} ${R(rk).name}</label>
        <input type="checkbox" data-role="${rk}" ${st.roles[rk] ? 'checked' : ''}></div>`).join('')}
      <p><b>Chronos (secondes)</b></p>
      ${[['night', 'Tour de chaque rôle (nuit)'], ['witch', 'Sorcière'], ['day', 'Débat'], ['vote', 'Vote / élection'], ['hunter', 'Chasseur / successeur']].map(([k, l]) =>
        `<div class="row"><label>${l}</label><input type="number" min="10" max="600" data-timer="${k}" value="${st.timers[k]}"></div>`).join('')}
      <button class="primary" data-act="start" ${n < 3 ? 'disabled' : ''} style="width:100%;margin-top:8px">▶ Lancer la partie</button>`;
    } else {
      h += `<p>En attente que l'hôte (${esc(P(S.hostId)?.name || '?')}) lance la partie…</p>
      <p>Rôles : ${S.settings.wolves || 'auto'} loup(s)${Object.entries(S.settings.roles).filter(([, v]) => v).map(([k]) => ', ' + R(k).name).join('')}.</p>
      <p>Promenez-vous et discutez en attendant !</p>`;
    }
  } else if (ph === 'night') {
    const role = S.me.role;
    if (!S.me.alive) h += `<h4>👻 Vous êtes un fantôme</h4><p>Vous voyez tout. Les loups votent :</p>${wolfVotesHtml()}`;
    else if (role === 'loup') {
      const mine = S.wolfVotes && S.wolfVotes[myId];
      if (S.step !== 'loups') h += `<h4>💤 Vous dormez</h4><p>C'est le tour de ${STEP_NAMES[S.step] || '…'}. Votre tour viendra.</p>`;
      else h += `<h4>🐾 Griffez la maison de votre victime</h4><p>Vous voilà dehors, devant votre porte. Allez <b>tout près</b> de la maison de votre victime, puis appuyez sur <b>E</b> pour la griffer. Si toute la meute griffe la même maison, le choix est fait tout de suite. Si personne ne griffe, personne ne meurt. Vous pouvez même griffer la maison d'un loup, ou la vôtre.</p>
        <p>Gare aux rideaux qui s'entrouvrent : la Petite Fille espionne peut-être !</p>
        ${mine ? '<p class="done">Vous avez griffé la maison de ' + esc(P(mine)?.name || '?') + '.</p>' : '<p class="warn">⚠ Vous n\'avez encore griffé aucune maison !</p>'}
        ${wolfVotesHtml()}`;
    } else if (role === 'voyante') {
      if (S.seerTarget) { const t = P(S.seerTarget); h += `<h4>🔮 Vision</h4><p class="done">${esc(t.name)} est ${R(t.role)?.icon} ${esc(R(t.role)?.name || '?')}.</p><p>Vous rentrez dormir… Son nom et son rôle resteront affichés pour vous.</p>`; }
      else h += `<h4>🔮 Sortez lire une boîte aux lettres</h4><p>Vous voilà dehors, devant votre porte. Approchez-vous de la boîte aux lettres de la maison de votre choix et appuyez sur <b>E</b> : vous découvrirez le rôle de son habitant. Une seule boîte par nuit.</p>
        <p class="warn">⚠ Avant la fin de la nuit… et méfiez-vous, les loups rôdent et peuvent vous voir dehors !</p>`;
    } else if (['garde', 'assassin', 'pyromane'].includes(role) && S.step === role) {
      h += rolePanel(role);
    } else if (role === 'petitefille') {
      h += girlPanel();
    } else if (role === 'cupidon' && S.day === 1) {
      if (S.cupid) h += `<h4>💘 C'est fait</h4><p class="done">${esc(P(S.cupid[0]).name)} ❤ ${esc(P(S.cupid[1]).name)}</p>`;
      else h += `<h4>💘 Choisissez deux amoureux</h4><p class="warn">⚠ Avant la fin de la nuit !</p>${targetBtns(living, 'cupid-pick', { sel: p => cupidSel.includes(p.id) })}
        <button class="primary" data-act="cupid-ok" ${cupidSel.length === 2 ? '' : 'disabled'} style="width:100%;margin-top:6px">Unir ces deux cœurs</button>`;
    } else h += `<h4>💤 Vous dormez</h4><p>Les créatures de la nuit s'agitent… Vous ne pouvez ni bouger ni parler.</p>`;
  } else if (ph === 'witch') {
    if (S.witch && S.me.alive) {
      const w = S.witch;
      if (w.mine && !w.done) h += `<p class="warn">😱 <b>Votre propre maison a été griffée !</b> ${w.potions.life ? 'Vous pouvez vous sauver avec la potion de vie, sans sortir.' : 'Vous n\'avez plus de potion de vie…'}</p>`;
      if (w.done) h += `<h4>🧪 C'est fait</h4><p class="done">Vous rentrez dormir.</p>`;
      else h += `<h4>🧪 Sorcière, sortez !</h4><p>Vous voilà dehors, devant votre porte. Trouvez la <b>maison griffée</b> par les loups. Devant une maison, appuyez sur <b>E</b> :</p>
        <p>${w.potions.life ? '💚 Devant la maison griffée : <b>potion de vie</b>, vous sauvez la victime.' : '<i>Potion de vie déjà utilisée.</i>'}</p>
        <p>${w.potions.death ? '☠️ Devant une autre maison : <b>potion de mort</b>, son habitant meurt en plus de la victime des loups.' : '<i>Potion de mort déjà utilisée.</i>'}</p>
        <p>Une seule action par nuit.</p>
        <button data-act="w-skip" style="width:100%">Ne rien faire et rentrer dormir</button>`;
    } else if (!S.me.alive) h += `<h4>🧪 La sorcière se réveille</h4><p>Victime des loups : ${esc(P(S.wolfVictim)?.name || '?')}</p>${wolfVotesHtml()}`;
    else if (S.me.role === 'petitefille') h += girlPanel();
    else h += `<h4>💤 Vous dormez</h4><p>La sorcière prépare ses potions…</p>`;
  } else if (ph === 'hunter') {
    const hu = P(S.hunterId);
    if (S.hunterId === myId) h += `<h4>🏹 Dernière balle !</h4><p class="warn">Choisissez vite qui emporter avec vous.</p>${targetBtns(living, 'hunter-shoot')}`;
    else h += `<h4>🏹 ${esc(hu?.name || 'Le chasseur')} vise…</h4><p>Le chasseur choisit sa cible.</p>`;
  } else if (ph === 'day') {
    const ready = S.ready || [];
    const nAlive = living.length;
    h += `<h4>☀️ Débat</h4><p>Déplacez-vous vers les autres pour leur parler : seuls les joueurs dans votre cercle vous lisent et vous entendent (🎙️ micro). Accusez, défendez-vous !</p>`;
    if (S.me.alive) h += `<button data-act="ready-vote" class="${ready.includes(myId) ? 'sel' : ''}" style="width:100%">${ready.includes(myId) ? '✔ Prêt à voter' : (S.mayor && P(S.mayor)?.alive ? 'Passer au vote' : 'Passer à l\'élection du maire')} (${ready.length}/${Math.floor(nAlive / 2) + 1})</button>`;
    else h += '<p>👻 Vous êtes mort : vous écoutez les vivants proches et parlez aux autres fantômes.</p>';
  } else if (ph === 'mayor') {
    const votes = S.votes || {};
    const mine = votes[myId];
    const count = id => Object.values(votes).filter(t => t === id).length;
    h += `<h4>🎖️ Élection du maire</h4><p>Le village choisit son maire. <b>Cliquez sur un joueur</b> (ou sur la liste) pour voter pour lui — vous pouvez voter pour vous, ou ne pas voter. En cas d'égalité lors des votes, la voix du maire comptera double.</p>`;
    if (S.me.alive) h += `${voteWarn(mine)}${targetBtns(living, 'vote', { sel: p => mine === p.id, extra: p => count(p.id) ? `${count(p.id)} 🎖️` : '' })}${noVoteBtn(mine)}`;
  } else if (ph === 'heir') {
    const from = P(S.heirFrom);
    if (S.heirFrom === myId) h += `<h4>🎖️ Désignez votre successeur</h4><p class="warn">Vous étiez le maire. Choisissez vite qui portera l'écharpe après vous (sinon, tirage au sort).</p>${targetBtns(living, 'mayor-heir')}`;
    else h += `<h4>🎖️ Succession</h4><p>${esc(from?.name || 'Le maire')} désigne son successeur…</p>`;
  } else if (ph === 'vote') {
    const votes = S.votes || {};
    const mine = votes[myId];
    const count = id => Object.values(votes).filter(t => t === id).length;
    const voters = id => Object.entries(votes).filter(([, t]) => t === id).map(([v]) => P(v)?.name).filter(Boolean).join(', ');
    h += `<h4>🗳️ Conseil du village</h4><p>Tout le village est réuni en cercle autour du feu : chacun entend tout le monde. <b>Cliquez sur un joueur</b> (ou sur la liste) pour voter contre lui — même contre vous-même — ou choisissez « Pas de vote ».</p>
      ${S.mayor && P(S.mayor)?.alive ? `<p>🎖️ Maire : <b>${esc(P(S.mayor).name)}</b> — en cas d'égalité, sa voix compte double.</p>` : ''}`;
    if (S.me.alive) h += `${voteWarn(mine)}${targetBtns(living, 'vote', { sel: p => mine === p.id, extra: p => count(p.id) ? `${count(p.id)} 🗳️` : '' })}${noVoteBtn(mine)}`;
    const abst = Object.entries(votes).filter(([, t]) => t === 'none').map(([v]) => P(v)?.name).filter(Boolean);
    if (abst.length) h += `<div style="margin-top:6px;font-size:12px">🚫 Pas de vote : ${esc(abst.join(', '))}</div>`;
    h += `<div style="margin-top:8px;font-size:12px">${living.filter(p => count(p.id)).map(p => `<div><b>${esc(p.name)}</b> ← ${esc(voters(p.id))}</div>`).join('')}</div>`;
  } else if (ph === 'end') {
    const W = { village: '🏡 Victoire du village !', loups: '🐺 Victoire des loups-garous !', amoureux: '💘 Victoire des amoureux !', personne: '☠️ Aucun survivant',
      assassin: '🗡️ Victoire de l\'Assassin !', pyromane: '🔥 Victoire du Pyromane !', ange: '😇 Victoire de l\'Ange !' };
    h += `<h4>${W[S.winner] || 'Fin'}</h4><p>Tous les rôles sont révélés dans la liste.</p>`;
    if (isHost) h += `<button class="primary" data-act="restart" style="width:100%">🔁 Retour à la salle d'attente</button>`;
  }
  // téléphone des amoureux, la nuit
  if (canPhone()) {
    const l = P(S.me.lover);
    h += `<div class="phone"><b>📞 Téléphone</b><p>${S.call ? `En ligne avec <b>${esc(l.name)}</b> : écrivez dans le chat, seul votre amoureux lit vos messages.` : `Appelez ${esc(l.name)} pour vous parler cette nuit.`}</p>
      <button data-act="phone" class="${S.call ? 'sel' : ''}" style="width:100%">${S.call ? '📵 Raccrocher (T)' : '📞 Appeler (T)'}</button></div>`;
  }
  if (isHost && ph !== 'lobby' && ph !== 'end') h += `<button class="skip" data-act="skip" style="width:100%">⏭ (Hôte) Terminer cette phase maintenant</button>`;

  if (S.oiledMe && S.me.alive && ph !== 'lobby' && ph !== 'end') h = `<p class="oilwarn">🛢️ <b>Votre maison est huilée.</b> Si le Pyromane allume son briquet, vous brûlerez. Démasquez-le vite !</p>` + h;
  const key = h;
  if (key === lastPanelKey) return;
  // ne pas détruire un champ en cours d'édition
  if (document.activeElement && $('#panelBody').contains(document.activeElement) && document.activeElement.tagName === 'INPUT' && ph === 'lobby') return;
  lastPanelKey = key;
  // sur téléphone, la touche E devient le bouton d'action
  if (gp.active) { const g = GL(); h = h.replace(/<b>E<\/b>/g, `<b>${g.A}</b>`).replace(/\(touche E\)/g, `(${g.A})`).replace(/\(Q\)/g, `(${g.LB})`).replace(/\(D\)/g, `(${g.RB})`).replace(/\(T\)/g, `(${g.X})`).replace(/\(E\)/g, `(${g.B})`); }
  else if (isTouch) h = h.replace(/<b>E<\/b>/g, '<b>le bouton d\'action</b>').replace(/\(touche E\)/g, '(bouton d\'action)').replace(/ \((T|E|Q|D)\)/g, '');
  $('#panelBody').innerHTML = h;
}
function rolePanel(role) {
  if (role === 'garde') {
    const g = S.guard || {};
    if (g.done) return `<h4>🛡️ C'est fait</h4><p class="done">Vous veillez sur ${esc(P(g.target)?.id === myId ? 'vous-même' : P(g.target)?.name || '?')} cette nuit.</p>`;
    return `<h4>🛡️ Garde, sortez !</h4><p>Allez devant la maison de la personne à protéger cette nuit et appuyez sur <b>E</b> (votre propre maison compte aussi). Personne ne pourra la tuer cette nuit — sauf la potion de mort de la Sorcière.</p>
      ${g.last ? `<p class="warn">Interdit cette nuit : ${esc(P(g.last)?.name || '?')} (protégé(e) la nuit dernière).</p>` : ''}
      <button data-act="role-skip" style="width:100%">Ne protéger personne</button>`;
  }
  if (role === 'assassin') {
    const a = S.assassin || {};
    if (a.done) return `<h4>🗡️ C'est fait</h4><p class="done">${a.target ? 'Votre victime ne verra pas le jour… sauf si le Garde veille sur elle.' : 'Vous restez caché cette nuit.'}</p>`;
    return `<h4>🗡️ Assassin, à vous</h4><p>Allez devant la maison de votre victime et appuyez sur <b>E</b>. La Sorcière ne peut pas la sauver ; seul le Garde peut la protéger. Les loups ne peuvent pas vous tuer, mais le village peut vous éliminer au vote. Vous gagnez si vous restez le dernier survivant.</p>
      <button data-act="role-skip" style="width:100%">Ne tuer personne cette nuit</button>`;
  }
  const y = S.pyro || {};
  const oiled = (y.oiled || []).map(P).filter(p => p && p.alive);
  if (y.done) return `<h4>🔥 C'est fait</h4><p class="done">${y.light ? 'Le briquet est allumé : les maisons huilées brûleront à l\'aube.' : 'Vous rentrez chez vous.'}</p>`;
  return `<h4>🔥 Pyromane, à vous</h4><p>Huilez la maison d'un ou deux joueurs (devant la maison, touche <b>E</b>). Quand vous le voulez, allumez votre briquet : toutes les personnes huilées brûlent à l'aube. <b>Une seule fois par partie !</b></p>
    <p>Huilées : ${oiled.length ? oiled.map(p => esc(p.name)).join(', ') : '<i>personne</i>'} · cette nuit : ${y.today || 0}/2</p>
    ${y.lit ? '<p><i>Briquet déjà utilisé.</i></p>' : `<button data-act="pyro-light" class="primary" style="width:100%" ${oiled.length ? '' : 'disabled'}>🔥 Allumer le briquet (${oiled.length} victime${oiled.length > 1 ? 's' : ''})</button>`}
    <button data-act="role-skip" style="width:100%;margin-top:6px">${y.today ? 'Rentrer chez moi' : 'Ne rien faire cette nuit'}</button>`;
}
function girlPanel() {
  const spotTxt = S.spotted ? `<p class="warn">😱 Repérée ! Les loups savent qui vous êtes, mais vous pouvez continuer à espionner.</p>` : '';
  if (S.step !== 'loups') return `<h4>👧 Patience…</h4><p>C'est le tour de ${STEP_NAMES[S.step] || 'la Sorcière'}. Vous pourrez espionner pendant le tour des Loups-Garous.</p>`;
  return `<h4>👧 Espionner les loups</h4>
    <p>Entrouvrez le rideau d'une fenêtre : vous regardez dehors à la première personne, par une fente étroite (bougez la souris pour regarder). Les loups ne sont que des silhouettes au pseudo flouté, et vous entendez leur voix déformée : à vous de deviner qui ils sont… mais ils voient le rideau bouger !</p>
    <div class="row"><button data-act="peek0" class="${S.peek && peekWin === 0 ? 'sel' : ''}" style="flex:1">🪟 Rideau gauche (Q)</button>
    <button data-act="peek1" class="${S.peek && peekWin === 1 ? 'sel' : ''}" style="flex:1">Rideau droit (D) 🪟</button></div>
    <button data-act="peekclose" ${S.peek ? '' : 'disabled'} style="width:100%">Refermer le rideau (E)</button>
    ${spotTxt || `<div id="detectWrap" style="margin-top:8px">Risque d'être repérée : <div style="height:8px;background:#2a3040;border-radius:4px;overflow:hidden"><div id="detectBar" style="height:100%;width:0;background:#e5533c"></div></div></div>`}`;
}
function wolfCount(id) {
  if (!S.wolfVotes) return '';
  const n = Object.values(S.wolfVotes).filter(t => t === id).length;
  return n ? '🐺'.repeat(n) : '';
}
function wolfVotesHtml() {
  if (!S.wolfVotes) return '';
  const e = Object.entries(S.wolfVotes);
  if (!e.length) return '<p><i>Aucun vote pour l\'instant.</i></p>';
  return e.map(([w, t]) => `<div>🐺 ${esc(P(w)?.name)} → ${esc(P(t)?.name)}</div>`).join('');
}

$('#panelBody').addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled) return;
  const id = b.dataset.id, act = b.dataset.act;
  switch (act) {
    case 'vote-none': socket.emit('vote', 'none'); break;
    case 'peek0': openCurtain(0); break;
    case 'peek1': openCurtain(1); break;
    case 'peekclose': closeCurtain(); break;
    case 'start': case 'skip': case 'restart': case 'ready-vote': socket.emit(act); break;
    case 'wolf-vote': case 'seer': case 'guard': case 'vote': case 'hunter-shoot': case 'mayor-heir': socket.emit(act, id); break;
    case 'cupid-pick':
      cupidSel = cupidSel.includes(id) ? cupidSel.filter(x => x !== id) : [...cupidSel, id].slice(-2);
      renderPanel(); break;
    case 'cupid-ok': socket.emit('cupid', cupidSel); break;
    case 'w-save': witchSel.save = !witchSel.save; renderPanel(); break;
    case 'w-kill': witchSel.kill = witchSel.kill === id ? null : id; renderPanel(); break;
    case 'w-ok': socket.emit('witch', witchSel); break;
    case 'w-skip': socket.emit('witch-skip'); break;
    case 'role-skip': socket.emit('role-skip'); break;
    case 'pyro-light': socket.emit('pyro-light'); break;
    case 'phone': socket.emit('phone'); break;
    case 'bot-add': socket.emit('dev-bot', true); break;
    case 'bot-del': socket.emit('dev-bot', false); break;
  }
});
$('#panelBody').addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.set === 'wolves') socket.emit('settings', { wolves: +t.value });
  if (t.dataset.role) socket.emit('settings', { roles: { [t.dataset.role]: t.checked } });
  if (t.dataset.timer) socket.emit('settings', { timers: { [t.dataset.timer]: +t.value } });
});

function renderList() {
  const lovers = S.lovers || [];
  const html = S.players.map(p => {
    const r = p.role && R(p.role);
    const badges = (p.id === S.mayor ? '🎖️' : '') + (p.id === S.hostId ? '👑' : '') + (lovers.includes(p.id) ? '💘' : '') + (p.id === myId ? ' (vous)' : '');
    return `<li class="${p.alive ? '' : 'dead'} ${p.connected ? '' : 'off'}"><span class="dot" style="background:${esc(p.color)}"></span>
      <span class="lv">Nv ${p.level || 1}</span><span class="nm">${esc(p.name)} ${badges}</span><span class="rl">${r && S.phase !== 'lobby' ? r.icon + ' ' + esc(r.name) : ''}</span></li>`;
  }).join('');
  $('#pcount').textContent = `(${S.players.filter(p => p.alive && !p.spectator).length} en vie)`;
  if (html !== lastListKey) { lastListKey = html; $('#plist').innerHTML = html; }
}

// ------------------------------------------------------------- rendu 3D
const cv = $('#cv');
let scene3d = null;
function myHouse() { const p = meP(); return p && p.house; }

let lastSend = 0, lastSent = '';
let lastT = performance.now();
function frame(t) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (t - lastT) / 1000); lastT = t;
  if (!CFG || !S || !scene3d) return;
  // déplacement relatif à la caméra
  if (canMoveClient() && document.activeElement !== chatIn) {
    let dx = 0, dy = 0;
    if (keys.has('z') || keys.has('w') || keys.has('arrowup')) dy--;
    if (keys.has('s') || keys.has('arrowdown')) dy++;
    if (keys.has('q') || keys.has('a') || keys.has('arrowleft')) dx--;
    if (keys.has('d') || keys.has('arrowright')) dx++;
    if (joy.active) { dx += joy.x; dy += joy.y; } // joystick tactile (analogique)
    if (gp.move.x || gp.move.y) { dx += gp.move.x; dy += gp.move.y; } // stick gauche de la manette
    if (Math.hypot(dx, dy) > 0.15) {
      const l = Math.hypot(dx, dy), sp = (S.me.alive ? 230 : 320) * dt * Math.min(1, l), yaw = scene3d.yaw;
      const mx = (Math.cos(yaw) * dx - Math.sin(yaw) * -dy) / l, my = (-Math.sin(yaw) * dx - Math.cos(yaw) * -dy) / l;
      let to = { x: Math.max(20, Math.min(CFG.world.w - 20, me.x + mx * sp)), y: Math.max(20, Math.min(CFG.world.h - 20, me.y + my * sp)) };
      if (S.me.alive) to = scene3d.collide(me, to); // les fantômes traversent les murs
      me.x = to.x; me.y = to.y;
    }
  }
  const k = `${me.x | 0},${me.y | 0}`;
  if (t - lastSend > 50 && k !== lastSent) { lastSend = t; lastSent = k; socket.emit('move', { x: me.x, y: me.y }); }
  for (const o of others.values()) { o.x += (o.tx - o.x) * Math.min(1, dt * 12); o.y += (o.ty - o.y) * Math.min(1, dt * 12); }

  // timer
  const tl = timeLeft();
  const tLbl = $('#timerLbl');
  tLbl.textContent = tl != null && S.phase !== 'lobby' && S.phase !== 'end' ? `⏳ ${Math.floor(tl / 60)}:${String(tl % 60).padStart(2, '0')}` : '';
  tLbl.classList.toggle('urgent', tl != null && tl <= 10 && needsAction());

  // message central
  let msg = '';
  if (wolfActive()) { const hs = nearHouseToScratch(); msg = hs ? (hs.id === myId ? '🐾 E : griffer VOTRE propre maison' : `🐾 E : griffer la maison de ${hs.name}${hs.role === 'loup' ? ' (loup)' : ''}`) : ''; }
  else if (isNightPhase() && S.me.alive) {
    if (roleOut()) { const rt = roleTarget(); msg = rt ? rt.label : `${STEP_NAMES[S.me.role]} : allez devant une maison…`; }
    else if (witchRoaming()) { const wt = witchTarget(); msg = wt ? (wt.act === 'save' ? (wt.p.id === myId ? '😱 Votre maison est griffée ! E : vous sauver (potion de vie)' : `💚 E : sauver ${wt.p.name} (potion de vie)`) : `☠️ E : empoisonner ${wt.p.name} (potion de mort)`) : '🧪 Trouvez la maison griffée…'; }
    else if (seerRoaming()) { const mb = nearMailbox(); msg = mb ? `📬 E : ouvrir la boîte aux lettres de ${mb.name}` : '🔮 Allez jusqu\'à une boîte aux lettres'; }
    else if (seerOutside()) msg = '🌙 Vous rentrez dormir…';
    else if (canPhone() && !(isGirlNight() && S.peek)) msg = S.call ? `📞 En ligne avec ${P(S.me.lover).name}…` : `💤 Vous dormez… (📞 T : appeler ${P(S.me.lover).name})`;
    else msg = isGirlNight() && S.step === 'loups' ? (S.peek ? (nightInfo.danger ? '⚠ Un loup est tout près !' : '') : '👧 Q ou D : entrouvrir le rideau gauche ou droit')
      : needsAction() ? '' : `💤 Vous dormez… (tour de ${STEP_NAMES[S.step] || 'la Sorcière'})`;
  }
  // bandeau d'appel des amoureux
  const cb = $('#callBanner'), inCall = canPhone() && S.call;
  const cbText = inCall ? `📞 En ligne avec ${P(S.me.lover).name} · T pour raccrocher` : '';
  if (cb.textContent !== cbText) cb.textContent = cbText;
  cb.hidden = !inCall;
  cb.classList.toggle('ringing', inCall && Date.now() < ringUntil);
  const cm = $('#centerMsg');
  if (gp.active) msg = msg.replace(/\bE :/, `${GL().A} :`).replace('Q ou D :', `${GL().LB} ou ${GL().RB} :`);
  if (cm.textContent !== msg) cm.textContent = msg;
  cm.hidden = !msg;
  updateTurnBanner();

  // entités visibles
  const now = Date.now();
  const entities = [];
  for (const p of S.players) {
    if (!(visible.has(p.id) || p.id === myId)) continue;
    const pos = posOf(p.id) || me;
    const b = bubbles.get(p.id);
    const rt = p.id !== myId ? roleText(p) : '';
    const mayorTag = p.id === S.mayor && p.alive ? '🎖️ ' : '';
    entities.push({ id: p.id, name: mayorTag + (rt ? `${p.name} · ${rt}` : `${p.name} · Nv ${p.level || 1}`), color: p.color, skin: p.skin, alive: p.alive, role: S.phase === 'lobby' ? null : p.role, x: pos.x, y: pos.y,
      isMe: p.id === myId, speaking: (voice.levels.get(p.id) || 0) > 0.04, bubble: b && b.until > now ? b.text : null,
      votes: S.phase === 'vote' || S.phase === 'mayor' ? Object.values(S.votes || {}).filter(t => t === p.id).length : 0 });
  }
  for (const id of visible) if (id.startsWith('anon_') && others.get(id)) {
    const o = others.get(id), b = bubbles.get(id);
    entities.push({ id, anon: true, name: anonNames.get(id) || '?', color: '#202026', alive: true, role: 'loup', x: o.x, y: o.y, bubble: b && b.until > now ? b.text : null });
  }
  updateCurtainView();
  const owners = {};
  for (const p of S.players) if (p.house) owners[p.house.i] = { ...p, roleText: p.id !== myId ? roleText(p) : '' };
  scene3d.frame(dt, {
    phase: S.phase === 'mayor' ? 'vote' : S.phase, night: isNightPhase(), seerRoam: seerOutside(), myVote: S.phase === 'vote' || S.phase === 'mayor' ? (S.votes || {})[myId] : null, alive: S.me.alive, wolf: wolfActive(), scratched: S.scratched || [], oil: S.oilHouses || [], shield: S.shieldHouse, me, entities, owners,
    peek: isGirlNight() && S.peek ? { angle: peekAngle, pitch: peekPitch, win: peekWin, half: CFG.peek.half, range: CFG.peek.range } : null,
    ajar: nightInfo.ajar && isNightPhase() ? nightInfo.ajar : null,
    showRing: S.phase !== 'lobby' && S.phase !== 'end' && (!isNightPhase() || wolfActive() || !S.me.alive),
  });
}
// ============================================ bandeau des joueurs (vivants / morts)
// une vignette par joueur en haut de l'écran : couleur du joueur quand il est vivant,
// grisée et barrée de rouge quand il est mort (avec un flash au moment de sa mort)
const rosterSeen = new Map(); // tuile -> vivante au dernier affichage
const ROLE_ORDER = ['loup', 'voyante', 'sorciere', 'chasseur', 'cupidon', 'petitefille', 'garde', 'ange', 'assassin', 'pyromane', 'villageois'];
// une vignette par rôle de la composition : en couleur tant qu'un joueur de ce rôle est en vie,
// grisée et barrée de rouge quand il est mort (les rôles des morts sont annoncés à tous)
function renderRoster() {
  const box = $('#roster');
  if (!S || S.phase === 'lobby' || !S.composition) { box.hidden = true; rosterSeen.clear(); return; }
  const comp = [...S.composition].sort((a, b) => ROLE_ORDER.indexOf(a) - ROLE_ORDER.indexOf(b));
  const deadCount = {};
  for (const p of S.players) if (!p.spectator && !p.alive && p.role) deadCount[p.role] = (deadCount[p.role] || 0) + 1;
  const used = {};
  const tiles = comp.map((role, i) => {
    const k = (used[role] = (used[role] || 0) + 1);
    return { role, i, dead: k <= (deadCount[role] || 0) };
  });
  const nAlive = tiles.filter(t => !t.dead).length;
  const key = tiles.map(t => t.role + (t.dead ? 'x' : '')).join('|') + ':' + S.me.role;
  box.hidden = false;
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  let mine = false;
  box.innerHTML = `<span class="rs-count alive"><b>${nAlive}</b> en vie</span><div class="rs-tiles">${tiles.map(t => {
    const r = R(t.role) || { icon: '?', name: t.role };
    const id = `${t.role}#${t.i}`;
    const died = rosterSeen.get(id) === true && t.dead;
    rosterSeen.set(id, !t.dead);
    const me = !mine && !t.dead && S.me.alive && t.role === S.me.role && (mine = true);
    const team = t.role === 'loup' ? 'wolf' : ['assassin', 'pyromane'].includes(t.role) ? 'solo' : 'vil';
    return `<div class="rt ${t.dead ? 'dead' : 'alive'} ${died ? 'died' : ''} ${me ? 'me' : ''} t-${team}" title="${esc(r.name)}${t.dead ? ' (mort)' : ' (en vie)'}${me ? ' — vous' : ''}"><span class="rt-ic">${r.icon}</span></div>`;
  }).join('')}</div><span class="rs-count dead">☠ <b>${tiles.length - nAlive}</b></span>`;
}

// ============================================ bannière « C'est votre tour »
// grande bannière animée + petit son + vibration quand c'est à vous d'agir, puis une pastille
// discrète en haut de l'écran (avec le temps restant) tant que vous n'avez pas agi
const TURN_TXT = {
  loup: ['🐺', 'À vous de chasser !', 'Vous êtes dehors : allez griffer la maison de votre victime (E)', '#e5533c'],
  voyante: ['🔮', 'À vous, Voyante !', 'Ouvrez la boîte aux lettres d\'une maison pour lire un rôle (E)', '#9b7bff'],
  cupidon: ['💘', 'À vous, Cupidon !', 'Choisissez les deux amoureux dans le panneau', '#ff5fb8'],
  garde: ['🛡️', 'À vous, Garde !', 'Allez devant la maison à protéger cette nuit (E)', '#4fa3ff'],
  assassin: ['🗡️', 'À vous, Assassin…', 'Allez poignarder l\'habitant d\'une maison (E)', '#b0b8c8'],
  pyromane: ['🔥', 'À vous, Pyromane !', 'Huilez une maison (E), ou allumez votre briquet', '#ff8a2b'],
  sorciere: ['🧪', 'À vous, Sorcière !', 'Sauvez la victime ou empoisonnez quelqu\'un', '#3fcf8e'],
  petitefille: ['👧', 'Les loups sont dehors…', 'Entrouvrez un rideau pour les espionner (Q / D)', '#f0c36b'],
  vote: ['🗳️', 'Au vote !', 'Cliquez sur un joueur, ou choisissez « Pas de vote »', '#e0b34a'],
  mayor: ['🎖️', 'Élisez le maire !', 'Votez pour un joueur (même vous), ou « Pas de vote »', '#e0b34a'],
  hunter: ['🏹', 'Dernière balle !', 'Vous mourez : tirez sur un joueur avant la fin du temps', '#e5533c'],
  heir: ['🎖️', 'Votre successeur', 'Choisissez qui portera l\'écharpe de maire', '#e0b34a'],
};
function turnKind() {
  if (!S || S.phase === 'lobby' || S.phase === 'end') return null;
  if (S.phase === 'heir') return S.heirFrom === myId ? 'heir' : null;
  if (!S.me.alive) return null;
  if (S.phase === 'hunter') return S.hunterId === myId ? 'hunter' : null;
  if (S.phase === 'vote' || S.phase === 'mayor') return (S.votes || {})[myId] ? null : S.phase;
  if (S.phase === 'witch') return S.witch && !S.witch.done ? 'sorciere' : null;
  if (S.phase === 'night') {
    if (isGirlNight() && S.step === 'loups' && !S.peek) return 'petitefille';
    if (needsAction()) return S.step === 'loups' ? 'loup' : TURN_TXT[S.me.role] ? S.me.role : null;
  }
  return null;
}
const turnUI = { key: '', bigUntil: 0, title: '' };
function turnChime() {
  try {
    const ctx = turnUI.ctx || (turnUI.ctx = new (window.AudioContext || window.webkitAudioContext)());
    ctx.resume().catch(() => {});
    [[660, 0], [880, .14], [1320, .28]].forEach(([f, t]) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'triangle'; o.frequency.value = f;
      g.gain.setValueAtTime(0, ctx.currentTime + t);
      g.gain.linearRampToValueAtTime(.16, ctx.currentTime + t + .02);
      g.gain.exponentialRampToValueAtTime(.001, ctx.currentTime + t + .5);
      o.connect(g).connect(ctx.destination); o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + .55);
    });
  } catch (e) { /* ignore */ }
  try { if (navigator.vibrate) navigator.vibrate([120, 60, 120]); } catch (e) { /* ignore */ }
}
function updateTurnBanner() {
  const tb = $('#turnBanner'), k = turnKind();
  if (!k) {
    if (!tb.hidden) { tb.hidden = true; turnUI.key = ''; }
    if (turnUI.title) { document.title = turnUI.title; turnUI.title = ''; }
    return;
  }
  const key = `${S.phase}:${S.step || ''}:${S.day}:${k}`;
  if (key !== turnUI.key) { // un nouveau tour commence : grande bannière
    turnUI.key = key; turnUI.bigUntil = Date.now() + 3800;
    const [ic, t, sub, col] = TURN_TXT[k];
    tb.style.setProperty('--tb', col);
    tb.querySelector('.tb-icon').textContent = ic;
    tb.querySelector('.tb-title').textContent = t;
    tb.querySelector('.tb-sub').textContent = gp.active ? sub.replace(/\(E\)/, `(${GL().A})`) : sub;
    tb.hidden = false;
    tb.classList.remove('mini'); tb.classList.remove('enter'); void tb.offsetWidth; tb.classList.add('enter');
    turnChime();
    if (document.hidden && !turnUI.title) { turnUI.title = document.title; document.title = '🔔 À vous de jouer !'; }
  }
  const mini = Date.now() > turnUI.bigUntil;
  if (tb.classList.contains('mini') !== mini) tb.classList.toggle('mini', mini);
  const tl = timeLeft();
  const tt = tl != null ? `${Math.floor(tl / 60)}:${String(tl % 60).padStart(2, '0')}` : '';
  const te = tb.querySelector('.tb-time');
  if (te.textContent !== tt) te.textContent = tt;
  tb.classList.toggle('urgent', tl != null && tl <= 10);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && turnUI.title) { document.title = turnUI.title; turnUI.title = ''; } });
$('#turnBanner').addEventListener('click', () => { turnUI.bigUntil = 0; });

function needsAction() {
  if (S.phase === 'heir') return S.heirFrom === myId; // le maire mort désigne son successeur
  if (!S.me.alive) return false;
  const r = S.me.role;
  if (S.phase === 'night') return (r === 'loup' && S.step === 'loups' && !(S.wolfVotes || {})[myId]) || (r === 'voyante' && S.step === 'voyante' && !S.seerTarget) || (r === 'cupidon' && S.step === 'cupidon' && !S.cupid) || (roleOut() && true);
  if (S.phase === 'witch') return !!(S.witch && !S.witch.done);
  if (S.phase === 'vote') return !(S.votes || {})[myId];
  if (S.phase === 'hunter') return S.hunterId === myId;
  if (S.phase === 'mayor') return !(S.votes || {})[myId];
  return false;
}
requestAnimationFrame(frame);

// ============================================= informations de nuit
// envoyées par le serveur : rideau entrouvert vu par les loups, danger pour la Petite Fille
const nightInfo = { ajar: null, danger: 0 };
socket.on('hear', m => {
  nightInfo.ajar = m.ajar || null; nightInfo.danger = m.danger || 0;
  if (m.out) { voice.out = new Set(m.out); voice.vol = m.vol || {}; voice.anon = new Set(m.anon || []); if (voice.ghost !== !!m.ghost) { voice.ghost = !!m.ghost; updateVoiceBtn(); } routeVoice(); }
  const bar = document.getElementById('detectBar');
  if (bar) bar.style.width = Math.round((m.detect || 0) * 100) + '%';
});

// ============================================================= VOIX
// Chat vocal de proximité (WebRTC, de joueur à joueur). Le serveur, qui connaît les règles et les
// positions, dit à qui envoyer sa voix et à quel volume entendre chacun (plus on est loin, moins on
// entend). La Petite Fille entend la voix des loups déformée pour ne pas les reconnaître.
const voice = { on: false, muted: false, track: null, actx: null, localAn: null,
  peers: new Map(), levels: new Map(), out: new Set(), vol: {}, anon: new Set(), ghost: false };
const ICE_DEFAULT = [{ urls: 'stun:stun.l.google.com:19302' }];
const DISGUISE_WORKLET = `
class Disguise extends AudioWorkletProcessor {
  constructor() { super(); this.size = 8192; this.buf = new Float32Array(this.size); this.w = 0; this.win = 1400; this.ph = 0; this.ratio = 0.7; this.t = 0; }
  read(pos) { pos = ((pos % this.size) + this.size) % this.size; const i = Math.floor(pos), f = pos - i; return this.buf[i] * (1 - f) + this.buf[(i + 1) % this.size] * f; }
  process(inputs, outputs) {
    const inp = inputs[0] && inputs[0][0], outs = outputs[0];
    if (!outs || !outs[0]) return true;
    const out = outs[0];
    for (let i = 0; i < out.length; i++) {
      this.buf[this.w] = inp ? inp[i] : 0;
      this.ph += (1 - this.ratio) / this.win; if (this.ph >= 1) this.ph -= 1;
      const p1 = this.ph, p2 = (this.ph + 0.5) % 1;
      let y = this.read(this.w - p1 * this.win - 1) * (1 - Math.abs(2 * p1 - 1)) + this.read(this.w - p2 * this.win - 1) * (1 - Math.abs(2 * p2 - 1));
      this.t += 1 / sampleRate;
      y *= 0.7 + 0.3 * Math.sin(2 * Math.PI * 38 * this.t);
      out[i] = Math.tanh(y * 1.8) * 0.9;
      this.w = (this.w + 1) % this.size;
    }
    for (let c = 1; c < outs.length; c++) outs[c].set(out);
    return true;
  }
}
registerProcessor('disguise', Disguise);`;
// la Petite Fille entend les loups avec une voix grave et grondante (déformée chez elle seulement :
// les loups entre eux s'entendent normalement)
async function ensureWorklet() {
  if (voice.workletOk) return true;
  if (voice.workletLoading) return false;
  voice.workletLoading = true;
  try {
    const url = URL.createObjectURL(new Blob([DISGUISE_WORKLET], { type: 'application/javascript' }));
    await voice.actx.audioWorklet.addModule(url);
    voice.workletOk = true;
  } catch (e) { console.warn('déformation indisponible', e); }
  voice.workletLoading = false;
  return voice.workletOk;
}
function wirePeer(peer, disguised) {
  if (!peer.src || peer.disg === disguised) return;
  if (disguised && !voice.workletOk) { ensureWorklet(); return; } // on réessaiera au prochain passage
  try { peer.src.disconnect(); } catch (e) { /* ignore */ }
  if (peer.fx) { try { peer.fx.node.disconnect(); peer.fx.lp.disconnect(); } catch (e) { /* ignore */ } peer.fx = null; }
  if (disguised) {
    const node = new AudioWorkletNode(voice.actx, 'disguise', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
    const lp = voice.actx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200;
    peer.src.connect(node).connect(lp).connect(peer.gain);
    peer.fx = { node, lp };
  } else peer.src.connect(peer.gain);
  peer.disg = disguised;
}
function analyser(stream) {
  try {
    const src = voice.actx.createMediaStreamSource(stream);
    const an = voice.actx.createAnalyser(); an.fftSize = 512; src.connect(an);
    return { an, buf: new Uint8Array(an.fftSize) };
  } catch (e) { return null; }
}
function level(a) {
  if (!a) return 0;
  a.an.getByteTimeDomainData(a.buf);
  let s = 0; for (const v of a.buf) { const d = (v - 128) / 128; s += d * d; }
  return Math.sqrt(s / a.buf.length);
}
function updateVoiceBtn() {
  const b = $('#voiceBtn');
  if (voice.on && voice.ghost) { // mort : on ne parle plus qu'aux autres morts
    b.textContent = isTouch ? (voice.muted || !voice.track ? '👻🔇' : '👻') : !voice.track ? '👻 Écoute' : voice.muted ? '👻 Coupé' : '👻 Morts';
    b.title = 'Vous êtes mort : seuls les autres morts vous entendent (les vivants, non). Vous entendez encore les vivants proches. Touche M : couper / rouvrir.';
    b.classList.toggle('on', !!voice.track && !voice.muted); b.classList.toggle('off', voice.muted); return;
  }
  b.textContent = isTouch ? (!voice.on ? '🎙️' : !voice.track ? '🎧' : voice.muted ? '🔇' : '🎙️') // téléphone : icône seule
    : !voice.on ? '🎙️ Micro' : !voice.track ? '🎧 Écoute' : voice.muted ? '🔇 Coupé' : '🎙️ Ouvert';
  b.title = !voice.on ? 'Activer le micro (chat vocal de proximité)' : !voice.track ? 'Micro indisponible : vous entendez les autres' : voice.muted ? 'Rouvrir le micro (touche M)' : 'Couper le micro (touche M)';
  b.classList.toggle('on', voice.on && !!voice.track && !voice.muted);
  b.classList.toggle('off', voice.on && voice.muted);
}
async function startVoice() {
  if (voice.on) return;
  voice.actx = new (window.AudioContext || window.webkitAudioContext)();
  voice.actx.resume().catch(() => {});
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('insecure');
    await openMic();
    addLog('🎙️ Micro activé : les joueurs proches vous entendent (plus ils sont loin, moins ils vous entendent). Touche M : couper / rouvrir.', 'sys');
  } catch (e) {
    addLog(window.isSecureContext ? '🎙️ Micro refusé ou introuvable : vous entendez les autres, mais eux ne vous entendent pas.' : '🎙️ Le micro ne marche qu\'en https : vous entendez seulement les autres.', 'sys warnm');
  }
  voice.on = true;
  updateVoiceBtn();
  if (roomCode) socket.emit('voice-join');
}
// ouvre le micro choisi dans les Paramètres (ou celui par défaut) et le branche à la place de l'ancien
async function openMic() {
  const stream = await getMic();
  const old = voice.track;
  voice.track = stream.getAudioTracks()[0];
  voice.localAn = analyser(stream);
  if (old && old !== voice.track) old.stop();
  routeVoice(); updateVoiceBtn(); fillMics();
}
function toggleMute() {
  if (!voice.on) return startVoice();
  if (!voice.track) return;
  voice.muted = !voice.muted;
  updateVoiceBtn(); routeVoice();
}
$('#voiceBtn').onclick = toggleMute;
updateVoiceBtn();
addEventListener('keydown', e => {
  if ((e.key === 'm' || e.key === 'M') && !e.repeat && !e.ctrlKey && !e.metaKey && document.activeElement !== chatIn
    && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName) && !$('#game').hidden) toggleMute();
});
// après une (re)connexion au salon, le vocal se rebranche tout seul
function rejoinVoice() {
  for (const id of [...voice.peers.keys()]) closePeer(id);
  if (voice.on) socket.emit('voice-join');
}
function createPeer(id, initiator) {
  closePeer(id);
  const pc = new RTCPeerConnection({ iceServers: (CFG && CFG.iceServers) || ICE_DEFAULT });
  // le son passe par l'élément audio (muet, nécessaire à Chrome) puis par un gain WebAudio (volume selon la distance)
  const audio = document.createElement('audio');
  audio.autoplay = true; audio.playsInline = true; audio.muted = true;
  document.body.appendChild(audio);
  const gain = voice.actx.createGain(); gain.gain.value = 0; gain.connect(voice.actx.destination);
  const peer = { pc, audio, gain, src: null, sender: null, sending: undefined, pending: [], an: null };
  voice.peers.set(id, peer);
  pc.onicecandidate = e => { if (e.candidate) socket.emit('rtc', { to: id, data: { candidate: e.candidate } }); };
  pc.ontrack = e => {
    const st = e.streams[0] || new MediaStream([e.track]);
    audio.srcObject = st; audio.play().catch(() => {});
    try { peer.src = voice.actx.createMediaStreamSource(st); peer.src.connect(gain); peer.disg = false; } catch (err) { audio.muted = false; } // secours : élément audio
    peer.an = analyser(st);
  };
  pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') closePeer(id); };
  if (initiator) {
    const tr = pc.addTransceiver('audio', { direction: 'sendrecv' });
    peer.sender = tr.sender;
    pc.createOffer().then(o => pc.setLocalDescription(o)).then(() => socket.emit('rtc', { to: id, data: { sdp: pc.localDescription } })).catch(console.error);
  }
  return peer;
}
function closePeer(id) {
  const p = voice.peers.get(id);
  if (!p) return;
  try { p.pc.close(); } catch (e) { /* ignore */ }
  try { p.gain.disconnect(); if (p.src) p.src.disconnect(); if (p.fx) { p.fx.node.disconnect(); p.fx.lp.disconnect(); } } catch (e) { /* ignore */ }
  p.audio.remove();
  voice.peers.delete(id); voice.levels.delete(id);
}
socket.on('voice-peers', ids => { if (voice.on) for (const id of ids) createPeer(id, true); });
socket.on('voice-gone', id => closePeer(id));
socket.on('rtc', async ({ from, data }) => {
  if (!voice.on) return;
  let peer = voice.peers.get(from);
  try {
    if (data.sdp) {
      if (data.sdp.type === 'offer') {
        peer = createPeer(from, false);
        await peer.pc.setRemoteDescription(data.sdp);
        const tr = peer.pc.getTransceivers()[0];
        tr.direction = 'sendrecv'; peer.sender = tr.sender;
        await peer.pc.setLocalDescription(await peer.pc.createAnswer());
        socket.emit('rtc', { to: from, data: { sdp: peer.pc.localDescription } });
      } else if (peer) await peer.pc.setRemoteDescription(data.sdp);
      if (peer) { for (const c of peer.pending) await peer.pc.addIceCandidate(c).catch(() => {}); peer.pending = []; }
    } else if (data.candidate && peer) {
      if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(data.candidate).catch(() => {});
      else peer.pending.push(data.candidate);
    }
  } catch (e) { console.error('rtc', e); }
});
// envoie ma voix seulement à ceux qui ont le droit de l'entendre, règle le volume de chacun
function routeVoice() {
  if (!voice.on) return;
  for (const [id, peer] of voice.peers) {
    const t = voice.track && !voice.muted && voice.out.has(id) ? voice.track : null;
    if (peer.sender && peer.sending !== t) { peer.sending = t; peer.sender.replaceTrack(t).catch(() => {}); }
    const anon = voice.anon.has(id);
    wirePeer(peer, anon);
    // voix anonyme pas encore déformée : on la coupe plutôt que de trahir le loup
    const v = anon && peer.disg !== true ? 0 : (voice.vol[id] || 0) * volFactor(id);
    peer.gain.gain.setTargetAtTime(v, voice.actx.currentTime, 0.08);
    if (!peer.src) peer.audio.volume = anon ? 0 : Math.min(1, v);
  }
}
setInterval(routeVoice, 500);
// qui parle (anneau vert sous le personnage)
setInterval(() => {
  if (!voice.on) return;
  voice.levels.set(myId, voice.track && !voice.muted && voice.out.size ? level(voice.localAn) : 0);
  for (const [id, peer] of voice.peers) voice.levels.set(id, (voice.vol[id] || 0) > 0 ? level(peer.an) : 0);
}, 100);

// ============================================ action contextuelle (touche E ou bouton tactile)
function eAction() {
  if (!S) return null;
  const mb = nearMailbox(); if (mb) return { label: '📬 Ouvrir', run: () => socket.emit('seer-mailbox', mb.house.i) };
  const hs = nearHouseToScratch(); if (hs) return { label: '🐾 Griffer', run: () => socket.emit('scratch', hs.house.i) };
  const wt = witchTarget(); if (wt) return { label: wt.act === 'save' ? '💚 Sauver' : '☠️ Empoisonner', run: () => socket.emit('witch-house', wt.p.house.i) };
  const rt = roleTarget();
  if (rt && rt.label.includes('E :')) return { label: { garde: '🛡️ Protéger', assassin: '🗡️ Poignarder', pyromane: '🛢️ Huiler' }[S.me.role], run: () => socket.emit('house-act', rt.p.house.i) };
  // Petite Fille : sur téléphone, un bouton pour entrouvrir / refermer le rideau
  if (isGirlNight() && S.step === 'loups') return { girl: true, label: S.peek ? '🪟 Refermer' : '🪟 Rideau', run: () => (S.peek ? closeCurtain() : openCurtain(1)) };
  return null;
}

// ============================================ commandes tactiles
const joy = { x: 0, y: 0, active: false, id: null };
let lastStepKey = '';
if (isTouch) {
  const joyEl = $('#joy'), knob = $('#joyKnob');
  const joyMove = e => {
    const r = joyEl.getBoundingClientRect(), R0 = r.width / 2;
    let dx = e.clientX - (r.left + R0), dy = e.clientY - (r.top + R0);
    const l = Math.hypot(dx, dy); if (l > R0) { dx *= R0 / l; dy *= R0 / l; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    joy.x = dx / R0; joy.y = dy / R0;
  };
  joyEl.addEventListener('pointerdown', e => { joy.active = true; joy.id = e.pointerId; joyEl.setPointerCapture(e.pointerId); joyMove(e); e.preventDefault(); });
  joyEl.addEventListener('pointermove', e => { if (joy.active && e.pointerId === joy.id) joyMove(e); });
  const joyEnd = e => { if (e.pointerId !== joy.id) return; joy.active = false; joy.x = joy.y = 0; knob.style.transform = ''; };
  joyEl.addEventListener('pointerup', joyEnd); joyEl.addEventListener('pointercancel', joyEnd);
  $('#actBtn').addEventListener('click', () => { const a = eAction(); if (a) a.run(); });
  $('#phoneBtn').addEventListener('click', () => { if (canPhone()) socket.emit('phone'); });
  $('#emoteToggle').addEventListener('click', () => $('#emoteBar').classList.toggle('open'));
  document.querySelectorAll('#emoteBar [data-emote]').forEach(b => b.addEventListener('click', () => $('#emoteBar').classList.remove('open')));
  $('#panelBtn').addEventListener('click', () => $('#panel').classList.toggle('open'));
  $('#chatBtn').addEventListener('click', () => {
    const c = $('#chat'); c.classList.toggle('typing');
    if (c.classList.contains('typing')) setTimeout(() => chatIn.focus(), 50); else chatIn.blur();
  });
  chatIn.placeholder = 'Message (joueurs proches)…';
  chatIn.addEventListener('blur', () => setTimeout(() => { if (!chatIn.value) $('#chat').classList.remove('typing'); }, 150));
  // boutons qui suivent la situation
  setInterval(() => {
    if (!S) return;
    const a = eAction(), b = $('#actBtn');
    b.hidden = !a; if (a && b.textContent !== a.label) b.textContent = a.label;
    document.body.classList.toggle('has-action', !!a && !a.girl);
    const pb = $('#phoneBtn'); pb.hidden = !canPhone(); pb.textContent = S.call ? '📵' : '📞';
    $('#panelBtn').classList.toggle('alert', !$('#panel').classList.contains('open') && needsAction());
    $('#joy').style.visibility = canMoveClient() ? 'visible' : 'hidden';
  }, 200);
}
// mode développeur sans clavier : 5 appuis rapides sur le logo
{
  let taps = [];
  const logo = document.querySelector('#login h1.logo');
  if (logo) logo.addEventListener('click', () => { const t = Date.now(); taps = taps.filter(x => t - x < 3000); taps.push(t); if (taps.length >= 5) { taps = []; openDev(); } });
}

// ---------------------------------------------------------------- plein écran (téléphone / tablette)
// Android, iPad : API Fullscreen (+ paysage verrouillé). iPhone : Safari ne la permet pas → on explique
// comment installer le jeu sur l'écran d'accueil (manifest « fullscreen »), d'où il s'ouvre sans barre.
const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement || null;
const fsApi = !!(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen);
// appli installée (écran d'accueil) ; en plein écran « API », Chrome répond aussi display-mode: fullscreen, d'où le !fsEl()
const standalone = () => navigator.standalone === true || (!fsEl() && matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches);
function enterFullscreen() {
  const el = document.documentElement;
  if (fsEl() || standalone()) return Promise.resolve(true);
  if (!fsApi) return Promise.resolve(false);
  const req = el.requestFullscreen ? el.requestFullscreen({ navigationUI: 'hide' }) : el.webkitRequestFullscreen();
  return Promise.resolve(req).then(() => {
    try { const o = screen.orientation; if (o && o.lock) o.lock('landscape').catch(() => {}); } catch (e) { /* ignore */ }
    return true;
  }).catch(() => false);
}
function toggleFullscreen() {
  if (fsEl()) { (document.exitFullscreen || document.webkitExitFullscreen).call(document); return; }
  if (!fsApi) { $('#fsHelp').hidden = false; return; }
  enterFullscreen();
}
function updateFsButtons() {
  const on = !!fsEl(), show = isTouch && !standalone();
  $('#fsBtn').hidden = !show; $('#fsHomeBtn').hidden = !show || on;
  $('#fsBtn').textContent = on ? '🗗' : '⛶';
  $('#fsBtn').title = on ? 'Quitter le plein écran' : 'Plein écran';
}
$('#fsBtn').onclick = toggleFullscreen;
$('#fsHomeBtn').onclick = toggleFullscreen;
$('#fsHelpClose').onclick = () => { $('#fsHelp').hidden = true; };
$('#fsHelp').onclick = e => { if (e.target.id === 'fsHelp') $('#fsHelp').hidden = true; };
document.addEventListener('fullscreenchange', updateFsButtons);
document.addEventListener('webkitfullscreenchange', updateFsButtons);
updateFsButtons();
// au premier appui dans le jeu, passer en plein écran automatiquement (Android / iPad)
if (isTouch && fsApi) document.getElementById('game').addEventListener('pointerdown', () => enterFullscreen(), { once: true });

// ============================================ manette (API Gamepad, disposition standard Xbox / PlayStation)
// Stick gauche : se déplacer · stick droit : caméra · LT / RT : zoom
// Ⓐ : action (griffer, boîte aux lettres, protéger…) · Ⓑ : retour · Ⓨ / Start : naviguer dans le panneau
// Ⓧ : téléphone des amoureux · croix : emotes (Select : 🖕) · LB / RB : rideau gauche / droit (Petite Fille)
const gp = { active: false, prev: [], move: { x: 0, y: 0 }, focusIdx: -1, panelNav: false, ps: false };
// symboles affichés : PlayStation (✕ ○ □ △) ou Xbox (Ⓐ Ⓑ Ⓧ Ⓨ), selon la manette branchée
const GL = () => gp.ps
  ? { A: '✕', B: '○', X: '□', Y: '△', LB: 'L1', RB: 'R1', LT: 'L2', RT: 'R2', SEL: 'Create', START: 'Options', NAME: 'PlayStation' }
  : { A: 'Ⓐ', B: 'Ⓑ', X: 'Ⓧ', Y: 'Ⓨ', LB: 'LB', RB: 'RB', LT: 'LT', RT: 'RT', SEL: 'View', START: 'Menu', NAME: 'Xbox' };
function updateGpHint() {
  const g = GL();
  $('#gpHint').textContent = `🎮 Stick G : bouger · Stick D : caméra · ${g.A} action · ${g.Y} panneau · ${g.B} retour · ✚ emotes · ${g.X} téléphone · ${g.LT}/${g.RT} zoom`;
}
const isPlayStation = id => /playstation|dualshock|dualsense|wireless controller|054c/i.test(id || '');
const GP_DZ = 0.2;
const gpDz = v => (Math.abs(v || 0) < GP_DZ ? 0 : (v - Math.sign(v) * GP_DZ) / (1 - GP_DZ));
const isShown = el => el && el.offsetParent !== null;
window.addEventListener('gamepadconnected', e => {
  gp.ps = isPlayStation(e.gamepad.id); updateGpHint();
  const g = GL();
  addLog(`🎮 Manette ${g.NAME} connectée : ${g.A} action · ${g.Y} panneau · ${g.B} retour · croix : emotes.`, 'sys');
  lastPanelKey = ''; if (S) renderPanel();
});
window.addEventListener('gamepaddisconnected', () => { gp.move.x = gp.move.y = 0; addLog('🎮 Manette déconnectée.', 'sys'); });
// éléments que la croix permet de parcourir, selon ce qui est affiché
function gpFocusables() {
  let root = null;
  if (!$('#modal').hidden) root = $('#modal');
  else if (!$('#devModal').hidden) root = $('#devModal');
  else if (!$('#login').hidden) root = $('#login');
  else if (gp.panelNav) root = $('#panelBody');
  if (!root) return [];
  return [...root.querySelectorAll('button:not([disabled]), input, select')].filter(isShown);
}
function gpApplyFocus(list) {
  document.querySelectorAll('.gp-focus').forEach(el => { if (el !== list[gp.focusIdx]) el.classList.remove('gp-focus'); });
  const el = list[gp.focusIdx];
  if (el && !el.classList.contains('gp-focus')) { el.classList.add('gp-focus'); el.scrollIntoView({ block: 'nearest' }); }
}
function gpMoveFocus(list, d) {
  if (!list.length) return;
  gp.focusIdx = gp.focusIdx < 0 ? (d > 0 ? 0 : list.length - 1) : (gp.focusIdx + d + list.length) % list.length;
  gpApplyFocus(list);
}
function setPanelNav(on) {
  gp.panelNav = on; gp.focusIdx = -1;
  document.querySelectorAll('.gp-focus').forEach(el => el.classList.remove('gp-focus'));
  if (isTouch) $('#panel').classList.toggle('open', on);
  $('#panel').classList.toggle('gp-nav', on);
  if (on) gpMoveFocus(gpFocusables(), 1);
}
let gpLastRoot = null;
function pollGamepad() {
  requestAnimationFrame(pollGamepad);
  const pads = navigator.getGamepads ? [...navigator.getGamepads()] : [];
  const pad = pads.find(p => p && p.connected);
  if (!pad) { gp.move.x = gp.move.y = 0; return; }
  const down = i => !!(pad.buttons[i] && pad.buttons[i].pressed);
  const hit = i => down(i) && !gp.prev[i];
  if (!gp.active && (pad.buttons.some(b => b.pressed) || pad.axes.some(a => Math.abs(a) > 0.5))) {
    gp.ps = isPlayStation(pad.id); updateGpHint();
    gp.active = true; document.body.classList.add('gamepad'); lastPanelKey = ''; if (S) renderPanel();
  }
  // déplacement + caméra
  gp.move.x = gpDz(pad.axes[0]); gp.move.y = gpDz(pad.axes[1]);
  const rx = gpDz(pad.axes[2]), ry = gpDz(pad.axes[3]);
  if (scene3d && (rx || ry)) {
    if (isGirlNight() && S.peek) { // Petite Fille : le stick droit tourne la tête derrière le rideau
      const h = myHouse();
      if (h) { peekAngle = Math.max(h.face - 0.7, Math.min(h.face + 0.7, peekAngle + rx * 0.03)); peekPitch = Math.max(-0.35, Math.min(0.25, peekPitch - ry * 0.02)); sendPeek(false); }
    } else scene3d.rotate(-rx * 0.045, ry * 0.025);
  }
  if (scene3d) { const lt = pad.buttons[6] ? pad.buttons[6].value : 0, rt = pad.buttons[7] ? pad.buttons[7].value : 0; if (lt > 0.1) scene3d.zoomBy(1 + lt * 0.03); if (rt > 0.1) scene3d.zoomBy(1 - rt * 0.03); }
  // interface : fenêtres, accueil ou panneau en mode navigation
  const list = gpFocusables();
  const root = list.length ? list[0].closest('#modal, #devModal, #login, #panelBody') : null;
  if (root !== gpLastRoot) { gpLastRoot = root; gp.focusIdx = -1; if (root && root !== $('#panelBody')) gpMoveFocus(list, 1); }
  if (list.length) {
    if (gp.focusIdx >= list.length) gp.focusIdx = list.length - 1;
    gpApplyFocus(list); // le panneau se redessine souvent : on remet la surbrillance
    if (hit(12) || hit(14)) gpMoveFocus(list, -1);
    if (hit(13) || hit(15)) gpMoveFocus(list, 1);
    if (hit(0)) { const el = list[gp.focusIdx]; if (el) { if (el.tagName === 'INPUT' && el.type !== 'checkbox') el.focus(); else el.click(); } }
    if (hit(1)) {
      if (!$('#modal').hidden) $('#modal').hidden = true;
      else if (!$('#devModal').hidden) $('#devModal').hidden = true;
      else if (gp.panelNav) setPanelNav(false);
    }
  } else if (S && joined) {
    // en jeu : action, emotes, téléphone, rideaux
    if (hit(0)) { const a = eAction(); if (a) a.run(); }
    if (hit(12)) emote('up');
    if (hit(13)) emote('down');
    if (hit(15)) emote('point');
    if (hit(14)) emote('maybe');
    if (hit(8)) emote('middle');
    if (isGirlNight() && S.step === 'loups') {
      if (hit(4)) openCurtain(0);
      if (hit(5)) openCurtain(1);
      if (hit(1)) closeCurtain();
    }
  }
  if (S && joined && $('#modal').hidden && (hit(3) || hit(9))) setPanelNav(!gp.panelNav);
  if (S && joined && hit(2) && canPhone()) socket.emit('phone');
  gp.prev = pad.buttons.map(b => b.pressed);
}
requestAnimationFrame(pollGamepad);
