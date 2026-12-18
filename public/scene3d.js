// =====================================================================
//  Rendu 3D du village (Three.js)
//  Coordonnées du serveur en « px » : X = x/20, Z = y/20 (1 unité ≈ 1 m)
// =====================================================================
import * as THREE from 'three';

const SC = 1 / 20;
const toW = (x, y) => new THREE.Vector3(x * SC, 0, y * SC);

// ------------------------------------------------------------ textures
function seeded(seed) { return () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; }
function canvasTex(size, draw, repeat = 1) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function noiseFill(g, s, base, cols, n, rand, wmin = 2, wmax = 6) {
  g.fillStyle = base; g.fillRect(0, 0, s, s);
  for (let i = 0; i < n; i++) { g.fillStyle = cols[Math.floor(rand() * cols.length)]; g.fillRect(rand() * s, rand() * s, wmin + rand() * (wmax - wmin), wmin + rand() * (wmax - wmin)); }
}
function makeTextures() {
  const r = seeded(7);
  return {
    grass: canvasTex(256, (g, s) => noiseFill(g, s, '#4a7a3a', ['#55883f', '#3f6d32', '#5c9146', '#466f36'], 1800, r, 1, 4), 40),
    dirt: canvasTex(256, (g, s) => noiseFill(g, s, '#9c8160', ['#8d7354', '#a98d6a', '#7e664a'], 1400, r, 1, 5), 6),
    cobble: canvasTex(512, (g, s) => {
      g.fillStyle = '#6e6a62'; g.fillRect(0, 0, s, s);
      for (let y = 0; y < s; y += 32) for (let x = (y / 32) % 2 ? -16 : 0; x < s; x += 32) {
        const v = 120 + Math.floor(r() * 40); g.fillStyle = `rgb(${v},${v - 4},${v - 12})`;
        g.beginPath(); g.roundRect(x + 2, y + 2, 28, 28, 7); g.fill();
      }
    }, 6),
    plaster: canvasTex(256, (g, s) => noiseFill(g, s, '#e3d6b8', ['#d9caa8', '#ece2c8', '#d4c3a0'], 900, r, 1, 4), 1),
    stone: canvasTex(256, (g, s) => {
      g.fillStyle = '#5d5a55'; g.fillRect(0, 0, s, s);
      for (let y = 0; y < s; y += 28) for (let x = (y / 28) % 2 ? -22 : 0; x < s; x += 44) {
        const v = 110 + Math.floor(r() * 50); g.fillStyle = `rgb(${v},${v - 3},${v - 8})`;
        g.beginPath(); g.roundRect(x + 2, y + 2, 40, 24, 5); g.fill();
      }
    }, 1),
    roof: canvasTex(256, (g, s) => {
      g.fillStyle = '#7a3324'; g.fillRect(0, 0, s, s);
      for (let y = 0; y < s; y += 16) for (let x = (y / 16) % 2 ? -12 : 0; x < s; x += 24) {
        const v = Math.floor(r() * 30); g.fillStyle = `rgb(${150 + v},${70 + v / 2},${50})`;
        g.beginPath(); g.roundRect(x + 1, y + 1, 22, 15, [0, 0, 8, 8]); g.fill();
      }
    }, 1),
    wood: canvasTex(128, (g, s) => {
      g.fillStyle = '#6b4a2b'; g.fillRect(0, 0, s, s);
      for (let i = 0; i < 60; i++) { g.strokeStyle = r() < .5 ? '#5a3d22' : '#7a5634'; g.beginPath(); const y = r() * s; g.moveTo(0, y); g.lineTo(s, y + r() * 6 - 3); g.stroke(); }
    }, 1),
  };
}

// --------------------------------------------------------- sprites texte
function textSprite(lines, opt = {}) {
  const font = opt.font || '600 34px system-ui, sans-serif';
  const c = document.createElement('canvas'), g = c.getContext('2d');
  g.font = font;
  const lh = opt.lh || 42, pad = opt.pad || 14;
  const w = Math.min(900, Math.max(...lines.map(l => g.measureText(l).width)) + pad * 2);
  const h = lines.length * lh + pad * 1.4;
  c.width = Math.ceil(w); c.height = Math.ceil(h + (opt.tail ? 18 : 0));
  g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
  if (opt.bg) {
    g.fillStyle = opt.bg; g.beginPath(); g.roundRect(0, 0, w, h, 16); g.fill();
    if (opt.tail) { g.beginPath(); g.moveTo(w / 2 - 12, h); g.lineTo(w / 2 + 12, h); g.lineTo(w / 2, h + 18); g.fill(); }
  }
  if (opt.blur) g.filter = `blur(${opt.blur}px)`; // pseudo flouté
  lines.forEach((l, i) => {
    if (opt.stroke) { g.strokeStyle = opt.stroke; g.lineWidth = 7; g.strokeText(l, w / 2, pad * 0.7 + lh * (i + 0.5)); }
    g.fillStyle = opt.color || '#fff'; g.fillText(l, w / 2, pad * 0.7 + lh * (i + 0.5));
  });
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: opt.depthTest ?? true, transparent: true, fog: false }));
  const k = (opt.scale || 0.011);
  sp.scale.set(c.width * k, c.height * k, 1);
  sp.center.set(0.5, 0);
  sp.renderOrder = opt.renderOrder || 5;
  return sp;
}
function wrap(text, max = 26) {
  const words = text.split(' '), lines = []; let cur = '';
  for (const w of words) { if ((cur + ' ' + w).trim().length > max && cur) { lines.push(cur); cur = w; } else cur = (cur + ' ' + w).trim(); }
  lines.push(cur);
  return lines.slice(0, 4);
}
function disposeObj(o) {
  o.traverse(c => { if (c.material) { if (c.material.map) c.material.map.dispose(); c.material.dispose(); } });
}

// ================================================================ scène
// ------------------------------------------------- qualité graphique
// 2 = élevée, 1 = moyenne, 0 = basse. « auto » part d'une estimation de la machine puis baisse
// d'un cran tant que le jeu tourne à moins de ~30 images/s : le jeu reste fluide sur un petit ordinateur.
export function weakDevice() {
  const cores = navigator.hardwareConcurrency || 4, mem = navigator.deviceMemory || 8;
  let gpu = '';
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
    gpu = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
  } catch (e) { /* ignore */ }
  const softGpu = /swiftshader|llvmpipe|software|microsoft basic/i.test(gpu);
  const lowGpu = /intel.*(hd|uhd)\s*graphics(\s*[2-6]\d\d\b|\s*$)|gma|mali-[46]|adreno.*[3-5]\d\d/i.test(gpu);
  return { soft: softGpu, weak: softGpu || lowGpu || cores <= 2 || mem <= 2, gpu };
}

export function createScene(canvas, cfg, { onPick = null, mobile = false, quality = 'auto', onQuality = null, camFollow = true } = {}) {
  const hw = weakDevice();
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !hw.weak && quality !== 0, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#87b6e0');
  scene.fog = new THREE.Fog('#87b6e0', 60, 160);
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 400);
  const T = makeTextures();
  const C = toW(cfg.center.x, cfg.center.y);
  const VR = cfg.ring.rx * SC;

  // ---------------------------------------------------------- lumières
  const hemi = new THREE.HemisphereLight('#cfe6ff', '#4a5a30', 0.9);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight('#fff3dd', 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 150 });
  sun.shadow.bias = -0.0005;
  scene.add(sun, sun.target);
  const lantern = new THREE.PointLight('#ffcf8a', 0, 9, 1.6); // lanterne du joueur la nuit
  scene.add(lantern);
  const spot = new THREE.SpotLight('#dfe8ff', 0, 30, 0.3, 0.45, 1.2); // regard de la Petite Fille
  scene.add(spot, spot.target);
  const ajarLight = new THREE.PointLight('#ffc46b', 0, 10, 1.5); // porte entrouverte vue par les loups
  scene.add(ajarLight);

  // ------------------------------------------------------------ terrain
  const W = cfg.world.w * SC, H = cfg.world.h * SC;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(W + 80, H + 80), new THREE.MeshStandardMaterial({ map: T.grass, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.position.set(W / 2, 0, H / 2); ground.receiveShadow = true;
  scene.add(ground);
  const flat = (geo, mat, y, x = C.x, z = C.z, parent = scene) => { const m = new THREE.Mesh(geo, mat); m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); m.receiveShadow = true; parent.add(m); return m; };
  const dirtMat = new THREE.MeshStandardMaterial({ map: T.dirt, roughness: 1 });
  const SQ = 12; // rayon de la place
  flat(new THREE.CircleGeometry(SQ, 64), new THREE.MeshStandardMaterial({ map: T.cobble, roughness: .95 }), 0.04); // place
  const D = toW(cfg.den.x, cfg.den.y);
  // chemins : suivent la taille du village (resserré quand il y a peu de joueurs)
  const pathGroup = new THREE.Group(); scene.add(pathGroup);
  let pathR = 0;
  function buildPaths(vr) {
    if (Math.abs(vr - pathR) < .01) return;
    pathR = vr;
    pathGroup.children.forEach(m => m.geometry.dispose()); pathGroup.clear();
    flat(new THREE.RingGeometry(vr - 6.2, vr - 3.4, 96), dirtMat, 0.02, C.x, C.z, pathGroup);   // chemin circulaire
    for (let i = 0; i < 8; i++) { // allées vers la place
      const a = i * Math.PI / 4 + Math.PI / 8, len = vr - SQ - 3;
      const m = flat(new THREE.PlaneGeometry(2.4, len), dirtMat, 0.03, C.x + Math.cos(a) * (SQ + len / 2 - 1), C.z + Math.sin(a) * (SQ + len / 2 - 1), pathGroup);
      m.rotation.z = -a + Math.PI / 2;
    }
    // chemin vers la tanière
    const a = Math.atan2(D.z - C.z, D.x - C.x), from = C.clone().add(new THREE.Vector3(Math.cos(a) * (vr - 4.8), 0, Math.sin(a) * (vr - 4.8)));
    const len = from.distanceTo(D) - 6;
    const m = flat(new THREE.PlaneGeometry(2, len), dirtMat, 0.025, (from.x + D.x) / 2, (from.z + D.z) / 2, pathGroup);
    m.rotation.z = -a + Math.PI / 2;
  }

  // ------------------------------------------ cercle du conseil (vote)
  const stoneMat = new THREE.MeshStandardMaterial({ map: T.stone, roughness: .95 });
  const woodMat = new THREE.MeshStandardMaterial({ map: T.wood, roughness: .9 });
  const roofMatBase = new THREE.MeshStandardMaterial({ map: T.roof, roughness: .85 });
  const colliders = []; // {x,y,r} en px
  const CR = cfg.councilRadius * SC; // rayon où se tiennent les joueurs
  // dalle du conseil : anneau de pierre claire
  flat(new THREE.RingGeometry(CR - 1.1, CR + 1.1, 64), new THREE.MeshStandardMaterial({ color: '#b9ad95', roughness: .9 }), 0.05);
  flat(new THREE.RingGeometry(CR + 1.1, CR + 1.35, 64), new THREE.MeshStandardMaterial({ color: '#5d5346', roughness: .9 }), 0.055);
  // une place par maison : dalle ronde posée exactement là où le joueur se tient pendant le vote
  // (basse : on peut marcher dessus le reste du temps) — reconstruites avec les maisons
  const seatGeo = new THREE.CylinderGeometry(.8, .9, .1, 20), seatRimGeo = new THREE.TorusGeometry(.86, .06, 6, 24);
  const seatRimMat = new THREE.MeshStandardMaterial({ color: '#4a4138', roughness: .9 });
  const seatGroup = new THREE.Group(); scene.add(seatGroup);
  function buildSeats(list) {
    seatGroup.clear();
    for (const h of list) {
      const a = Math.atan2(h.y - cfg.center.y, h.x - cfg.center.x), x = C.x + Math.cos(a) * CR, z = C.z + Math.sin(a) * CR;
      const st = new THREE.Mesh(seatGeo, stoneMat); st.position.set(x, .06, z); st.receiveShadow = true; seatGroup.add(st);
      const rim = new THREE.Mesh(seatRimGeo, seatRimMat); rim.rotation.x = Math.PI / 2; rim.position.set(x, .1, z); seatGroup.add(rim);
    }
  }
  // feu de camp au centre
  const fire = new THREE.Group(); fire.position.copy(C); scene.add(fire);
  {
    for (let i = 0; i < 10; i++) {
      const a = i / 10 * Math.PI * 2, st = new THREE.Mesh(new THREE.DodecahedronGeometry(.35, 0), stoneMat);
      st.position.set(Math.cos(a) * 1.3, .2, Math.sin(a) * 1.3); st.castShadow = true; fire.add(st);
    }
    for (let i = 0; i < 5; i++) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(.13, .15, 1.8, 6), woodMat);
      log.rotation.set(Math.PI / 2 - .5, i / 5 * Math.PI * 2, 0, 'YXZ'); log.position.y = .45; log.castShadow = true; fire.add(log);
    }
  }
  const flames = [];
  for (const [r, h, col, y] of [[.7, 1.8, '#ff6a1a', .9], [.45, 1.3, '#ffb020', 1], [.25, .8, '#fff1a0', 1]]) {
    const f = new THREE.Mesh(new THREE.ConeGeometry(r, h, 8), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: .85, fog: false }));
    f.position.y = y; fire.add(f); flames.push(f);
  }
  const fireLight = new THREE.PointLight('#ff8a3a', 0, 22, 1.4); fireLight.position.y = 2; fire.add(fireLight);
  colliders.push({ x: cfg.center.x, y: cfg.center.y, r: 40 });
  // barrière lumineuse : on ne quitte pas le cercle pendant le vote
  const barrier = new THREE.Mesh(new THREE.CylinderGeometry(CR + .8, CR + .8, 1.6, 64, 1, true),
    new THREE.MeshBasicMaterial({ color: '#ffcf6b', transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, fog: false }));
  barrier.position.set(C.x, .8, C.z); scene.add(barrier);
  // marqueur rouge sous le joueur contre qui j'ai voté
  const voteMark = new THREE.Mesh(new THREE.RingGeometry(.75, 1.05, 32), new THREE.MeshBasicMaterial({ color: '#ff3b2f', transparent: true, opacity: .9, fog: false }));
  voteMark.rotation.x = -Math.PI / 2; voteMark.visible = false; scene.add(voteMark);

  // lanternes au bord de la place
  const lampBulbs = [], lampLights = [];
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + Math.PI / 16, x = C.x + Math.cos(a) * (SQ - .6), z = C.z + Math.sin(a) * (SQ - .6);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(.08, .1, 3, 8), new THREE.MeshStandardMaterial({ color: '#2a2a2a', metalness: .6, roughness: .4 }));
    post.position.set(x, 1.5, z); post.castShadow = true;
    const bulb = new THREE.Mesh(new THREE.BoxGeometry(.35, .45, .35), new THREE.MeshStandardMaterial({ color: '#ffe0a0', emissive: '#ffb648', emissiveIntensity: 0 }));
    bulb.position.set(x, 3.1, z);
    const l = new THREE.PointLight('#ffb35a', 0, 11, 1.6); l.position.set(x, 3, z);
    scene.add(post, bulb, l); lampBulbs.push(bulb); lampLights.push(l);
    colliders.push({ x: x / SC, y: z / SC, r: 8 });
  }

  // --------------------------------------------------------------- arbres
  {
    const rand = seeded(42), pines = [], oaks = [];
    for (let i = 0; i < 700; i++) {
      const x = rand() * cfg.world.w, y = rand() * cfg.world.h;
      const dc = Math.hypot(x - cfg.center.x, y - cfg.center.y);
      if (dc < cfg.ring.rx + 230 || Math.hypot(x - cfg.den.x, y - cfg.den.y) < 240) continue;
      const da = Math.atan2(cfg.den.y - cfg.center.y, cfg.den.x - cfg.center.x), pa = Math.atan2(y - cfg.center.y, x - cfg.center.x);
      if (Math.abs(Math.atan2(Math.sin(pa - da), Math.cos(pa - da))) < 0.09 && dc < 1150) continue; // dégager le chemin de la tanière
      (rand() < .6 ? pines : oaks).push({ x, y, s: .8 + rand() * .7, r: rand() * 6.28 });
      colliders.push({ x, y, r: 16 });
    }
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
    const inst = (geo, mat, list, y, sy = 1) => {
      const im = new THREE.InstancedMesh(geo, mat, list.length); im.castShadow = true; im.receiveShadow = true;
      list.forEach((t, i) => { q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.r); m4.compose(v.set(t.x * SC, y * t.s, t.y * SC), q, sc.set(t.s, t.s * sy, t.s)); im.setMatrixAt(i, m4); });
      scene.add(im);
    };
    const trunk = new THREE.MeshStandardMaterial({ color: '#5b3d22', roughness: 1 });
    inst(new THREE.CylinderGeometry(.22, .32, 2, 6), trunk, pines, 1);
    inst(new THREE.ConeGeometry(1.8, 3.2, 7), new THREE.MeshStandardMaterial({ color: '#24502b', roughness: 1, flatShading: true }), pines, 3);
    inst(new THREE.ConeGeometry(1.3, 2.6, 7), new THREE.MeshStandardMaterial({ color: '#2c5f31', roughness: 1, flatShading: true }), pines, 4.6);
    inst(new THREE.CylinderGeometry(.25, .35, 2.4, 6), trunk, oaks, 1.2);
    inst(new THREE.IcosahedronGeometry(1.9, 0), new THREE.MeshStandardMaterial({ color: '#3d7a35', roughness: 1, flatShading: true }), oaks, 3.6);
  }

  // -------------------------------------------------------------- tanière
  {
    const rockMat = new THREE.MeshStandardMaterial({ color: '#6b655b', roughness: 1, flatShading: true });
    const rand = seeded(9);
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * Math.PI * 2, r = 6.5 + rand() * 1.5;
      if (Math.abs(Math.atan2(Math.sin(a - 0.6), Math.cos(a - 0.6))) < 0.45) continue; // entrée côté village
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(1 + rand() * 1.3, 0), rockMat);
      rock.position.set(D.x + Math.cos(a) * r, .6, D.z + Math.sin(a) * r); rock.rotation.set(rand() * 3, rand() * 3, 0);
      rock.castShadow = true; scene.add(rock);
      colliders.push({ x: cfg.den.x + Math.cos(a) * r / SC, y: cfg.den.y + Math.sin(a) * r / SC, r: 26 });
    }
    const hill = new THREE.Mesh(new THREE.SphereGeometry(4.5, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), rockMat);
    hill.position.set(D.x - 2.5, 0, D.z - 3.5); hill.scale.y = .8; hill.castShadow = true; scene.add(hill);
    const cave = new THREE.Mesh(new THREE.CircleGeometry(1.8, 16, 0, Math.PI), new THREE.MeshBasicMaterial({ color: '#050505' }));
    cave.position.set(D.x - 1.2, 0.01, D.z - 0.3); cave.rotation.y = 0.6; scene.add(cave);
    flat(new THREE.CircleGeometry(7, 32), new THREE.MeshStandardMaterial({ color: '#5a5040', roughness: 1 }), 0.015, D.x, D.z);
    const bones = new THREE.Mesh(new THREE.CapsuleGeometry(.08, .7, 2, 6), new THREE.MeshStandardMaterial({ color: '#e8e0cc' }));
    bones.position.set(D.x + 1.5, .1, D.z + 1); bones.rotation.z = Math.PI / 2; scene.add(bones);
    const sign = textSprite(['🐺 Tanière'], { color: '#e8d9b8', stroke: '#000', scale: .02 });
    sign.position.set(D.x, 4.5, D.z); scene.add(sign);
    colliders.push({ x: cfg.den.x - 2.5 / SC, y: cfg.den.y - 3.5 / SC, r: 80 });
  }

  // -------------------------------------------------------------- maisons
  const ROOFS = ['#b55a3c', '#6d7a86', '#a8823e', '#8b3b2e', '#566b4a'];
  const WALLS = ['#e3d6b8', '#d8c7a4', '#efe5d0', '#cdb894'];
  const SHUTTERS = ['#3e6b48', '#2f5d8a', '#8a3b2f', '#6b5a3e', '#4b4f7a', '#7a6a2f'];
  const glassDark = new THREE.MeshStandardMaterial({ color: '#2b3b4a', roughness: .2 });
  const metalMat = new THREE.MeshStandardMaterial({ color: '#2a2a2a', metalness: .6, roughness: .4 });
  const leafMat = new THREE.MeshStandardMaterial({ color: '#3f7d3a', roughness: 1 });
  const bushMat = new THREE.MeshStandardMaterial({ color: '#356b31', roughness: 1, flatShading: true });
  const CURTAINS = ['#8e2b2b', '#2f4f7a', '#3f6b3a', '#7a4a8c', '#a0662a', '#5b5b5b'];
  // fenêtres de façade (x local) : [0] = à gauche vue de l'intérieur, [1] = à droite
  const WIN_X = [1.75, -1.75];
  // maisons : une par joueur, reconstruites quand leur nombre change
  let houses = [], houseList = [], houseKey = '';
  function setHouses(list) {
    const key = list.map(h => `${h.x},${h.y}`).join(';');
    if (key === houseKey) return;
    houseKey = key; houseList = list;
    for (const h of houses) { scene.remove(h.g); h.g.traverse(o => { if (o.geometry) o.geometry.dispose(); }); }
    for (let k = colliders.length - 1; k >= 0; k--) if (colliders[k].dyn) colliders.splice(k, 1);
    houses = list.map((h, i) => buildHouse(h, i));
    buildSeats(list);
    buildYards(list);
    buildPaths(list.length ? Math.hypot(list[0].x - cfg.center.x, list[0].y - cfg.center.y) * SC : VR);
  }
  function buildHouse(h, i) {
    const g = new THREE.Group();
    const p = toW(h.x, h.y); g.position.copy(p);
    g.rotation.y = Math.atan2(Math.cos(h.face), Math.sin(h.face)); // le +Z local regarde la place
    const w = 5.6, d = 4.6, wh = 3, t = .22;
    const wallMat = new THREE.MeshStandardMaterial({ map: T.plaster, color: WALLS[i % WALLS.length], roughness: .95 });
    const beamMat = new THREE.MeshStandardMaterial({ color: '#4a3220', roughness: .9 });
    const roofMat = roofMatBase.clone(); roofMat.color = new THREE.Color(ROOFS[i % ROOFS.length]).multiplyScalar(1.6);
    const body = new THREE.Group(); g.add(body);
    const add = (geo, mat, x, y, z, parent = body) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };
    // socle en pierre + plancher
    add(new THREE.BoxGeometry(w + .3, .4, d + .3), stoneMat, 0, .2, 0);
    add(new THREE.BoxGeometry(w - .2, .05, d - .2), woodMat, 0, .42, 0);
    // murs
    add(new THREE.BoxGeometry(w, wh, t), wallMat, 0, .4 + wh / 2, -d / 2 + t / 2);       // arrière
    add(new THREE.BoxGeometry(t, wh, d), wallMat, -w / 2 + t / 2, .4 + wh / 2, 0);       // gauche
    add(new THREE.BoxGeometry(t, wh, d), wallMat, w / 2 - t / 2, .4 + wh / 2, 0);        // droite
    // façade percée : porte au centre + deux vraies fenêtres
    const dw = 1.2, dh = 2.1, WW = .9, WY0 = 1.25, WY1 = 2.15; // fenêtre : largeur, bas, haut (au-dessus du plancher)
    const front = new THREE.Shape();
    front.moveTo(-w / 2, 0); front.lineTo(-dw / 2, 0); front.lineTo(-dw / 2, dh); front.lineTo(dw / 2, dh); front.lineTo(dw / 2, 0);
    front.lineTo(w / 2, 0); front.lineTo(w / 2, wh); front.lineTo(-w / 2, wh); front.closePath();
    for (const wx of WIN_X) {
      const hole = new THREE.Path(); hole.moveTo(wx - WW / 2, WY0); hole.lineTo(wx + WW / 2, WY0); hole.lineTo(wx + WW / 2, WY1); hole.lineTo(wx - WW / 2, WY1); hole.closePath();
      front.holes.push(hole);
    }
    const fm = add(new THREE.ExtrudeGeometry(front, { depth: t, bevelEnabled: false }), wallMat, 0, .4, d / 2 - t);
    fm.material = wallMat;
    // colombages
    for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) add(new THREE.BoxGeometry(.28, wh, .28), beamMat, x, .4 + wh / 2, z);
    for (const z of [-d / 2 - .01, d / 2 + .01]) add(new THREE.BoxGeometry(w + .1, .2, .1), beamMat, 0, .4 + wh - .1, z);
    // fenêtres : cadre, vitre, rideaux intérieurs (gauche/droite vus de l'intérieur)
    const glassMat = new THREE.MeshStandardMaterial({ color: '#9cc3dd', transparent: true, opacity: .22, roughness: .05, depthWrite: false });
    const curtainMat = new THREE.MeshStandardMaterial({ color: CURTAINS[i % CURTAINS.length], emissive: '#ffb347', emissiveIntensity: 0, roughness: 1, side: THREE.DoubleSide });
    const windows = WIN_X.map(wx => {
      const cy = .4 + (WY0 + WY1) / 2, zf = d / 2 + .04;
      add(new THREE.BoxGeometry(WW + .2, .12, .14), beamMat, wx, .4 + WY0 - .06, zf);      // appui
      add(new THREE.BoxGeometry(WW + .2, .12, .14), beamMat, wx, .4 + WY1 + .06, zf);      // linteau
      add(new THREE.BoxGeometry(.1, WY1 - WY0, .14), beamMat, wx - WW / 2 - .05, cy, zf);
      add(new THREE.BoxGeometry(.1, WY1 - WY0, .14), beamMat, wx + WW / 2 + .05, cy, zf);
      const gl = add(new THREE.PlaneGeometry(WW, WY1 - WY0), glassMat, wx, cy, d / 2 - t / 2 + .04); gl.castShadow = false;
      add(new THREE.CylinderGeometry(.03, .03, WW + .6, 6), beamMat, wx, .4 + WY1 + .12, d / 2 - t - .08).rotation.z = Math.PI / 2; // tringle
      const panels = [-1, 1].map(sd => {
        const pnl = add(new THREE.BoxGeometry(WW / 2 + .08, WY1 - WY0 + .2, .04), curtainMat, wx + sd * WW / 4, cy, d / 2 - t - .08);
        pnl.castShadow = false; pnl.userData.sd = sd; return pnl;
      });
      return { wx, panels, open: 0, target: 0 };
    });
    // pignons + toit
    const gable = new THREE.Shape(); gable.moveTo(-d / 2, 0); gable.lineTo(d / 2, 0); gable.lineTo(0, 2.1); gable.closePath();
    const gGeo = new THREE.ExtrudeGeometry(gable, { depth: w - .1, bevelEnabled: false });
    const gm = new THREE.Mesh(gGeo, wallMat); gm.rotation.y = Math.PI / 2; gm.position.set(-(w - .1) / 2, .4 + wh, 0); gm.castShadow = true;
    const roof = new THREE.Group(); g.add(roof); roof.add(gm);
    const slope = Math.atan2(2.1, d / 2), sl = Math.hypot(2.1, d / 2) + .55;
    for (const s of [-1, 1]) {
      const r = add(new THREE.BoxGeometry(w + .9, .2, sl), roofMat, 0, .4 + wh + 1.05 + .08, s * (d / 4 + .12), roof);
      r.rotation.x = s * slope;
    }
    add(new THREE.BoxGeometry(w + 1, .25, .3), roofMat, 0, .4 + wh + 2.15, 0, roof);
    add(new THREE.BoxGeometry(.6, 1.6, .6), stoneMat, w / 2 - 1.2, .4 + wh + 1.8, -d / 4, roof); // cheminée
    add(new THREE.BoxGeometry(.78, .14, .78), stoneMat, w / 2 - 1.2, .4 + wh + 2.65, -d / 4, roof);  // chapeau de cheminée
    // œils-de-bœuf sur les pignons
    for (const sd of [-1, 1]) {
      const ow = add(new THREE.CircleGeometry(.32, 16), glassDark, sd * ((w - .1) / 2 + .015), .4 + wh + .75, 0, roof); ow.rotation.y = sd * Math.PI / 2; ow.castShadow = false;
      const of = add(new THREE.TorusGeometry(.34, .06, 6, 16), beamMat, sd * ((w - .1) / 2 + .03), .4 + wh + .75, 0, roof); of.rotation.y = Math.PI / 2;
    }
    // ---- détails de façade
    const deco = (geo, mat, x, y, z, parent = body) => { const m = add(geo, mat, x, y, z, parent); m.castShadow = false; return m; };
    // encadrement de porte + auvent sur deux consoles
    for (const sd of [-1, 1]) deco(new THREE.BoxGeometry(.12, dh + .1, .14), beamMat, sd * (dw / 2 + .06), .4 + dh / 2, d / 2 + .05);
    deco(new THREE.BoxGeometry(dw + .34, .16, .16), beamMat, 0, .4 + dh + .08, d / 2 + .05);
    const awn = add(new THREE.BoxGeometry(dw + .9, .1, 1), roofMat, 0, .4 + dh + .52, d / 2 + .42); awn.rotation.x = .38;
    for (const sd of [-1, 1]) { const br = deco(new THREE.BoxGeometry(.08, .08, .7), beamMat, sd * (dw / 2 + .3), .4 + dh + .25, d / 2 + .3); br.rotation.x = -.6; }
    // marches en pierre
    deco(new THREE.BoxGeometry(dw + .7, .2, .45), stoneMat, 0, .1, d / 2 + .42);
    deco(new THREE.BoxGeometry(dw + .4, .2, .3), stoneMat, 0, .3, d / 2 + .25);
    // volets, jardinières fleuries
    const shutterMat = new THREE.MeshStandardMaterial({ color: SHUTTERS[i % SHUTTERS.length], roughness: .8 });
    const flowerCols = ['#e84a5f', '#ffd166', '#f4f1ea', '#c77dff', '#ff8c42'];
    for (const wx of WIN_X) {
      for (const sd of [-1, 1]) {
        const sh = deco(new THREE.BoxGeometry(.42, WY1 - WY0 + .1, .06), shutterMat, wx + sd * (WW / 2 + .32), .4 + (WY0 + WY1) / 2, d / 2 + .07);
        for (const yy of [-.25, .25]) deco(new THREE.BoxGeometry(.36, .05, .02), beamMat, 0, yy, .04, sh);
      }
      deco(new THREE.BoxGeometry(WW + .25, .2, .25), woodMat, wx, .4 + WY0 - .22, d / 2 + .17);
      for (let k = 0; k < 4; k++) {
        deco(new THREE.SphereGeometry(.1, 8, 6), new THREE.MeshStandardMaterial({ color: flowerCols[(i + k) % flowerCols.length] }), wx - .33 + k * .22, .4 + WY0 - .04, d / 2 + .17);
        deco(new THREE.SphereGeometry(.09, 6, 5), leafMat, wx - .22 + k * .22 - .11, .4 + WY0 - .08, d / 2 + .24);
      }
    }
    // lanterne murale (éteinte) et buissons
    deco(new THREE.BoxGeometry(.2, .3, .2), metalMat, dw / 2 + .5, .4 + 1.9, d / 2 + .14);
    deco(new THREE.BoxGeometry(.14, .2, .14), glassDark, dw / 2 + .5, .4 + 1.9, d / 2 + .2);
    for (const sd of [-1, 1]) { const b = add(new THREE.IcosahedronGeometry(.55, 0), bushMat, sd * (w / 2 - .25), .5, d / 2 + .7); b.scale.y = .8; }
    // porte (pivote sur ses gonds)
    const hinge = new THREE.Group(); hinge.position.set(-dw / 2, .4, d / 2 - t / 2); body.add(hinge);
    const doorMat = new THREE.MeshStandardMaterial({ map: T.wood, color: '#ffffff', roughness: .8 });
    const door = add(new THREE.BoxGeometry(dw, dh, .12), doorMat, dw / 2, dh / 2, 0, hinge);
    add(new THREE.SphereGeometry(.07, 8, 6), new THREE.MeshStandardMaterial({ color: '#c9a646', metalness: .8, roughness: .3 }), dw - .2, dh / 2, .1, hinge);
    // intérieur : lit, table, tapis
    add(new THREE.BoxGeometry(1.4, .45, 2.2), woodMat, -w / 2 + 1.05, .65, -d / 2 + 1.35);
    const sheet = add(new THREE.BoxGeometry(1.3, .12, 1.7), new THREE.MeshStandardMaterial({ color: '#c9d4e8' }), -w / 2 + 1.05, .93, -d / 2 + 1.6);
    add(new THREE.BoxGeometry(1, .18, .5), new THREE.MeshStandardMaterial({ color: '#f4f0e6' }), -w / 2 + 1.05, .98, -d / 2 + .55);
    add(new THREE.CylinderGeometry(.6, .6, .08, 16), woodMat, 1.3, 1.15, -.6);
    add(new THREE.CylinderGeometry(.08, .1, .7, 6), woodMat, 1.3, .77, -.6);
    const rug = new THREE.Mesh(new THREE.CircleGeometry(.9, 20), new THREE.MeshStandardMaterial({ color: '#8b2f2f' }));
    rug.rotation.x = -Math.PI / 2; rug.position.set(.3, .46, .5); body.add(rug);
    // flaque d'huile (Pyromane) et bouclier (Garde) devant la maison
    const oil = new THREE.Mesh(new THREE.CircleGeometry(1.1, 20), new THREE.MeshStandardMaterial({ color: '#1a1408', roughness: .1, metalness: .3, transparent: true, opacity: .85 }));
    oil.rotation.x = -Math.PI / 2; oil.position.set(-1.2, .43, d / 2 + .9); oil.visible = false; g.add(oil);
    const shield = textSprite(['🛡️'], { font: '64px system-ui', scale: .012, depthTest: false });
    shield.position.set(0, .4 + wh + 2.6, 0); shield.visible = false; g.add(shield);
    // griffures des loups sur la façade (visibles par la meute)
    const claws = new THREE.Group(); claws.visible = false; g.add(claws);
    const clawMat = new THREE.MeshBasicMaterial({ color: '#2a0505' });
    for (let k = 0; k < 3; k++) {
      const c = new THREE.Mesh(new THREE.PlaneGeometry(.09, 1.1), clawMat);
      c.position.set(-1.05 + k * .22, 1.5, d / 2 + .02); c.rotation.z = -.35; claws.add(c);
    }
    // boîte aux lettres devant la maison, avec le nom de l'habitant
    const MB = { x: 2.5, z: d / 2 + 1.3 };
    const mbMat = new THREE.MeshStandardMaterial({ color: '#6b7b8c', roughness: .6, metalness: .3 });
    add(new THREE.CylinderGeometry(.06, .07, 1.1, 8), woodMat, MB.x, .55, MB.z, g);
    add(new THREE.BoxGeometry(.5, .38, .7), mbMat, MB.x, 1.25, MB.z, g);
    add(new THREE.CylinderGeometry(.25, .25, .7, 12, 1, false, 0, Math.PI), mbMat, MB.x, 1.44, MB.z, g).rotation.set(Math.PI / 2, 0, Math.PI / 2);
    const flag = add(new THREE.BoxGeometry(.04, .35, .14), new THREE.MeshStandardMaterial({ color: '#c0392b' }), MB.x + .28, 1.45, MB.z - .1, g);
    const plateCv = document.createElement('canvas'); plateCv.width = 256; plateCv.height = 96;
    const plateTex = new THREE.CanvasTexture(plateCv); plateTex.colorSpace = THREE.SRGBColorSpace;
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(.48, .18), new THREE.MeshStandardMaterial({ map: plateTex, roughness: .7 }));
    plate.position.set(MB.x, 1.24, MB.z + .36); g.add(plate);
    const label = new THREE.Group(); label.position.set(MB.x, 1.85, MB.z); g.add(label);
    scene.add(g);
    colliders.push({ x: h.x, y: h.y, r: 62, house: i, dyn: true });
    const sf = Math.sin(h.face), cf = Math.cos(h.face);
    colliders.push({ x: h.x + (MB.x * sf + MB.z * cf) / SC, y: h.y + (-MB.x * cf + MB.z * sf) / SC, r: 12, dyn: true });
    return { g, claws, oil, shield, roof, hinge, windows, curtainMat, doorMat, sheet, label, labelKey: '', plateCv, plateTex, flag, owner: null, doorAngle: 0, doorTarget: 0, h, d, t };
  }


  // ------------------------------------------ arrière des maisons : potagers, bois, puits…
  // Chaque type d'objet est dessiné en une fois pour tout le village (InstancedMesh) : léger même sur un petit PC.
  // Repère local d'une maison : +Z regarde la place, donc l'arrière est vers -Z.
  const yardGroup = new THREE.Group(); scene.add(yardGroup);
  const YM = {
    fence: new THREE.MeshStandardMaterial({ map: T.wood, color: '#b08a5e', roughness: .95 }),
    soil: new THREE.MeshStandardMaterial({ color: '#4a3424', roughness: 1 }),
    cabbage: new THREE.MeshStandardMaterial({ color: '#5f9e3e', roughness: .9, flatShading: true }),
    leek: new THREE.MeshStandardMaterial({ color: '#86b84a', roughness: .9 }),
    pumpkin: new THREE.MeshStandardMaterial({ color: '#d9771f', roughness: .8, flatShading: true }),
    log: new THREE.MeshStandardMaterial({ map: T.wood, color: '#9a6b42', roughness: 1 }),
    logEnd: new THREE.MeshStandardMaterial({ color: '#d8b98a', roughness: 1 }),
    barrel: new THREE.MeshStandardMaterial({ map: T.wood, color: '#8a5a32', roughness: .85 }),
    hoop: new THREE.MeshStandardMaterial({ color: '#3a3a3a', metalness: .5, roughness: .5 }),
    hay: new THREE.MeshStandardMaterial({ color: '#d9b75a', roughness: 1, flatShading: true }),
    stone: stoneMat,
    water: new THREE.MeshStandardMaterial({ color: '#1f3a4d', roughness: .15, metalness: .2 }),
    roof: new THREE.MeshStandardMaterial({ map: T.roof, color: '#7a4a30', roughness: .85 }),
    rope: new THREE.MeshStandardMaterial({ color: '#cdbb94', roughness: 1 }),
    flower: [new THREE.MeshStandardMaterial({ color: '#e05a7a' }), new THREE.MeshStandardMaterial({ color: '#f2d04b' }), new THREE.MeshStandardMaterial({ color: '#8f7ae0' }), new THREE.MeshStandardMaterial({ color: '#f4f0e6' })],
    cloth: ['#c0392b', '#2e6da4', '#f4f0e6', '#e0b04b', '#6a9e5a'].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 1, side: THREE.DoubleSide })),
    bush: new THREE.MeshStandardMaterial({ color: '#3f7f3a', roughness: 1, flatShading: true }),
  };
  const YG = {
    post: new THREE.BoxGeometry(.12, .9, .12), rail: new THREE.BoxGeometry(1, .08, .06),
    row: new THREE.BoxGeometry(1, .14, .5), cabbage: new THREE.IcosahedronGeometry(.22, 0), leek: new THREE.ConeGeometry(.07, .5, 5),
    pumpkin: new THREE.SphereGeometry(.28, 8, 6),
    log: new THREE.CylinderGeometry(.16, .16, 1.4, 7), logEnd: new THREE.CircleGeometry(.15, 7),
    barrel: new THREE.CylinderGeometry(.38, .34, .95, 12), hoop: new THREE.TorusGeometry(.375, .03, 4, 16),
    hay: new THREE.CylinderGeometry(.9, 1.05, 1.1, 9), hayTop: new THREE.SphereGeometry(.9, 9, 5, 0, Math.PI * 2, 0, Math.PI / 2),
    well: new THREE.CylinderGeometry(.85, .9, .8, 14, 1, true), wellTop: new THREE.TorusGeometry(.86, .1, 6, 16), water: new THREE.CircleGeometry(.78, 14),
    wellPost: new THREE.BoxGeometry(.12, 1.9, .12), wellRoof: new THREE.ConeGeometry(1.2, .7, 4), crank: new THREE.CylinderGeometry(.06, .06, 1.9, 6),
    cartBed: new THREE.BoxGeometry(1.5, .25, 2.2), cartSide: new THREE.BoxGeometry(.08, .4, 2.2), wheel: new THREE.TorusGeometry(.5, .07, 5, 12), shaft: new THREE.BoxGeometry(.08, .08, 1.8),
    linePost: new THREE.BoxGeometry(.1, 2.1, .1), line: new THREE.CylinderGeometry(.015, .015, 1, 4), cloth: new THREE.PlaneGeometry(.55, .7),
    flower: new THREE.SphereGeometry(.09, 6, 4), bush: new THREE.IcosahedronGeometry(.7, 0),
    rock: new THREE.DodecahedronGeometry(.6, 0), stump: new THREE.CylinderGeometry(.35, .45, .5, 8),
  };
  function buildYards(list) {
    yardGroup.children.forEach(m => m.dispose && m.dispose()); yardGroup.clear();
    const items = new Map(); // "geo|mat" -> { geo, mat, shadow, list: [Matrix4] }
    const mH = new THREE.Matrix4(), mL = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
    const put = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, shadow = true) => {
      const k = geo.uuid + '|' + mat.uuid;
      if (!items.has(k)) items.set(k, { geo, mat, shadow, list: [] });
      mL.compose(v.set(x, y, z), q.setFromEuler(e.set(rx, ry, rz, 'YXZ')), sc.set(sx, sy, sz));
      items.get(k).list.push(mH.clone().multiply(mL));
    };
    // obstacle (rond) en coordonnées locales de la maison, converti en px du serveur
    let H = null;
    const block = (x, z, r) => {
      const wx = H.x + (x * H.sf + z * H.cf) / SC, wy = H.y + (-x * H.cf + z * H.sf) / SC; // même calcul que la boîte aux lettres
      colliders.push({ x: wx, y: wy, r, dyn: true });
    };
    list.forEach((h, i) => {
      const rot = Math.atan2(Math.cos(h.face), Math.sin(h.face));
      H = { x: h.x, y: h.y, sf: Math.sin(h.face), cf: Math.cos(h.face) };
      mH.compose(toW(h.x, h.y), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot), sc.set(1, 1, 1));
      const rnd = seeded(1000 + i * 7919);
      const side = i % 2 ? 1 : -1; // le tas de bois change de côté d'une maison à l'autre

      // --- potager clôturé derrière la maison (x : -2.6 → 2.6, z : -3.1 → -6.9)
      const X0 = -2.6, X1 = 2.6, Z0 = -3.1, Z1 = -6.9;
      const fenceSide = (ax, az, bx, bz) => {
        const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(len / 1.3)), ang = Math.atan2(bz - az, bx - ax);
        for (let k = 0; k <= n; k++) { const t = k / n; put(YG.post, YM.fence, ax + (bx - ax) * t, .45, az + (bz - az) * t); }
        for (const y of [.35, .7]) put(YG.rail, YM.fence, (ax + bx) / 2, y, (az + bz) / 2, 0, -ang, 0, len, 1, 1);
        for (let k = 0; k <= Math.round(len / .8); k++) { const t = k / Math.round(len / .8); block(ax + (bx - ax) * t, az + (bz - az) * t, 9); }
      };
      fenceSide(X0, Z0, X0, Z1); fenceSide(X0, Z1, X1, Z1); fenceSide(X1, Z1, X1, Z0);
      // le côté maison reste ouvert sur un petit portillon : deux bouts de clôture
      fenceSide(X0, Z0, -.7, Z0); fenceSide(.7, Z0, X1, Z0);
      // rangées de terre labourée et légumes
      for (let r = 0; r < 4; r++) {
        const z = -3.8 - r * .85;
        put(YG.row, YM.soil, 0, .07, z, 0, 0, 0, 4.4, 1, 1, false);
        const kind = (i + r) % 3;
        for (let c = 0; c < 6; c++) {
          const x = -1.9 + c * .76 + (rnd() - .5) * .12;
          if (kind === 0) put(YG.cabbage, YM.cabbage, x, .3, z, rnd() * 3, rnd() * 3, 0, 1, .8, 1, false);
          else if (kind === 1) { put(YG.leek, YM.leek, x - .12, .4, z); put(YG.leek, YM.leek, x + .12, .38, z + .05); }
          else if (c % 2 === 0) put(YG.pumpkin, YM.pumpkin, x, .3, z, 0, rnd() * 3, 0, 1, .75, 1);
        }
      }
      // fleurs le long de la clôture du fond
      for (let k = 0; k < 9; k++) put(YG.flower, YM.flower[(i + k) % YM.flower.length], -2.3 + k * .58, .22 + rnd() * .1, Z1 + .35, 0, 0, 0, 1, 1, 1, false);

      // --- tas de bûches contre le mur de côté
      const wx = side * 3.55;
      for (let lvl = 0; lvl < 3; lvl++) for (let k = 0; k < 4 - lvl; k++) {
        const z = -1.4 + (k + lvl * .5) * .34 - .5, y = .18 + lvl * .29;
        put(YG.log, YM.log, wx, y, z, Math.PI / 2, 0, Math.PI / 2);
        put(YG.logEnd, YM.logEnd, wx + side * .71, y, z, 0, side * Math.PI / 2, 0, 1, 1, 1, false);
      }
      block(wx, -1.3, 16);
      // --- tonneaux
      put(YG.barrel, YM.barrel, -side * 3.4, .48, -1.7); put(YG.hoop, YM.hoop, -side * 3.4, .25, -1.7, Math.PI / 2); put(YG.hoop, YM.hoop, -side * 3.4, .72, -1.7, Math.PI / 2);
      if (i % 3 !== 1) { put(YG.barrel, YM.barrel, -side * 3.45, .48, -2.55); put(YG.hoop, YM.hoop, -side * 3.45, .25, -2.55, Math.PI / 2); put(YG.hoop, YM.hoop, -side * 3.45, .72, -2.55, Math.PI / 2); }
      block(-side * 3.42, -2.1, 16);

      // --- un « plus » différent selon la maison, au fond du jardin
      const kind = i % 4, ex = side * -.2, ez = -8.6;
      if (kind === 0) { // meule de foin
        put(YG.hay, YM.hay, ex - 1.2, .55, ez); put(YG.hayTop, YM.hay, ex - 1.2, 1.1, ez, 0, 0, 0, 1, .7, 1);
        put(YG.hay, YM.hay, ex + .9, .45, ez - .3, 0, 0, 0, .8, .8, .8); put(YG.hayTop, YM.hay, ex + .9, .9, ez - .3, 0, 0, 0, .8, .55, .8);
        block(ex - 1.2, ez, 22); block(ex + .9, ez - .3, 18);
      } else if (kind === 1) { // puits couvert
        put(YG.well, YM.stone, ex, .4, ez); put(YG.wellTop, YM.stone, ex, .82, ez, Math.PI / 2); put(YG.water, YM.water, ex, .5, ez, -Math.PI / 2, 0, 0, 1, 1, 1, false);
        put(YG.wellPost, YM.fence, ex - .85, 1.3, ez); put(YG.wellPost, YM.fence, ex + .85, 1.3, ez);
        put(YG.crank, YM.fence, ex, 1.85, ez, 0, 0, Math.PI / 2);
        put(YG.wellRoof, YM.roof, ex, 2.55, ez, 0, Math.PI / 4, 0, 1.1, 1, .8);
        block(ex, ez, 22);
      } else if (kind === 2) { // charrette
        const cx = ex, cz = ez, ry = .4;
        put(YG.cartBed, YM.fence, cx, .75, cz, 0, ry); put(YG.cartSide, YM.fence, cx + Math.cos(ry) * .72, 1.05, cz - Math.sin(ry) * .72, 0, ry); put(YG.cartSide, YM.fence, cx - Math.cos(ry) * .72, 1.05, cz + Math.sin(ry) * .72, 0, ry);
        for (const sd of [-1, 1]) put(YG.wheel, YM.log, cx + Math.cos(ry) * .85 * sd, .5, cz - Math.sin(ry) * .85 * sd, 0, ry + Math.PI / 2);
        put(YG.shaft, YM.fence, cx + Math.sin(ry) * 1.6, .4, cz + Math.cos(ry) * 1.6, -.25, ry);
        put(YG.hayTop, YM.hay, cx, .9, cz, 0, 0, 0, .7, .45, 1);
        block(cx, cz, 26);
      } else { // corde à linge
        put(YG.linePost, YM.fence, ex - 2, 1.05, ez); put(YG.linePost, YM.fence, ex + 2, 1.05, ez);
        put(YG.line, YM.rope, ex, 1.98, ez, 0, 0, Math.PI / 2, 1, 4, 1, false);
        for (let k = 0; k < 4; k++) put(YG.cloth, YM.cloth[(i + k) % YM.cloth.length], ex - 1.4 + k * .95, 1.6, ez, 0, 0, (rnd() - .5) * .08);
        block(ex - 2, ez, 6); block(ex + 2, ez, 6);
      }
      // buissons de part et d'autre du jardin
      for (const sd of [-1, 1]) { put(YG.bush, YM.bush, sd * 3.6, .5, -5.2 + rnd(), 0, rnd() * 3, 0, 1, .8, 1); block(sd * 3.6, -5.2, 14); }
    });
    // entre les jardins et la forêt : rochers, buissons, fleurs et souches éparpillés
    {
      mH.identity();
      const rnd = seeded(4242 + list.length);
      const R = list.length ? Math.hypot(list[0].x - cfg.center.x, list[0].y - cfg.center.y) : cfg.ring.rx;
      const rMin = R + 250, rMax = cfg.ring.rx + 215; // en px : au-delà des jardins, avant les premiers arbres
      const da = Math.atan2(cfg.den.y - cfg.center.y, cfg.den.x - cfg.center.x);
      const yards = list.map(h => { const dx = h.x - cfg.center.x, dy = h.y - cfg.center.y, n = Math.hypot(dx, dy); return { x: h.x + dx / n * 120, y: h.y + dy / n * 120 }; });
      for (let k = 0; k < 160 && rMax > rMin; k++) {
        const ang = rnd() * Math.PI * 2, r = rMin + rnd() * (rMax - rMin), x = cfg.center.x + Math.cos(ang) * r, y = cfg.center.y + Math.sin(ang) * r;
        if (Math.abs(Math.atan2(Math.sin(ang - da), Math.cos(ang - da))) < .12) continue; // chemin de la tanière
        if (yards.some(g => Math.hypot(g.x - x, g.y - y) < 150)) continue;          // pas dans un jardin
        const wx = x * SC, wz = y * SC, kind = rnd();
        if (kind < .3) { const s = .5 + rnd() * .9; put(YG.rock, YM.stone, wx, s * .25, wz, rnd() * 3, rnd() * 3, 0, s, s * .7, s); if (s > .9) colliders.push({ x, y, r: 12 * s, dyn: true }); }
        else if (kind < .6) { const s = .6 + rnd() * .7; put(YG.bush, YM.bush, wx, s * .45, wz, 0, rnd() * 3, 0, s, s * .8, s); colliders.push({ x, y, r: 12 * s, dyn: true }); }
        else if (kind < .9) { const c = YM.flower[Math.floor(rnd() * YM.flower.length)]; for (let f = 0; f < 5; f++) put(YG.flower, c, wx + (rnd() - .5) * 1.2, .14, wz + (rnd() - .5) * 1.2, 0, 0, 0, 1, 1, 1, false); }
        else { put(YG.stump, YM.log, wx, .25, wz, 0, rnd() * 3); put(YG.logEnd, YM.logEnd, wx, .51, wz, -Math.PI / 2, 0, 0, 2.4, 2.4, 1, false); colliders.push({ x, y, r: 10, dyn: true }); }
      }
    }
    for (const it of items.values()) {
      const im = new THREE.InstancedMesh(it.geo, it.mat, it.list.length);
      it.list.forEach((m, k) => im.setMatrixAt(k, m));
      im.castShadow = it.shadow; im.receiveShadow = true; yardGroup.add(im);
    }
  }

  // --------------------------------------------------------- personnages
  const chars = new Map(); // id -> objet
  const charGeo = {
    body: new THREE.CapsuleGeometry(.42, .7, 4, 12), head: new THREE.SphereGeometry(.36, 16, 12),
    eye: new THREE.SphereGeometry(.055, 8, 6), ear: new THREE.ConeGeometry(.13, .32, 6),
    ring: new THREE.RingGeometry(.65, .8, 32), shadow: new THREE.CircleGeometry(.5, 16),
  };
  const skinMat = new THREE.MeshStandardMaterial({ color: '#f1c9a5', roughness: .8 });

  // ---------------------------------------------- mains volantes + emotes
  const HG = { palm: new THREE.BoxGeometry(.24, .22, .1), finger: new THREE.CapsuleGeometry(.036, .11, 3, 6), thumb: new THREE.CapsuleGeometry(.042, .09, 3, 6), cuff: new THREE.CylinderGeometry(.13, .11, .08, 10) };
  // doigts : [pouce, index, majeur, annulaire, auriculaire] — 1 = tendu, 0 = replié
  const POSES = {
    idle:   { f: [.7, .5, .5, .5, .5] },
    up:     { f: [1, 0, 0, 0, 0], pos: [.75, 1.7, .3], rot: [0, 0, -Math.PI / 2] },    // pouce vers le haut
    down:   { f: [1, 0, 0, 0, 0], pos: [.75, 1.35, .3], rot: [0, 0, Math.PI / 2] },    // pouce vers le bas
    point:  { f: [0, 1, 0, 0, 0], pos: [.7, 1.5, .5], rot: [0, -.7, -Math.PI / 2] },  // pointer du doigt (vers l'avant et le côté)
    middle: { f: [0, 0, 1, 0, 0], pos: [.7, 2.0, .25], rot: [0, Math.PI, 0] },         // doigt d'honneur
    maybe:  { f: [1, 1, 1, 1, 1], pos: [.72, 1.5, .4], rot: [Math.PI / 2, 0, 0] },     // « bof / peut-être »
  };
  const EMOTE_TIME = 2600;
  function makeHand(side, mat) {
    const wrist = new THREE.Group(), hand = new THREE.Group(); wrist.add(hand); wrist.scale.setScalar(1.45);
    const m = (geo, x, y, z, parent) => { const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o; };
    m(HG.palm, 0, 0, 0, hand);
    const cuff = m(HG.cuff, 0, -.14, 0, hand);
    const fingers = [];
    // vraie main gauche / droite : paume vers +Z local, doigts vers +Y, pouce côté -side
    const th = new THREE.Group(); th.position.set(-side * .12, -.03, .02); hand.add(th);
    const tm = m(HG.thumb, -side * .07, 0, 0, th); tm.rotation.z = side * Math.PI / 2;
    fingers.push(th);
    [-.085, -.028, .028, .085].forEach((x, k) => {
      const pv = new THREE.Group(); pv.position.set(side * x, .11, 0); hand.add(pv); // de l'index (côté pouce) à l'auriculaire
      m(HG.finger, 0, .085 + (k === 1 ? .015 : 0), 0, pv);
      fingers.push(pv);
    });
    return { wrist, hand, fingers, cuff };
  }
  function setFingers(H, f, dt) {
    const k = Math.min(1, dt * 14);
    H.fingers.forEach((pv, j) => {
      if (j === 0) { // pouce : se replie devant la paume
        pv.rotation.y += ((1 - f[0]) * 2.1 * H.side - pv.rotation.y) * k;
        pv.position.x += (-H.side * (.12 - (1 - f[0]) * .07) - pv.position.x) * k;
      }
      else pv.rotation.x += ((1 - f[j]) * 1.7 - pv.rotation.x) * k;
    });
  }
  const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3();
  function updateHands(c, dt, moving) {
    const t = performance.now();
    const em = c.emote && t - c.emote.start < EMOTE_TIME ? c.emote : null;
    if (c.emote && !em) c.emote = null;
    for (const H of c.hands) {
      const active = em && H.side === 1;
      const P = active ? POSES[em.type] : POSES.idle;
      // position cible
      const bob = Math.sin(t / 300 + H.side) * .05 + (moving ? Math.sin(c.walk * 1.0 + (H.side > 0 ? 0 : Math.PI)) * .12 : 0);
      if (active) _v.set(P.pos[0], P.pos[1], P.pos[2]);
      else _v.set(H.side * .78, .85 + bob, moving ? Math.sin(c.walk + (H.side > 0 ? 0 : Math.PI)) * .18 : .05);
      // petites animations
      if (active && em.type === 'point') _v.z += Math.sin(t / 120) * .05;
      if (active && em.type === 'middle') _v.y += Math.sin(t / 90) * .03;
      if (active && (em.type === 'up' || em.type === 'down')) _v.y += Math.sin(t / 150) * .04;
      H.wrist.position.lerp(_v, Math.min(1, dt * 12));
      // orientation cible
      if (active) _e.set(P.rot[0], P.rot[1], P.rot[2]); else _e.set(0, -H.side * Math.PI / 2, Math.PI);
      _q.setFromEuler(_e);
      H.hand.quaternion.slerp(_q, Math.min(1, dt * 12));
      H.wrist.rotation.z = active && em.type === 'maybe' ? Math.sin(t / 110) * .45 : H.wrist.rotation.z * .8;
      setFingers(H, P.f, dt);
    }
  }
  function makeChar(e) {
    const g = new THREE.Group();
    const col = new THREE.Color(e.anon ? '#202026' : e.color);
    const bodyMat = new THREE.MeshStandardMaterial({ color: col, roughness: .7, transparent: true });
    const headMat = (e.anon ? new THREE.MeshStandardMaterial({ color: '#2a2a30', transparent: true }) : skinMat.clone());
    headMat.transparent = true;
    const eyeMat = new THREE.MeshStandardMaterial({ color: '#111', emissive: '#ff2a1a', emissiveIntensity: 0 });
    const inner = new THREE.Group(); g.add(inner);
    const body = new THREE.Mesh(charGeo.body, bodyMat); body.position.y = .85; body.castShadow = true; inner.add(body);
    const head = new THREE.Mesh(charGeo.head, headMat); head.position.y = 1.75; head.castShadow = true; inner.add(head);
    for (const s of [-1, 1]) { const ey = new THREE.Mesh(charGeo.eye, eyeMat); ey.position.set(s * .13, 1.8, .31); inner.add(ey); }
    const handMat = new THREE.MeshStandardMaterial({ color: e.anon ? '#1b1b20' : '#f4f1ea', roughness: .6, transparent: true });
    const hands = [1, -1].map(side => { const H = makeHand(side, handMat); H.side = side; inner.add(H.wrist); H.wrist.position.set(side * .68, .82, .05); return H; });
    const ears = new THREE.Group(); inner.add(ears);
    for (const s of [-1, 1]) { const ea = new THREE.Mesh(charGeo.ear, new THREE.MeshStandardMaterial({ color: e.anon ? '#202026' : '#5a4a40' })); ea.position.set(s * .22, 2.1, 0); ea.rotation.z = -s * .3; ears.add(ea); }
    const ring = new THREE.Mesh(charGeo.ring, new THREE.MeshBasicMaterial({ color: '#6cff8a', transparent: true, opacity: 0, fog: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = .06; g.add(ring);
    const sh = new THREE.Mesh(charGeo.shadow, new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: .25 }));
    sh.rotation.x = -Math.PI / 2; sh.position.y = .03; g.add(sh);
    const c = { g, inner, body, head, bodyMat, headMat, eyeMat, handMat, hands, emote: null, ears, ring, sh, name: null, nameKey: '', bubble: null, bubbleKey: '',
      x: e.x, y: e.y, heading: 0, walk: 0 };
    scene.add(g);
    chars.set(e.id, c);
    return c;
  }
  // ------------------------------------------------ skins (accessoires)
  const SKM = c => new THREE.MeshStandardMaterial({ color: c, roughness: .7 });
  function buildSkin(id) {
    const g = new THREE.Group();
    const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = true; g.add(m); return m; };
    if (id === 'paille') { // chapeau de paille
      const m = SKM('#d9b45a');
      add(new THREE.CylinderGeometry(.62, .62, .04, 24), m, 0, 2.04, 0);
      add(new THREE.CylinderGeometry(.26, .32, .26, 20), m, 0, 2.18, 0);
      add(new THREE.CylinderGeometry(.325, .325, .06, 20), SKM('#8b2f2f'), 0, 2.09, 0);
    } else if (id === 'bucheron') { // bonnet + écharpe
      const red = SKM('#b8322e');
      add(new THREE.SphereGeometry(.37, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), red, 0, 1.86, 0);
      add(new THREE.CylinderGeometry(.38, .38, .1, 20), SKM('#e8e0cc'), 0, 1.88, 0);
      add(new THREE.SphereGeometry(.09, 10, 8), SKM('#f4f1ea'), 0, 2.25, 0);
      add(new THREE.TorusGeometry(.33, .08, 8, 20), red, 0, 1.42, 0, Math.PI / 2);
      add(new THREE.BoxGeometry(.14, .4, .05), red, .18, 1.2, .33, 0, 0, .15);
    } else if (id === 'capuche') { // cape à capuche
      const m = new THREE.MeshStandardMaterial({ color: '#2f4a2f', roughness: .9, side: THREE.DoubleSide });
      add(new THREE.CylinderGeometry(.47, .72, 1.25, 20, 1, true, Math.PI * .55, Math.PI * .9), m, 0, .95, 0);
      add(new THREE.SphereGeometry(.42, 18, 12, Math.PI * .8, Math.PI * 1.4, 0, Math.PI * .62), m, 0, 1.78, -.02); // ouverte devant (+Z)
    } else if (id === 'plume') { // chapeau à plume
      const brown = SKM('#6b4a2b');
      add(new THREE.CylinderGeometry(.5, .5, .04, 24), brown, 0, 2.03, 0);
      add(new THREE.CylinderGeometry(.27, .3, .3, 20), brown, 0, 2.2, 0);
      add(new THREE.ConeGeometry(.05, .6, 8), SKM('#c0392b'), .22, 2.4, -.12, -.5, 0, -.5);
    } else if (id === 'fleurs') { // couronne de fleurs
      add(new THREE.TorusGeometry(.3, .045, 8, 24), SKM('#3f7d3a'), 0, 2.02, 0, Math.PI / 2);
      const cols = ['#e84a5f', '#ffd166', '#f4f1ea', '#c77dff', '#ff8c42', '#4cc9f0'];
      for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; add(new THREE.SphereGeometry(.08, 10, 8), SKM(cols[k % cols.length]), Math.cos(a) * .3, 2.05, Math.sin(a) * .3); }
    } else if (id === 'noble') { // haut-de-forme + monocle
      const black = SKM('#151515');
      add(new THREE.CylinderGeometry(.46, .46, .03, 24), black, 0, 2.03, 0);
      add(new THREE.CylinderGeometry(.27, .27, .55, 20), black, 0, 2.31, 0);
      add(new THREE.CylinderGeometry(.275, .275, .08, 20), SKM('#8b1d14'), 0, 2.1, 0);
      add(new THREE.TorusGeometry(.085, .015, 8, 16), new THREE.MeshStandardMaterial({ color: '#d4af37', metalness: .8, roughness: .3 }), .13, 1.8, .33);
    } else if (id === 'roi') { // couronne royale
      const gold = new THREE.MeshStandardMaterial({ color: '#e1b73a', metalness: .85, roughness: .25 });
      add(new THREE.CylinderGeometry(.27, .29, .16, 20, 1, true), gold, 0, 2.08, 0);
      for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; add(new THREE.ConeGeometry(.06, .16, 6), gold, Math.cos(a) * .27, 2.23, Math.sin(a) * .27); }
      add(new THREE.SphereGeometry(.05, 10, 8), new THREE.MeshStandardMaterial({ color: '#c0392b', emissive: '#7a0000', emissiveIntensity: .6 }), 0, 2.08, .29);
    } else if (id === 'lune') { // lune de sang : auréole et cercle rougeoyants
      const glow = new THREE.MeshBasicMaterial({ color: '#ff3b2f', transparent: true, opacity: .85 });
      const halo = add(new THREE.TorusGeometry(.32, .035, 8, 28), glow, 0, 2.35, 0, Math.PI / 2); halo.castShadow = false;
      const ring = add(new THREE.RingGeometry(.7, .82, 32), new THREE.MeshBasicMaterial({ color: '#b3001b', transparent: true, opacity: .6, side: THREE.DoubleSide }), 0, .05, 0, -Math.PI / 2); ring.castShadow = false;
      g.userData.spin = halo;
    } else if (id === 'heros') { // super-héros : cape, masque, emblème
      const red = new THREE.MeshStandardMaterial({ color: '#c0262d', roughness: .6, side: THREE.DoubleSide });
      add(new THREE.CylinderGeometry(.44, .78, 1.35, 20, 1, true, Math.PI * .55, Math.PI * .9), red, 0, .9, -.02);
      add(new THREE.TorusGeometry(.4, .05, 8, 20, Math.PI * .9), red, 0, 1.55, 0, Math.PI / 2, 0, Math.PI * .55);
      add(new THREE.CylinderGeometry(.375, .375, .13, 24, 1, true, -Math.PI * .42, Math.PI * .84), new THREE.MeshStandardMaterial({ color: '#141418', side: THREE.DoubleSide }), 0, 1.8, 0);
      for (const sx of [-1, 1]) { const w = add(new THREE.SphereGeometry(.055, 10, 8), new THREE.MeshBasicMaterial({ color: '#ffffff' }), sx * .13, 1.8, .36); w.scale.set(1.2, .6, .5); }
      const em = add(new THREE.CylinderGeometry(.16, .16, .03, 5), new THREE.MeshStandardMaterial({ color: '#ffd23f', emissive: '#a87400', emissiveIntensity: .4 }), 0, 1.05, .42, Math.PI / 2);
      em.scale.z = .9;
    } else if (id === 'armure') { // armure high-tech : casque, visière lumineuse, épaulettes
      const met = new THREE.MeshStandardMaterial({ color: '#5d6b7a', metalness: .8, roughness: .3 });
      add(new THREE.SphereGeometry(.39, 20, 14), met, 0, 1.77, 0);
      const vis = add(new THREE.BoxGeometry(.46, .08, .1), new THREE.MeshBasicMaterial({ color: '#46e6ff' }), 0, 1.8, .34); vis.castShadow = false;
      for (const sx of [-1, 1]) add(new THREE.SphereGeometry(.2, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), met, sx * .42, 1.38, 0);
      const st = add(new THREE.BoxGeometry(.06, .45, .04), new THREE.MeshBasicMaterial({ color: '#46e6ff' }), 0, 1.0, .42); st.castShadow = false;
    } else if (id === 'toon') { // cartoon : gros yeux ronds et mèches en zigzag
      const white = SKM('#ffffff'), black = SKM('#111111');
      for (const sx of [-1, 1]) {
        add(new THREE.SphereGeometry(.14, 16, 12), white, sx * .13, 1.86, .27);
        add(new THREE.SphereGeometry(.05, 10, 8), black, sx * .12, 1.86, .41);
      }
      const hair = SKM('#3b2a1a');
      for (let k = 0; k < 5; k++) add(new THREE.ConeGeometry(.06, .3, 6), hair, (k - 2) * .1, 2.17, -.04, 0, 0, (k - 2) * -.25);
    } else if (id === 'aura') { // guerrier à aura : cheveux en pointes, bandeau, aura d'énergie
      const hair = SKM('#1a1a1f');
      const up = new THREE.Vector3(0, 1, 0);
      for (const [el, az] of [[1.5, 0], [.9, 0], [.9, 1.6], [.9, -1.6], [.9, 3.14], [.55, 2.4], [.55, -2.4], [.55, 3.14], [.35, 2.0], [.35, -2.0], [.6, .8], [.6, -.8]]) {
        const n = new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
        if (az === 0 && el < 1) n.z *= .3; // pas de mèche dans les yeux
        n.normalize();
        const m = add(new THREE.ConeGeometry(.11, .42, 6), hair, n.x * .38, 1.75 + n.y * .38, n.z * .38);
        m.quaternion.setFromUnitVectors(up, n);
      }
      add(new THREE.TorusGeometry(.37, .04, 8, 24), SKM('#d9481e'), 0, 1.92, 0, Math.PI / 2);
      const aura = add(new THREE.CylinderGeometry(.55, .9, 2.4, 20, 1, true), new THREE.MeshBasicMaterial({ color: '#7fd4ff', transparent: true, opacity: .22, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }), 0, 1.15, 0);
      aura.castShadow = false; g.userData.aura = aura;
    } else if (id === 'degarni') { // crâne dégarni, polo blanc, pantalon bleu
      const white = SKM('#f4f4f0'), blue = SKM('#2f5fb3');
      top(white, .72); bottom(blue, .72);
      add(new THREE.TorusGeometry(.437, .025, 8, 24), SKM('#3a2a1e'), 0, .72, 0, Math.PI / 2); // ceinture
      add(new THREE.BoxGeometry(.025, .4, .02), SKM('#24498c'), 0, .32, .43); // pli du pantalon
      add(new THREE.TorusGeometry(.29, .05, 8, 24), white, 0, 1.47, 0, Math.PI / 2); // col du polo
      for (const sx of [-1, 1]) add(new THREE.BoxGeometry(.13, .1, .02), white, sx * .07, 1.4, .37, -.35, 0, sx * .5); // pointes du col
      for (const y of [1.35, 1.27]) add(new THREE.SphereGeometry(.022, 8, 6), SKM('#cfcfc8'), 0, y, .415);
      // couronne de cheveux autour de la nuque, sommet chauve
      const hair = SKM('#3d2f24');
      add(new THREE.SphereGeometry(.375, 24, 8, Math.PI / 2 + 1.0, Math.PI * 2 - 2.0, 1.05, .45), hair, 0, 1.75, 0);
      for (const sx of [-1, 1]) add(new THREE.TorusGeometry(.07, .008, 6, 12, Math.PI), hair, sx * .05, 2.12, 0, 0, Math.PI / 2, 0); // deux poils rescapés
      add(new THREE.SphereGeometry(.07, 10, 8), new THREE.MeshBasicMaterial({ color: '#fff4e6', transparent: true, opacity: .35 }), .1, 2.07, .12); // reflet sur le crâne
    } else if (id === 'afro') { // robe verte, grande afro bleue toute droite, collier de perles rouges
      const green = SKM('#3fa34d');
      top(green, .6);
      add(new THREE.CylinderGeometry(.44, .64, .56, 24, 1, true), new THREE.MeshStandardMaterial({ color: '#3fa34d', roughness: .7, side: THREE.DoubleSide }), 0, .34, 0); // jupe longue
      necklace('#d8232a');
      const blue = SKM('#2b63d9'), rnd = seeded(11);
      add(new THREE.SphereGeometry(.4, 24, 14, 0, Math.PI * 2, 0, 1.2), blue, 0, 1.75, -.02); // cheveux sur le crâne
      add(new THREE.SphereGeometry(.4, 24, 14, Math.PI / 2 + 1.1, Math.PI * 2 - 2.2, 1.1, .8), blue, 0, 1.75, -.02); // nuque
      add(new THREE.CylinderGeometry(.3, .33, .75, 20), blue, 0, 2.38, -.04); // colonne bien droite
      add(new THREE.SphereGeometry(.3, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), blue, 0, 2.75, -.04);
      for (let k = 0; k < 34; k++) { // boucles de l'afro
        const a = rnd() * Math.PI * 2, y = 2.05 + rnd() * .8, r = y > 2.72 ? .3 * Math.cos(Math.asin(Math.min(1, (y - 2.75) / .3))) : .3;
        add(new THREE.SphereGeometry(.09 + rnd() * .04, 10, 8), blue, Math.sin(a) * r, y, Math.cos(a) * r - .04);
      }
      g.userData.lift = .75; // le pseudo passe au-dessus de la coiffure
    } else if (id === 'tetine') { // combinaison bleue, tétine rouge, nœud sur le crâne, cheveux en étoile
      const blue = SKM('#4a8fe0');
      add(new THREE.CapsuleGeometry(.437, .7, 4, 20), blue, 0, .85, 0);
      add(new THREE.TorusGeometry(.3, .04, 8, 24), blue, 0, 1.46, 0, Math.PI / 2);
      add(new THREE.BoxGeometry(.03, .6, .02), SKM('#d9dde3'), 0, 1.0, .44); // fermeture éclair
      starHair();
      const red = SKM('#e02a2a');
      add(new THREE.CylinderGeometry(.1, .1, .03, 20), red, 0, 1.63, .36, Math.PI / 2); // tétine : collerette
      add(new THREE.SphereGeometry(.035, 10, 8), red, 0, 1.63, .38);
      add(new THREE.TorusGeometry(.065, .016, 8, 16), red, 0, 1.6, .4); // anneau
      const bow = SKM('#2f6fd8');
      for (const sx of [-1, 1]) { const b = add(new THREE.ConeGeometry(.08, .17, 4), bow, sx * .09, 2.16, .02, 0, 0, sx * Math.PI / 2); b.scale.z = .45; }
      add(new THREE.SphereGeometry(.045, 10, 8), bow, 0, 2.16, .02);
    } else if (id === 'perles') { // mini-robe orange, collier de perles blanches, cheveux en étoile
      const orange = SKM('#f07c1e');
      top(orange, .55); bottom(SKM('#f1c9a5'), .55);
      add(new THREE.CylinderGeometry(.44, .56, .2, 24, 1, true), new THREE.MeshStandardMaterial({ color: '#f07c1e', roughness: .7, side: THREE.DoubleSide }), 0, .45, 0); // mini-jupe évasée
      for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2; add(new THREE.ConeGeometry(.04, .06, 4), orange, Math.sin(a) * .54, .34, Math.cos(a) * .54, Math.PI, 0, 0); } // bas en zigzag
      necklace('#fbfbf5');
      starHair();
    } else if (id === 'piques') { // t-shirt orange, short bleu, cheveux en piques droites
      const orange = SKM('#f07c1e');
      top(orange, .6); bottom(SKM('#f1c9a5'), .5);
      add(new THREE.CylinderGeometry(.445, .45, .26, 24), SKM('#2f5fb3'), 0, .49, 0); // short
      add(new THREE.TorusGeometry(.3, .04, 8, 24), orange, 0, 1.46, 0, Math.PI / 2);
      for (const sx of [-1, 1]) add(new THREE.SphereGeometry(.12, 12, 8), SKM('#e8e8e8'), sx * .17, .08, .1).scale.set(1, .55, 1.5); // baskets
      const hair = SKM('#f2c230');
      add(new THREE.SphereGeometry(.375, 20, 10, 0, Math.PI * 2, 0, 1.0), hair, 0, 1.75, 0);
      for (const [x, z] of [[0, 0], [-.13, 0], [.13, 0], [-.24, 0], [.24, 0], [-.07, -.13], [.07, -.13], [-.18, -.15], [.18, -.15], [0, .12], [-.12, .1], [.12, .1]]) {
        const y = 1.75 + Math.sqrt(.36 * .36 - x * x - z * z);
        add(new THREE.ConeGeometry(.075, .26, 6), hair, x, y + .08, z); // pointes bien droites
      }
    }
    return g;
    // --- aides pour les tenues (le corps : capsule de rayon .42, du sol à y = 1.62)
    function top(mat, y0) { // couvre le haut du corps à partir de y0 (y0 >= .5)
      add(new THREE.CylinderGeometry(.437, .437, 1.2 - y0, 24, 1, true), mat, 0, (1.2 + y0) / 2, 0);
      add(new THREE.SphereGeometry(.437, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), mat, 0, 1.2, 0);
    }
    function bottom(mat, y1) { // couvre le bas du corps jusqu'à y1
      if (y1 > .5) add(new THREE.CylinderGeometry(.436, .436, y1 - .5, 24, 1, true), mat, 0, (.5 + y1) / 2, 0);
      add(new THREE.SphereGeometry(.436, 24, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), mat, 0, .5, 0);
    }
    function necklace(col) { // perles posées sur les épaules, qui pendent un peu devant
      const m = new THREE.MeshStandardMaterial({ color: col, roughness: .25, metalness: .1 });
      for (let k = 0; k < 22; k++) {
        const a = k / 22 * Math.PI * 2, y = 1.45 - .1 * Math.max(0, Math.cos(a)), r = Math.sqrt(.42 * .42 - (y - 1.2) ** 2) + .045;
        add(new THREE.SphereGeometry(.042, 10, 8), m, Math.sin(a) * r, y, Math.cos(a) * r);
      }
    }
    function starHair() { // cheveux blonds en pointes d'étoile tout autour de la tête
      const hair = SKM('#f2c230'), up = new THREE.Vector3(0, 1, 0);
      add(new THREE.SphereGeometry(.375, 20, 10, 0, Math.PI * 2, 0, 1.05), hair, 0, 1.75, 0);
      for (let k = 0; k < 8; k++) {
        const az = (k + .5) / 8 * Math.PI * 2, el = .5;
        const n = new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).normalize();
        const m = add(new THREE.ConeGeometry(.1, .34, 6), hair, n.x * .42, 1.75 + n.y * .42, n.z * .42);
        m.quaternion.setFromUnitVectors(up, n);
      }
    }
  }
  function setSkin(c, id) {
    if (c.skinKey === id) return;
    if (c.skinG) { c.inner.remove(c.skinG); c.skinG.traverse(o => { if (o.geometry) o.geometry.dispose(); }); disposeObj(c.skinG); }
    c.skinKey = id; c.skinG = buildSkin(id); c.inner.add(c.skinG);
    // les accessoires deviennent translucides avec le fantôme, et un clic dessus désigne le joueur
    c.skinMats = []; c.skinMeshes = []; c.skinOp = 1;
    c.skinG.traverse(o => {
      if (!o.isMesh) return;
      if (o.castShadow) c.skinMeshes.push(o); // pas les effets lumineux (aura, halo…)
      if (!c.skinMats.includes(o.material)) { o.material.userData.baseOp = o.material.opacity; o.material.transparent = true; c.skinMats.push(o.material); }
    });
  }
  function setSkinOpacity(c, op) {
    if (c.skinOp === op) return;
    c.skinOp = op;
    for (const m of c.skinMats) m.opacity = m.userData.baseOp * op;
  }
  function setName(c, text, color, blur = 0) {
    const key = text + color + blur;
    if (c.nameKey === key) return;
    if (c.name) { c.g.remove(c.name); disposeObj(c.name); }
    c.name = textSprite([text], { color, stroke: '#000', scale: .009, blur }); c.name.position.y = 2.35;
    c.g.add(c.name); c.nameKey = key;
  }
  function setTag(c, text) {
    if (c.tagKey === (text || '')) return;
    if (c.tag) { c.g.remove(c.tag); disposeObj(c.tag); c.tag = null; }
    c.tagKey = text || '';
    if (text) { c.tag = textSprite([text], { bg: '#8b1d14e8', color: '#fff', font: '700 34px system-ui, sans-serif', scale: .009, renderOrder: 11 }); c.tag.position.y = 2.75; c.g.add(c.tag); }
  }
  function setBubble(c, text) {
    if (c.bubbleKey === (text || '')) return;
    if (c.bubble) { c.g.remove(c.bubble); disposeObj(c.bubble); c.bubble = null; }
    c.bubbleKey = text || '';
    if (text) { c.bubble = textSprite(wrap(text), { bg: '#fffffff2', color: '#111', font: '30px system-ui, sans-serif', lh: 36, tail: true, scale: .0085, renderOrder: 10 }); c.bubble.position.y = c.tag ? 3.3 : 2.75; c.g.add(c.bubble); }
  }

  // ring d'écoute
  const hearRing = new THREE.Mesh(new THREE.RingGeometry(cfg.hearRadius * SC - .12, cfg.hearRadius * SC, 96),
    new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: .25, fog: false, depthWrite: false }));
  hearRing.rotation.x = -Math.PI / 2; hearRing.position.y = .07; scene.add(hearRing);

  // ------------------------------------------------------------- caméra
  // caméra à la 3e personne : librement orientable, puis elle revient d'elle-même derrière le personnage
  const CAM_PITCH = 0.3, FOLLOW_DELAY = 700; // vue basse, presque à hauteur du personnage // hauteur par défaut, délai (ms) avant de se replacer
  let lastMe = null; // mon personnage
  const cam = { yaw: 0.6, pitch: CAM_PITCH, dist: 10, target: new THREE.Vector3(), curPitch: CAM_PITCH, curDist: 10, manualAt: 0, follow: camFollow };
  // un doigt / la souris : tourner la caméra (ou toucher un joueur) ; deux doigts : pincer pour zoomer
  let drag = null, pinch = null;
  const pointers = new Map();
  const pinchDist = () => { const [a, b] = [...pointers.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
  canvas.addEventListener('pointerdown', e => {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    canvas.setPointerCapture(e.pointerId);
    if (pointers.size === 2) { pinch = { d: pinchDist(), dist: cam.dist }; drag = null; }
    else if (pointers.size === 1) drag = { x: e.clientX, y: e.clientY, yaw: cam.yaw, pitch: cam.pitch };
  });
  canvas.addEventListener('pointermove', e => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pointers.size >= 2) { cam.dist = Math.max(6, Math.min(80, pinch.dist * pinch.d / pinchDist())); return; }
    if (!drag) return;
    const k = mobile ? 1.4 : 1;
    cam.yaw = drag.yaw - (e.clientX - drag.x) * 0.008 * k;
    cam.manualAt = performance.now();
    cam.pitch = Math.max(0.12, Math.min(1.35, drag.pitch + (e.clientY - drag.y) * 0.005 * k));
  });
  const pointerEnd = e => {
    pointers.delete(e.pointerId);
    if (drag && !pinch && e.type === 'pointerup' && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8 && onPick) {
      const id = pick(e.clientX, e.clientY);
      if (id) onPick(id);
    }
    if (pointers.size < 2) pinch = null;
    drag = null;
  };
  canvas.addEventListener('pointerup', pointerEnd);
  canvas.addEventListener('pointercancel', pointerEnd);
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('wheel', e => { cam.dist = Math.max(6, Math.min(80, cam.dist * (e.deltaY > 0 ? 1.1 : 0.9))); e.preventDefault(); }, { passive: false });

  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);

  // ------------------------------------------------- qualité graphique
  const Q = { level: 2, auto: quality === 'auto', frames: 0, time: 0, settle: 3, slow: 0 };
  function setQuality(level) {
    level = Math.max(0, Math.min(2, level | 0));
    const dpr = window.devicePixelRatio || 1;
    // netteté : la résolution baisse avec la qualité (c'est ce qui coûte le plus sur une petite carte graphique)
    renderer.setPixelRatio([Math.min(dpr, .75), Math.min(dpr, mobile ? 1 : 1.25), Math.min(dpr, mobile ? 1.5 : 2)][level]);
    const shadows = level > 0;
    if (renderer.shadowMap.enabled !== shadows || Q.level !== level) {
      renderer.shadowMap.enabled = shadows;
      renderer.shadowMap.type = level === 2 ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
      const size = level === 2 && !mobile ? 2048 : 1024;
      if (sun.shadow.mapSize.x !== size) { sun.shadow.mapSize.set(size, size); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
      scene.traverse(o => { const m = o.material; if (m) (Array.isArray(m) ? m : [m]).forEach(x => { x.needsUpdate = true; }); });
    }
    // en qualité basse, on ne dessine pas le lointain (caché dans le brouillard)
    camera.far = level === 0 ? 120 : 400; camera.updateProjectionMatrix();
    Q.level = level; Q.frames = 0; Q.time = 0; Q.slow = 0; Q.settle = 3;
    resize();
  }
  // point de départ : réglage choisi, sinon estimation de la machine
  setQuality(quality === 'auto' ? (hw.soft ? 0 : hw.weak || mobile ? 1 : 2) : quality);
  // en automatique : si le jeu rame plusieurs secondes de suite, on baisse d'un cran
  function watchFps(dt) {
    if (!Q.auto || Q.level === 0 || document.hidden) return;
    if (Q.settle > 0) { Q.settle -= dt; return; }
    Q.frames++; Q.time += dt;
    if (Q.time < 2) return;
    const fps = Q.frames / Q.time; Q.frames = 0; Q.time = 0;
    Q.slow = fps < 30 ? Q.slow + 1 : 0;
    if (Q.slow >= 2) { setQuality(Q.level - 1); if (onQuality) onQuality(Q.level, Math.round(fps)); }
  }

  // -------------------------------------------------- ambiance jour/nuit
  const AMB = {
    day:   { bg: '#87b6e0', fogN: 60, fogF: 170, hemi: .9, sun: 2.4, sunCol: '#fff3dd', lamps: 0, win: 0 },
    vote:  { bg: '#e39a64', fogN: 50, fogF: 150, hemi: .7, sun: 1.7, sunCol: '#ffb070', lamps: .6, win: .4 },
    wolf:  { bg: '#0b1426', fogN: 14, fogF: 55, hemi: .32, sun: .45, sunCol: '#8fa8ff', lamps: 1, win: 1 },
    sleep: { bg: '#020309', fogN: 2, fogF: 11, hemi: .05, sun: .0, sunCol: '#8fa8ff', lamps: 1, win: 1 },
    seer:  { bg: '#070c18', fogN: 8, fogF: 34, hemi: .16, sun: .2, sunCol: '#8fa8ff', lamps: 1, win: 1 },
    peek:  { bg: '#0b1426', fogN: 12, fogF: 48, hemi: .3, sun: .4, sunCol: '#8fa8ff', lamps: 1, win: 1 },
    ghost: { bg: '#141c33', fogN: 25, fogF: 90, hemi: .45, sun: .5, sunCol: '#9fb3ff', lamps: 1, win: 1 },
  };
  const amb = { ...AMB.day, bgC: new THREE.Color(AMB.day.bg), sunC: new THREE.Color(AMB.day.sunCol) };
  const tmpC = new THREE.Color();
  function blendAmbience(k, dt) {
    const t = AMB[k], f = Math.min(1, dt * 2.5);
    for (const key of ['fogN', 'fogF', 'hemi', 'sun', 'lamps', 'win']) amb[key] += (t[key] - amb[key]) * f;
    amb.bgC.lerp(tmpC.set(t.bg), f); amb.sunC.lerp(tmpC.set(t.sunCol), f);
    scene.background.copy(amb.bgC); scene.fog.color.copy(amb.bgC); scene.fog.near = amb.fogN; scene.fog.far = amb.fogF;
    hemi.intensity = amb.hemi; sun.intensity = amb.sun; sun.color.copy(amb.sunC);
    lampBulbs.forEach(b => { b.material.emissiveIntensity = amb.lamps * 2; });
    // une lumière éteinte coûte quand même sur chaque pixel : on la retire du rendu (gros gain sur petit ordinateur)
    lampLights.forEach(l => { l.intensity = amb.lamps * 25; l.visible = amb.lamps > .02 && Q.level > 0; });
  }

  // -------------------------------------------------------------- utilitaires
  const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3();
  function mouseGround(clientX, clientY) {
    const v = new THREE.Vector2(clientX / window.innerWidth * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
    ray.setFromCamera(v, camera);
    return ray.ray.intersectPlane(plane, hit) ? { x: hit.x / SC, y: hit.z / SC } : null;
  }
  // clic sur un personnage
  function pick(clientX, clientY) {
    const v = new THREE.Vector2(clientX / window.innerWidth * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
    ray.setFromCamera(v, camera);
    const objs = []; for (const c of chars.values()) objs.push(c.body, c.head, ...(c.skinMeshes || []));
    const hits = ray.intersectObjects(objs, false);
    return hits.length ? hits[0].object.userData.pickId : null;
  }
  // déplacement avec collisions (maisons, arbres, feu) en px
  function collide(from, to) {
    let { x, y } = to;
    for (const c of colliders) {
      const dx = x - c.x, dy = y - c.y, d = Math.hypot(dx, dy);
      if (d >= c.r) continue;
      const d0 = Math.hypot(from.x - c.x, from.y - c.y);
      if (d0 < c.r && d >= d0) continue; // on sort d'une maison : autorisé
      if (d0 < c.r) return from;          // on reste coincé à l'intérieur sinon
      const k = c.r / (d || 1); x = c.x + dx * k; y = c.y + dy * k;
    }
    return { x, y };
  }

  // ================================================================ image
  let lastFrameAt = 0;
  function frame(dt, V) {
    const now = performance.now(); if (lastFrameAt) watchFps(Math.min(1, (now - lastFrameAt) / 1000)); lastFrameAt = now;
    // --- ambiance
    const night = V.night;
    let mood = 'day';
    if (V.phase === 'vote' || V.phase === 'hunter') mood = 'vote';
    if (night) mood = !V.alive ? 'ghost' : V.wolf ? 'wolf' : V.peek ? 'peek' : V.seerRoam ? 'seer' : 'sleep';
    blendAmbience(mood, dt);

    const meW = toW(V.me.x, V.me.y);
    // maison où se trouve le joueur
    let inside = null;
    for (const h of houses) if (Math.hypot(V.me.x - h.h.x, V.me.y - h.h.y) < 52) inside = h; // (contre le mur = dehors)

    // --- maisons : nom, fenêtres, portes
    for (const h of houses) {
      const o = V.owners[h.h.i];
      const key = o ? `${o.name}|${o.alive}|${o.roleText || ''}` : '';
      if (key !== h.labelKey) {
        h.labelKey = key;
        h.label.children.forEach(c => disposeObj(c)); h.label.clear();
        if (o) h.label.add(textSprite(o.roleText ? [(o.alive ? '' : '💀 ') + o.name, o.roleText] : [(o.alive ? '' : '💀 ') + o.name], { bg: '#000000a8', color: o.alive ? '#fff' : '#aaa', scale: .006 }));
        h.doorMat.color.set(o ? o.color : '#ffffff').lerp(tmpC.set('#ffffff'), .45);
        // plaque gravée sur la boîte aux lettres
        const g2 = h.plateCv.getContext('2d');
        g2.fillStyle = '#d8c48a'; g2.fillRect(0, 0, 256, 96); g2.strokeStyle = '#7a5a20'; g2.lineWidth = 8; g2.strokeRect(4, 4, 248, 88);
        g2.fillStyle = '#2b1d08'; g2.textAlign = 'center'; g2.textBaseline = 'middle';
        const nm = o ? o.name : '—'; g2.font = `700 ${nm.length > 10 ? 30 : 42}px Georgia, serif`; g2.fillText(nm, 128, 50);
        h.plateTex.needsUpdate = true;
        h.flag.rotation.z = o ? 0 : Math.PI / 2;
      }
      h.curtainMat.emissiveIntensity = 0; // aucune lumière derrière les rideaux la nuit
      h.claws.visible = !!(V.night && V.scratched && V.scratched.includes(h.h.i));
      h.oil.visible = !!(V.oil && V.oil.includes(h.h.i));
      h.shield.visible = !!(V.night && V.shield === h.h.i);
      h.roof.visible = h !== inside || !!V.peek;
      h.hinge.rotation.y = 0;
      // rideaux : ma fenêtre quand j'espionne, ou celle qu'un loup voit s'entrouvrir
      h.windows.forEach((wn, k) => {
        wn.target = (V.peek && h === inside && V.peek.win === k) ? 1 : (V.ajar && V.ajar.i === h.h.i && V.ajar.win === k) ? .5 : 0;
        wn.open += (wn.target - wn.open) * Math.min(1, dt * 3);
        for (const pnl of wn.panels) { pnl.scale.x = 1 - .6 * wn.open; pnl.position.x = wn.wx + pnl.userData.sd * (.225 + .2 * wn.open); }
      });
    }

    // --- personnages
    const seen = new Set();
    let meChar = null;
    for (const e of V.entities) {
      seen.add(e.id);
      const c = chars.get(e.id) || makeChar(e);
      const dx = e.x - c.x, dy = e.y - c.y, moved = Math.hypot(dx, dy);
      c.x = e.x; c.y = e.y;
      if (moved > 0.5 && moved < 60) { c.heading = Math.atan2(dx, dy); c.walk += moved * 0.06; } // (un grand saut = téléportation, pas une marche)
      if (e.isMe) { meChar = c; lastMe = c; }
      setSkin(c, e.anon ? 'classique' : (e.skin || 'classique')); // les silhouettes anonymes n'ont pas de skin
      if (c.skinG && c.skinG.userData.spin) c.skinG.userData.spin.rotation.z += dt * 1.5;
      if (c.skinG && c.skinG.userData.aura) { const au = c.skinG.userData.aura, t = performance.now() / 1000; au.rotation.y += dt * 2; au.scale.set(1 + Math.sin(t * 9) * .05, 1 + Math.sin(t * 6) * .04, 1 + Math.sin(t * 9) * .05); au.material.opacity = (.18 + Math.sin(t * 11) * .06) * c.skinOp; }
      if (V.phase === 'vote' && e.alive && Math.hypot(e.x - cfg.center.x, e.y - cfg.center.y) < cfg.councilRadius + 30)
        c.heading = Math.atan2(cfg.center.x - e.x, cfg.center.y - e.y); // au conseil, tout le monde regarde le feu
      const cur = c.inner.rotation.y; let dh = c.heading - cur; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      c.inner.rotation.y = cur + dh * Math.min(1, dt * 10);
      const bob = moved > 0.5 ? Math.abs(Math.sin(c.walk)) * .12 : 0;
      const ghost = !e.alive;
      c.g.position.set(e.x * SC, (ghost ? .35 + Math.sin(performance.now() / 400) * .12 : 0) + bob, e.y * SC);
      const op = ghost ? .45 : 1;
      c.bodyMat.opacity = op; c.headMat.opacity = op; c.handMat.opacity = op;
      setSkinOpacity(c, op);
      updateHands(c, dt, moved > 0.5);
      c.ring.material.opacity += ((e.speaking && !e.anon ? .9 : 0) - c.ring.material.opacity) * Math.min(1, dt * 12); // anneau vert : il parle
      c.bodyMat.color.set(e.anon ? '#202026' : e.color);
      const wolfish = e.anon || e.role === 'loup';
      c.ears.visible = wolfish;
      c.eyeMat.emissiveIntensity = (e.anon || (e.role === 'loup' && night)) ? 3 : 0;
      c.sh.visible = !ghost;
      if (e.anon) setName(c, e.name, '#ffffff', 6); // la Petite Fille : pseudo flou
      else setName(c, (ghost ? '👻 ' : '') + e.name, e.isMe ? '#ffe680' : '#ffffff');
      setTag(c, e.votes ? `🗳️ ${e.votes}` : '');
      setBubble(c, e.bubble);
      const lift = (c.skinG && c.skinG.userData.lift) || 0; // coiffures hautes : étiquettes au-dessus
      if (c.name) c.name.position.y = 2.35 + lift;
      if (c.tag) c.tag.position.y = 2.75 + lift;
      if (c.bubble) c.bubble.position.y = (c.tag ? 3.3 : 2.75) + lift;
      c.body.userData.pickId = c.head.userData.pickId = e.id;
      for (const m of c.skinMeshes) m.userData.pickId = e.id;
    }
    // vote : marqueur sous ma cible, barrière du cercle
    const tgtC = V.myVote && chars.get(V.myVote);
    voteMark.visible = !!tgtC;
    if (tgtC) voteMark.position.set(tgtC.g.position.x, .09, tgtC.g.position.z);
    const voting = V.phase === 'vote';
    barrier.material.opacity += ((voting ? .18 + Math.sin(performance.now() / 300) * .05 : 0) - barrier.material.opacity) * Math.min(1, dt * 3);
    barrier.visible = barrier.material.opacity > .01;
    // feu : vif pendant le vote et la nuit, braises le jour
    const fireOn = voting || night || V.phase === 'hunter' ? 1 : .25, tt = performance.now() / 1000;
    flames.forEach((f, i) => { const k = fireOn * (1 + Math.sin(tt * (7 + i * 3) + i) * .12); f.scale.set(k, k * (1 + Math.sin(tt * 11 + i) * .1), k); });
    fireLight.intensity = fireOn * 60 * (1 + Math.sin(tt * 13) * .1);
    fireLight.visible = fireOn === 1 || Q.level > 0;
    for (const [id, c] of chars) if (!seen.has(id)) { scene.remove(c.g); disposeObj(c.g); chars.delete(id); }

    // --- anneau d'écoute
    hearRing.visible = V.showRing;
    hearRing.position.set(meW.x, .07, meW.z);

    // --- lumières locales
    lantern.position.set(meW.x, 2.4, meW.z);
    lantern.intensity = night ? (V.wolf ? 6 : 14) : 0;
    lantern.visible = night;
    spot.intensity = 0; spot.visible = false; ajarLight.visible = false; // inutilisées pour l'instant
    if (V.ajar && houses[V.ajar.i]) { // lueur derrière le rideau entrouvert
      const hh = houses[V.ajar.i];
      ajarLight.intensity = 0; // aucune lumière dehors : seul le rideau bouge
    } else ajarLight.intensity = 0;

    // --- caméra
    // 3e personne : une fois la souris / le doigt / le stick relâché, la caméra revient derrière le personnage
    const topDown = inside && night && V.alive && !V.wolf && !V.seerRoam;
    if (cam.follow && meChar && !drag && !pinch && !V.peek && !topDown && V.phase !== 'vote' && performance.now() - cam.manualAt > FOLLOW_DELAY) {
      const behind = meChar.heading + Math.PI;
      const dyaw = Math.atan2(Math.sin(behind - cam.yaw), Math.cos(behind - cam.yaw));
      cam.yaw += dyaw * Math.min(1, dt * 2.5);
      cam.pitch += (CAM_PITCH - cam.pitch) * Math.min(1, dt * 2);
    }
    let wantPitch = cam.pitch, wantDist = cam.dist;
    const tgt = meW.clone();
    if (V.phase === 'vote' && V.alive) { // au conseil : vue d'ensemble du cercle
      wantPitch = Math.max(cam.pitch, .85); wantDist = Math.max(cam.dist, 17);
      tgt.lerp(C, .45);
    }
    if (inside && night && V.alive && !V.wolf && !V.seerRoam) { // dans sa maison la nuit : vue plongeante
      wantPitch = 1.25; wantDist = 12;
    }
    if (V.peek && inside) {
      // Petite Fille : vue à la première personne, l'œil collé au rideau
      const eye = inside.g.localToWorld(new THREE.Vector3(WIN_X[V.peek.win] || 0, 2.05, inside.d / 2 - inside.t - .45));
      camera.position.copy(eye);
      camera.fov = 52; camera.updateProjectionMatrix();
      camera.lookAt(eye.x + Math.cos(V.peek.angle) * 10, eye.y + Math.tan(V.peek.pitch || 0) * 10, eye.z + Math.sin(V.peek.angle) * 10);
      sun.position.set(meW.x + 25, 45, meW.z + 15); sun.target.position.copy(meW);
      renderer.render(scene, camera);
      return;
    }
    if (camera.fov !== 50) { camera.fov = 50; camera.updateProjectionMatrix(); }
    cam.curPitch += (wantPitch - cam.curPitch) * Math.min(1, dt * 4);
    cam.curDist += (wantDist - cam.curDist) * Math.min(1, dt * 4);
    cam.target.lerp(tgt, Math.min(1, dt * 8));
    const cp = Math.cos(cam.curPitch);
    camera.position.set(cam.target.x + Math.sin(cam.yaw) * cam.curDist * cp, 1.2 + Math.sin(cam.curPitch) * cam.curDist, cam.target.z + Math.cos(cam.yaw) * cam.curDist * cp);
    camera.lookAt(cam.target.x, 1.2, cam.target.z);

    // ombre du soleil autour du joueur
    sun.position.set(meW.x + 25, 45, meW.z + 15); sun.target.position.copy(meW);

    // --- niveau de parole
    renderer.render(scene, camera);
  }

  // place la caméra côté place du village, face à la maison la plus proche
  function faceHouseFrom(x, y) {
    let best = null, bd = 1e9;
    for (const h of houseList) { const d = Math.hypot(x - h.x, y - h.y); if (d < bd) { bd = d; best = h; } }
    if (best && bd < 160) { cam.yaw = Math.atan2(Math.cos(best.face), Math.sin(best.face)); turnMeWithCamera(); }
  }
  // après une téléportation : le personnage tourne le dos à la caméra (elle est donc déjà derrière lui)
  function turnMeWithCamera() { if (lastMe) { lastMe.heading = cam.yaw + Math.PI; lastMe.inner.rotation.y = lastMe.heading; } }
  function playEmote(id, type) { const c = chars.get(id); if (c && POSES[type]) c.emote = { type, start: performance.now() }; }
  // au conseil : caméra derrière le joueur, tournée vers le feu
  // la Voyante ouvre une boîte aux lettres : le drapeau se lève et le rôle apparaît
  function openMailbox(i, text) {
    const h = houses[i]; if (!h) return;
    const card = textSprite(['📬 ' + text], { bg: '#f3e6c4', color: '#2b1d08', font: '700 36px Georgia, serif', scale: .008, depthTest: false, renderOrder: 20 });
    card.position.set(2.5, 3.6, h.d / 2 + 1.3); h.g.add(card);
    h.flag.rotation.z = -Math.PI / 2;
    setTimeout(() => { h.g.remove(card); disposeObj(card); h.flag.rotation.z = 0; }, 5000);
  }
  function faceCenterFrom(x, y) { cam.yaw = Math.atan2(x - cfg.center.x, y - cfg.center.y); turnMeWithCamera(); }
  // demi-angle horizontal du champ de la caméra (pour l'ouverture du rideau à l'écran)
  function hHalfFov() { return Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * camera.aspect); }
  setHouses(cfg.houses || []);
  return { frame, setQuality, get quality() { return Q.level; }, set autoQuality(v) { Q.auto = !!v; }, set camFollow(v) { cam.follow = !!v; }, mouseGround, collide, faceHouseFrom, faceCenterFrom, hHalfFov, openMailbox, playEmote, get yaw() { return cam.yaw; }, set yaw(v) { cam.yaw = v; }, setHouses, get myHeading() { return lastMe ? lastMe.heading : 0; },
    // manette : stick droit (caméra) et gâchettes (zoom)
    rotate(dyaw, dpitch) { cam.yaw += dyaw; cam.pitch = Math.max(0.12, Math.min(1.35, cam.pitch + dpitch)); cam.manualAt = performance.now(); },
    zoomBy(f) { cam.dist = Math.max(6, Math.min(80, cam.dist * f)); } };
}
