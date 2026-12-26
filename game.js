import * as THREE from 'three';

/* =====================================================================
   KICK KAMPUNG — sepak bola jalanan 3v3
   Semua angka gerak diambil dari tabel tuning Tarkam, termasuk
   animasi prosedural (lebar langkah cycle=0.95+0.29*speed, bob, lean)
   dan kamera play (fov ~36, posisi 18.5 di belakang, look 20 ke depan).
   ===================================================================== */

/* ---------------- tuning ---------------- */
const T = { halfLen: 15, roadHalf: 4, wall: 6, goalHalf: 1.7, goalHeight: 1.9, ballR: 0.2, backWall: 19 };
const CFG = {
  match: { seconds: 120, firstTo: 5 },
  player: { speed: 5.6, sprint: 7.3, aiSpeed: 5.3, accel: 42, dribbleSlow: 0.88, slideSpeed: 9.5, slideTime: 0.4, slideRecover: 0.35 },
  ball: { gravity: 18, bounce: 0.6, friction: 3.2, catchSpeed: 16 },
  kick: {
    passBase: 7.5, passPerMetre: 1.3, shotMin: 13, shotMax: 23, liftMin: 1.2, liftMax: 5.6,
    chargeTime: 0.7, aimAssist: 0.85, superShot: 1.18, buffer: 0.5, bicycle: 25, volley: 20.5, header: 15.5,
    air: { near: 9, far: 15, tame: 15 },
  },
  gaya: { beat: 0.24, air: 0.2, trick: 0.08 },
  keeper: { catchSpeed: 15.5, hold: 0.9, reach: 0.5 },
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const dirOf = (team) => (team === 0 ? 1 : -1);

/* ---------------- DOM ---------------- */
const $ = (id) => document.getElementById(id);
const UI = {
  canvas: $('scene'), hud: $('hud'), menu: $('menu'), pause: $('pause'), over: $('over'), touch: $('touch'),
  s0: $('s0'), s1: $('s1'), clock: $('clock'), clockText: $('clockText'),
  gaya: $('gaya'), gayaNote: $('gayaNote'), power: $('power'), powerFill: $('powerFill'),
  banner: $('banner'), bannerText: $('banner').firstElementChild, fx: $('fx'),
  overTitle: $('overTitle'), overScore: $('overScore'), overLine: $('overLine'), overKicker: $('overKicker'),
  hint: $('hint'),
};

/* ---------------- renderer ---------------- */
const QS = new URLSearchParams(location.search);
const LOWFX = QS.has('lowfx');
const renderer = new THREE.WebGLRenderer({ canvas: UI.canvas, antialias: !LOWFX, powerPreference: 'high-performance' });
renderer.setPixelRatio(LOWFX ? 1 : Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = !LOWFX;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.02;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xf0a273, 40, 120);

const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 300);
camera.position.set(24, 9.7, 0);

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

/* ---------------- sky ---------------- */
function buildSky() {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      top: { value: new THREE.Color(0x1c3468) },
      mid: { value: new THREE.Color(0xd8582b) },
      bot: { value: new THREE.Color(0xffd6a0) },
    },
    vertexShader: 'varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `varying vec3 vP; uniform vec3 top,mid,bot;
      void main(){ float h=normalize(vP).y;
        vec3 c=mix(bot,mid,smoothstep(-0.03,0.20,h));
        c=mix(c,top,smoothstep(0.12,0.60,h));
        gl_FragColor=vec4(c,1.0); }`,
  });
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(180, 32, 20), mat));
  const sun = new THREE.Mesh(new THREE.SphereGeometry(7.5, 24, 16),
    new THREE.MeshBasicMaterial({ color: 0xffd9a0, fog: false }));
  sun.position.set(-110, 22, -120);
  scene.add(sun);
}
buildSky();

scene.add(new THREE.HemisphereLight(0xffd6ae, 0x35283a, 1.25));
const sunLight = new THREE.DirectionalLight(0xffbd85, 2.4);
sunLight.position.set(-20, 17, 14);
if (!LOWFX) {
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(1024, 1024);
  const c = sunLight.shadow.camera;
  c.left = -26; c.right = 26; c.top = 22; c.bottom = -22; c.near = 1; c.far = 90;
  sunLight.shadow.bias = -0.0008;
}
scene.add(sunLight);
sunLight.target.position.set(0, 0, 0);
scene.add(sunLight.target);

/* ---------------- textures ---------------- */
function noiseTex(base, rgb, size = 256, count = 1200, alpha = 0.08) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const g = cv.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, size, size);
  for (let i = 0; i < count; i++) {
    g.fillStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha * (0.4 + Math.random())})`;
    g.beginPath(); g.arc(Math.random() * size, Math.random() * size, 1 + Math.random() * 3.2, 0, 7); g.fill();
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function ballTexture() {
  const cv = document.createElement('canvas');
  cv.width = 128; cv.height = 64;
  const g = cv.getContext('2d');
  g.fillStyle = '#f4efe3'; g.fillRect(0, 0, 128, 64);
  g.fillStyle = '#25202a';
  for (let i = 0; i < 8; i++) {
    const x = 8 + i * 16, y = i % 2 ? 20 : 44;
    g.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2, px = x + Math.cos(a) * 6.5, py = y + Math.sin(a) * 6.5;
      k ? g.lineTo(px, py) : g.moveTo(px, py);
    }
    g.closePath(); g.fill();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function netTexture() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d');
  g.strokeStyle = 'rgba(255,246,226,.9)'; g.lineWidth = 1.4;
  for (let i = 0; i <= 64; i += 8) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 64); g.stroke();
    g.beginPath(); g.moveTo(0, i); g.lineTo(64, i); g.stroke();
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

const asphaltTex = noiseTex('#45434c', [255, 240, 220], 256, 1800, 0.075);
asphaltTex.repeat.set(10, 3);
const dirtTex = noiseTex('#8d6b46', [58, 38, 18], 256, 1800, 0.13);
dirtTex.repeat.set(12, 2);

/* ---------------- world ---------------- */
const world = new THREE.Group();
scene.add(world);

function M(geo, mat, x, y, z, o = {}) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  if (o.rx) m.rotation.x = o.rx;
  if (o.ry) m.rotation.y = o.ry;
  if (o.rz) m.rotation.z = o.rz;
  m.castShadow = o.cast !== false;
  m.receiveShadow = o.receive !== false;
  (o.parent || world).add(m);
  return m;
}

function buildGoal(side) {
  const g = new THREE.Group();
  g.position.set(side * (T.halfLen + 0.05), 0, 0);
  world.add(g);
  const postMat = new THREE.MeshStandardMaterial({ color: 0xf2e6ca, roughness: 0.9 });
  const stripeMat = new THREE.MeshStandardMaterial({ color: 0xd8372b, roughness: 0.9 });
  const H = T.goalHeight, gh = T.goalHalf;

  for (const z of [-gh, gh]) {
    for (let i = 0; i < 6; i++) {
      M(new THREE.CylinderGeometry(0.055, 0.06, H / 6, 8), i % 2 ? stripeMat : postMat,
        0, (H / 6) * (i + 0.5), z, { parent: g });
    }
    const sandal = M(new THREE.BoxGeometry(0.5, 0.06, 0.26),
      new THREE.MeshStandardMaterial({ color: side > 0 ? 0x2f8f5b : 0x2b74bd, roughness: 0.85 }),
      0, 0.05, z, { parent: g });
    sandal.rotation.y = 0.5;
  }
  for (let i = 0; i < 6; i++) {
    M(new THREE.CylinderGeometry(0.05, 0.055, (gh * 2) / 6, 8), i % 2 ? stripeMat : postMat,
      0, H, -gh + (gh * 2) / 6 * (i + 0.5), { parent: g, rx: Math.PI / 2 });
  }
  const netMat = new THREE.MeshBasicMaterial({ map: netTexture(), transparent: true, side: THREE.DoubleSide, opacity: 0.6, depthWrite: false });
  const back = M(new THREE.PlaneGeometry(gh * 2, H), netMat, -side * 0.78, H / 2, 0, { parent: g, cast: false });
  back.rotation.y = Math.PI / 2;
  for (const z of [-gh, gh]) M(new THREE.PlaneGeometry(0.78, H), netMat, -side * 0.39, H / 2, z, { parent: g, cast: false });
  const roof = M(new THREE.PlaneGeometry(0.78, gh * 2), netMat, -side * 0.39, H, 0, { parent: g, cast: false });
  roof.rotation.x = Math.PI / 2;
}

function buildPitch() {
  M(new THREE.PlaneGeometry(34, 8.2), new THREE.MeshStandardMaterial({ map: asphaltTex, roughness: 0.96, color: 0xbebdc6 }),
    -1, 0, 0, { rx: -Math.PI / 2, cast: false });
  for (const s of [-1, 1]) {
    M(new THREE.PlaneGeometry(34, 2.6), new THREE.MeshStandardMaterial({ map: dirtTex, roughness: 1, color: 0xcdb695 }),
      -1, -0.008, s * 5.3, { rx: -Math.PI / 2, cast: false });
    M(new THREE.BoxGeometry(34, 0.06, 0.16), new THREE.MeshStandardMaterial({ color: 0xcdc6b4, roughness: 0.9 }),
      -1, 0.03, s * 4.12, { cast: false });
  }
  const chalk = new THREE.MeshStandardMaterial({ color: 0xe8dfc6, roughness: 0.95 });
  for (let x = -16; x < 16; x += 2.2) M(new THREE.PlaneGeometry(1.1, 0.16), chalk, x, 0.012, 0, { rx: -Math.PI / 2, cast: false });
  M(new THREE.RingGeometry(2.05, 2.2, 48), chalk, 0, 0.014, 0, { rx: -Math.PI / 2, cast: false });
  M(new THREE.PlaneGeometry(0.12, 7.9), chalk, 0, 0.013, 0, { rx: -Math.PI / 2, cast: false });
  for (const s of [-1, 1]) M(new THREE.PlaneGeometry(33.4, 0.13), chalk, -1, 0.013, s * 3.92, { rx: -Math.PI / 2, cast: false });
  for (const s of [-1, 1]) {
    const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(4.2, 5.4)),
      new THREE.LineBasicMaterial({ color: 0xe8dfc6 }));
    box.rotation.x = -Math.PI / 2;
    box.position.set(s * (T.halfLen - 2.4), 0.02, 0);
    world.add(box);
  }
  const wallTex = noiseTex('#9c8468', [70, 50, 30], 128, 600, 0.2);
  wallTex.repeat.set(10, 1);
  const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 1, color: 0xcdb99e });
  for (const s of [-1, 1]) {
    M(new THREE.BoxGeometry(34.6, 0.85, 0.28), wallMat, -1, 0.425, s * 6.65);
    M(new THREE.BoxGeometry(34.6, 0.1, 0.4), new THREE.MeshStandardMaterial({ color: 0x6e5a44 }), -1, 0.9, s * 6.65);
  }
  buildGoal(1);
  buildGoal(-1);
  const puddleMat = new THREE.MeshStandardMaterial({ color: 0x6d7f9e, roughness: 0.15, metalness: 0.4, transparent: true, opacity: 0.5 });
  for (const [x, z, r] of [[-7.4, 1.6, 1.5], [5.6, -2.3, 1.15], [11.4, 2.6, 0.9], [-12.5, -1.2, 0.8]]) {
    const p = M(new THREE.CircleGeometry(r, 20), puddleMat, x, 0.016, z, { rx: -Math.PI / 2, cast: false });
    p.scale.set(1, 0.45, 1);
  }
}

function buildHouse(x, z, w, h, d, color, roofColor, lit) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  world.add(g);
  M(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: 0.95 }), 0, h / 2, 0, { parent: g });
  const roof = M(new THREE.ConeGeometry(Math.max(w, d) * 0.78, 1.5, 4),
    new THREE.MeshStandardMaterial({ color: roofColor, roughness: 0.9 }), 0, h + 0.75, 0, { parent: g });
  roof.rotation.y = Math.PI / 4;
  const sz = z > 0 ? -1 : 1;
  const winMat = new THREE.MeshBasicMaterial({ color: lit ? 0xffcf7a : 0x2c2a35 });
  M(new THREE.PlaneGeometry(0.8, 0.9), winMat, -w * 0.22, h * 0.55, sz * (d / 2 + 0.02), { parent: g, cast: false });
  M(new THREE.PlaneGeometry(0.8, 0.9), winMat, w * 0.22, h * 0.55, sz * (d / 2 + 0.02), { parent: g, cast: false });
}

function buildWarung(x, z) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  world.add(g);
  const sz = z > 0 ? -1 : 1;
  M(new THREE.BoxGeometry(3.2, 2.3, 2.4), new THREE.MeshStandardMaterial({ color: 0xf0dfbe, roughness: 0.95 }), 0, 1.15, 0, { parent: g });
  const awn = M(new THREE.PlaneGeometry(3.6, 1.9),
    new THREE.MeshStandardMaterial({ color: 0xe06a2c, roughness: 0.9, side: THREE.DoubleSide }),
    0, 2.32, sz * 0.95, { parent: g, cast: false });
  awn.rotation.x = sz * 0.42;
  M(new THREE.BoxGeometry(1.7, 0.42, 0.08), new THREE.MeshStandardMaterial({ color: 0x2f8f5b }), 0, 2.45, sz * 1.25, { parent: g });
  M(new THREE.BoxGeometry(2.4, 0.55, 0.6), new THREE.MeshStandardMaterial({ color: 0x6d4b2f }), 0, 1.0, sz * 1.3, { parent: g });
}

function buildTree(x, z, s = 1) {
  const g = new THREE.Group();
  g.position.set(x, 0, z); g.scale.setScalar(s); world.add(g);
  M(new THREE.CylinderGeometry(0.16, 0.24, 2.2, 7), new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: 1 }), 0, 1.1, 0, { parent: g });
  const leaf = new THREE.MeshStandardMaterial({ color: 0x3e6a35, roughness: 0.95 });
  for (const [dx, dy, dz, r] of [[0, 2.5, 0, 1.1], [0.5, 2.1, 0.3, 0.75], [-0.5, 2.2, -0.2, 0.7], [0.1, 3.0, -0.1, 0.6]]) {
    const m = M(new THREE.IcosahedronGeometry(r, 0), leaf, dx, dy, dz, { parent: g });
    m.scale.y = 0.85;
  }
}

function buildPalm(x, z, s = 1) {
  const g = new THREE.Group();
  g.position.set(x, 0, z); g.scale.setScalar(s); world.add(g);
  M(new THREE.CylinderGeometry(0.13, 0.22, 4.4, 6), new THREE.MeshStandardMaterial({ color: 0x7a5a3a, roughness: 1 }),
    0, 2.2, 0, { parent: g, rz: 0.1 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x2f6a3c, roughness: 0.9, side: THREE.DoubleSide });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const leaf = M(new THREE.PlaneGeometry(2.2, 0.5), leafMat, Math.cos(a) * 1.05, 4.35, Math.sin(a) * 1.05, { parent: g });
    leaf.rotation.y = -a; leaf.rotation.z = -0.45;
  }
}

function buildPole(x, z) {
  M(new THREE.CylinderGeometry(0.1, 0.14, 7.4, 7), new THREE.MeshStandardMaterial({ color: 0x5b4a3c, roughness: 1 }), x, 3.7, z);
  M(new THREE.BoxGeometry(0.1, 0.1, 2.2), new THREE.MeshStandardMaterial({ color: 0x4c3e32 }), x, 6.7, z);
}

function buildWires() {
  const mat = new THREE.LineBasicMaterial({ color: 0x1f1a1c, transparent: true, opacity: 0.65 });
  for (const z of [-7.9, 7.9]) {
    for (const off of [0.1, 0.42]) {
      const pts = [];
      for (let i = 0; i < 5; i++) {
        const x0 = -20 + i * 10, x1 = x0 + 10;
        for (let k = 0; k <= 10; k++) {
          if (i > 0 && k === 0) continue;
          const t = k / 10;
          pts.push(new THREE.Vector3(lerp(x0, x1, t), 6.85 - off - Math.sin(t * Math.PI) * 0.55, z));
        }
      }
      world.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat));
    }
  }
}

function buildVan(x, z, ry = 0, color = 0xdbe6ec) {
  const g = new THREE.Group();
  g.position.set(x, 0, z); g.rotation.y = ry; world.add(g);
  const body = new THREE.MeshStandardMaterial({ color, roughness: 0.7 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x2a3a48, roughness: 0.25, metalness: 0.4 });
  const stripe = new THREE.MeshStandardMaterial({ color: 0xd95f24, roughness: 0.7 });
  M(new THREE.BoxGeometry(4.2, 1.5, 1.8), body, 0, 1.0, 0, { parent: g });
  M(new THREE.BoxGeometry(4.05, 0.32, 1.82), stripe, 0, 1.02, 0, { parent: g });
  M(new THREE.BoxGeometry(2.0, 0.5, 1.84), glass, 0.55, 1.48, 0, { parent: g });
  M(new THREE.BoxGeometry(0.2, 0.5, 1.7), glass, -1.75, 1.45, 0, { parent: g });
  for (const [wx, wz] of [[-1.35, 0.85], [-1.35, -0.85], [1.4, 0.85], [1.4, -0.85]]) {
    M(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 12),
      new THREE.MeshStandardMaterial({ color: 0x1a181b, roughness: 0.9 }), wx, 0.34, wz, { parent: g, rx: Math.PI / 2 });
  }
}

function buildWorld() {
  buildPitch();
  const pal = [[0xe7cfa8, 0x9c3d2a], [0xd9b58a, 0x7a3324], [0xc7d3b5, 0x8a3a26], [0xe4c0a0, 0x5e2e23], [0xd8d0bd, 0x99402b]];
  const xs = [-19, -15.5, -11.5, -4.6, 0.2, 5.4, 10.2, 14.6, 18.6];
  let i = 0;
  for (const s of [-1, 1]) {
    for (const x of xs) {
      if (x > -6 && x < 4) continue;
      const p = pal[(i++) % pal.length];
      buildHouse(x + (Math.random() - 0.5) * 0.8, s * (9.9 + Math.random() * 1.2), 3 + Math.random() * 0.9, 2.4 + Math.random() * 0.7, 2.8, p[0], p[1], Math.random() < 0.7);
    }
  }
  buildWarung(-1.2, 8.4);
  buildWarung(6.4, -8.8);
  buildTree(-6.5, -7.6, 1.05);
  buildTree(3.6, 7.9, 0.95);
  buildTree(11.5, -7.8, 1.1);
  buildTree(-13.5, 8.6, 0.9);
  buildTree(18, 8.3, 1.0);
  buildPalm(-17.5, -9.2, 1.05);
  buildPalm(16.8, 9.4, 0.95);
  buildPalm(1.0, -9.4, 1.1);
  for (const x of [-20, -10, 0, 10, 20]) { buildPole(x, -7.9); buildPole(x, 7.9); }
  buildWires();
  buildVan(-8.2, 5.4, 0.04);
  buildVan(13.8, -5.5, Math.PI + 0.03, 0xe8efe0);
  for (let x = -34; x <= 34; x += 6.5) {
    buildTree(x + Math.random() * 2, 14 + Math.random() * 5, 1.5 + Math.random());
    buildTree(x + Math.random() * 2, -14 - Math.random() * 5, 1.5 + Math.random());
  }
}
buildWorld();

/* ---------------- ball ---------------- */
const ballMesh = new THREE.Mesh(
  new THREE.SphereGeometry(T.ballR, 24, 16),
  new THREE.MeshStandardMaterial({ map: ballTexture(), roughness: 0.5 })
);
ballMesh.castShadow = true;
scene.add(ballMesh);

const ballShadow = new THREE.Mesh(
  new THREE.CircleGeometry(T.ballR * 1.2, 16),
  new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.34, depthWrite: false })
);
ballShadow.rotation.x = -Math.PI / 2;
scene.add(ballShadow);

/* ---------------- player rig ----------------
   Skeleton: hips → spine → chest → neck → head, with arms (upper + fore)
   and legs (thigh + shin + foot). Poses are degrees, eased like the source. */
const SKIN = [0xd8a271, 0xc08d5c, 0x96603c, 0xe0b183];
const HAIR = [0x241a14, 0x3a2a1a, 0x120f0e, 0x4a3320];
const KITS = [
  { shirt: 0xf7ecd2, trim: 0xe06a2c, shorts: 0xe06a2c, sock: 0xe06a2c, skin: 0 },
  { shirt: 0x2b74bd, trim: 0xf7ecd2, shorts: 0xf7ecd2, sock: 0x2b74bd, skin: 1 },
];

function buildRig(kit, skinIdx, hairIdx) {
  const root = new THREE.Group();
  const bones = {};
  const mat = {
    shirt: new THREE.MeshStandardMaterial({ color: kit.shirt, roughness: 0.9 }),
    trim: new THREE.MeshStandardMaterial({ color: kit.trim, roughness: 0.9 }),
    shorts: new THREE.MeshStandardMaterial({ color: kit.shorts, roughness: 0.9 }),
    sock: new THREE.MeshStandardMaterial({ color: kit.sock, roughness: 0.9 }),
    skin: new THREE.MeshStandardMaterial({ color: SKIN[skinIdx % SKIN.length], roughness: 0.85 }),
    hair: new THREE.MeshStandardMaterial({ color: HAIR[hairIdx % HAIR.length], roughness: 0.95 }),
    boot: new THREE.MeshStandardMaterial({ color: 0x25211f, roughness: 0.7 }),
  };

  function bone(name, x, y, z, parent) {
    const b = new THREE.Group();
    b.position.set(x, y, z);
    (parent || root).add(b);
    bones[name] = b;
    return b;
  }
  const hips = bone('hips', 0, 0.82, 0);
  M(new THREE.SphereGeometry(0.17, 14, 10), mat.shorts, 0, 0.02, 0, { parent: hips });
  const spine = bone('spine', 0, 0.14, 0, hips);
  const chest = bone('chest', 0, 0.2, 0, spine);
  M(new THREE.CylinderGeometry(0.19, 0.165, 0.34, 12), mat.shirt, 0, 0.1, 0, { parent: chest });
  M(new THREE.CylinderGeometry(0.195, 0.19, 0.07, 12), mat.trim, 0, 0.05, 0, { parent: chest });
  const neck = bone('neck', 0, 0.19, 0, chest);
  const head = bone('head', 0, 0.1, 0, neck);
  const skull = M(new THREE.SphereGeometry(0.155, 16, 12), mat.skin, 0, 0.06, 0, { parent: head });
  skull.scale.y = 1.06;
  const cap = M(new THREE.SphereGeometry(0.163, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52), mat.hair, 0, 0.085, -0.012, { parent: head });
  cap.scale.set(1.02, 0.94, 1.02);
  for (const ex of [-0.055, 0.055]) {
    M(new THREE.SphereGeometry(0.017, 6, 6), new THREE.MeshBasicMaterial({ color: 0x1b120b }), ex, 0.07, 0.145, { parent: head, cast: false });
  }

  // arms
  for (const side of [-1, 1]) {
    const s = side > 0 ? 'R' : 'L';
    const arm = bone('arm' + s, side * 0.235, 0.13, 0, chest);
    M(new THREE.CapsuleGeometry(0.062, 0.16, 4, 8), mat.shirt, 0, -0.1, 0, { parent: arm });
    const el = bone('el' + s, 0, -0.24, 0, arm);
    M(new THREE.CapsuleGeometry(0.055, 0.17, 4, 8), mat.skin, 0, -0.1, 0, { parent: el });
    bone('ha' + s, 0, -0.2, 0, el);
  }
  // legs
  for (const side of [-1, 1]) {
    const s = side > 0 ? 'R' : 'L';
    const thigh = bone('thigh' + s, side * 0.088, 0, 0, hips);
    M(new THREE.CapsuleGeometry(0.075, 0.16, 4, 8), mat.skin, 0, -0.17, 0, { parent: thigh });
    const shin = bone('shin' + s, 0, -0.345, 0, thigh);
    M(new THREE.CapsuleGeometry(0.062, 0.17, 4, 8), mat.sock, 0, -0.17, 0, { parent: shin });
    const foot = bone('foot' + s, 0, -0.345, 0, shin);
    M(new THREE.BoxGeometry(0.1, 0.07, 0.23), mat.boot, 0, -0.03, 0.06, { parent: foot });
  }

  return { root, bones, pose: newPose(), from: newPose(), cur: newPose() };
}

/* pose = { boneName: [rx,ry,rz] } in degrees */
function newPose() {
  const p = {};
  for (const b of ['hips', 'spine', 'chest', 'neck', 'head', 'armR', 'armL', 'elR', 'elL', 'haR', 'haL', 'thighR', 'thighL', 'shinR', 'shinL', 'footR', 'footL']) p[b] = [0, 0, 0];
  return p;
}
const POSE_KEYS = ['hips', 'spine', 'chest', 'neck', 'head', 'armR', 'armL', 'elR', 'elL', 'haR', 'haL', 'thighR', 'thighL', 'shinR', 'shinL', 'footR', 'footL'];

const RAD = Math.PI / 180;
function applyPose(rig, pose, offsetY = 0, offsetZ = 0) {
  for (const name of POSE_KEYS) {
    const b = rig.bones[name];
    if (!b) continue;
    const p = pose[name] || [0, 0, 0];
    b.rotation.set(p[0] * RAD, p[1] * RAD, p[2] * RAD);
  }
  rig.bones.hips.position.y = 0.82 + offsetY;
  rig.bones.hips.position.z = offsetZ;
}

/* ---------------- player object ---------------- */
function makePlayer(id, team, role, index) {
  const rig = buildRig(KITS[team], id + team * 2, id * 3);
  scene.add(rig.root);
  return {
    id, team, role, index,
    x: 0, z: 0, vx: 0, vz: 0, fx: dirOf(team), fz: 0,
    state: 'run', timer: 0, kickCd: 0, slideCd: 0, trickCd: 0, shootCd: 0,
    move: 'none', moveT: 0, stride: Math.random(), animSpeed: 0,
    homeZ: index === 1 ? -2.4 : 2.4,
    rig, accF: 0, accR: 0, charge: 0, charging: false,
  };
}

let players = [];
for (let team = 0; team < 2; team++) {
  for (let i = 0; i < 3; i++) players.push(makePlayer(team * 3 + i, team, i === 0 ? 'keeper' : 'field', i));
}
const fielders = (team) => players.filter((p) => p.team === team && p.role === 'field');

/* ---------------- state ---------------- */
const ball = { x: 0, y: T.ballR, z: 0, vx: 0, vy: 0, vz: 0 };
const game = {
  phase: 'menu', prevPhase: null,
  clock: CFG.match.seconds, time: 0, score: [0, 0], gaya: [0, 0],
  owner: null, controlledId: 1, kickoffTeam: 0, phaseTimer: 0,
  charging: false, charge: 0, aimDir: 0, bannerT: 0, lastScorer: 0,
};
const controlled = () => players.find((p) => p.id === game.controlledId) || fielders(0)[0];

/* ---------------- banner + confetti ---------------- */
function banner(text, dur, color = '#ff8fb0') {
  UI.bannerText.textContent = text;
  UI.bannerText.style.color = color;
  UI.bannerText.style.fontSize = `min(11vw, ${Math.min(2.2, 14 / Math.max(4, text.length)) * 4.2}rem)`;
  UI.banner.classList.add('show');
  game.bannerT = dur;
}
function confetti() {
  const colors = ['#fff3d6', '#d8372b', '#ffc933', '#2b74bd', '#ff8fb0'];
  let html = '';
  for (let i = 0; i < 34; i++) {
    const r = i % 2 ? 1 : -1;
    html += `<i class="${i % 3 ? '' : 'flag'}" style="background:${colors[i % 5]};--x:${r * (6 + Math.random() * 44)}vw;--y:${-16 - Math.random() * 40}vh;--r:${Math.round(Math.random() * 900 - 450)}deg;--d:${(Math.random() * 0.18).toFixed(2)}s"></i>`;
  }
  UI.fx.innerHTML = html;
}
UI.fx.addEventListener('animationend', (e) => e.target.remove());

/* ---------------- match flow ---------------- */
function resetPositions(kickoffTeam) {
  game.kickoffTeam = kickoffTeam;
  game.owner = null;
  game.charging = false; game.charge = 0; game.aimDir = 0;
  for (const p of players) {
    const d = dirOf(p.team);
    p.state = 'run'; p.timer = 0; p.kickCd = 0; p.slideCd = 0; p.trickCd = 0; p.shootCd = 0;
    p.vx = 0; p.vz = 0; p.move = 'none'; p.moveT = 0; p.fx = d; p.fz = 0;
    p.accF = 0; p.accR = 0;
    if (p.role === 'keeper') { p.x = -d * (T.halfLen - 1.15); p.z = 0; }
    else {
      const f = fielders(p.team).indexOf(p);
      p.x = -d * (f === 0 ? 5.2 : 2.3);
      p.z = f === 0 ? -2.4 : 2.4;
    }
  }
  const taker = fielders(kickoffTeam).find((p) => p.z > 0) || fielders(kickoffTeam)[0];
  taker.x = -dirOf(kickoffTeam) * 0.75; taker.z = 0.25;
  ball.x = 0; ball.y = T.ballR; ball.z = 0; ball.vx = ball.vy = ball.vz = 0;
  game.controlledId = kickoffTeam === 0
    ? taker.id
    : fielders(0).sort((a, b) => Math.hypot(a.x - ball.x, a.z - ball.z) - Math.hypot(b.x - ball.x, b.z - ball.z))[0].id;
  giveBall(taker, { silent: true });
  camSnap = true;
}

function startMatch() {
  audioInit();
  game.score = [0, 0];
  game.gaya = [0, 0];
  game.clock = CFG.match.seconds;
  game.time = 0;
  game.phase = 'kickoff';
  game.phaseTimer = 1.15;
  resetPositions(0);
  UI.menu.classList.add('hidden');
  UI.pause.classList.add('hidden');
  UI.over.classList.add('hidden');
  UI.hud.classList.remove('hidden');
  UI.hint.classList.add('on');
  game.hintT = 8;
  banner('MULAI', 0.9, '#ffd52e');
  sfx.whistle();
  updateHud();
}

function kickoff(team) {
  game.phase = 'kickoff';
  game.phaseTimer = 1.0;
  resetPositions(team);
}

function scoreGoal(team) {
  game.score[team]++;
  addGaya(team, 0.15);
  game.phase = 'goal';
  game.phaseTimer = 1.6;
  game.owner = null;
  game.charging = false; game.charge = 0;
  game.lastScorer = team;
  banner(team === 0 ? 'GOOOL!' : 'KEMASUKAN!', 1.5, team === 0 ? '#ffd52e' : '#ff8f8f');
  if (team === 0) confetti();
  sfx.goal();
  updateHud();
  for (const p of players) { p.vx *= 0.2; p.vz *= 0.2; }
}

function endMatch() {
  game.phase = 'over';
  for (const p of players) { p.vx = 0; p.vz = 0; }
  sfx.whistle();
  const [a, b] = game.score;
  UI.overTitle.textContent = a > b ? 'MENANG' : (a < b ? 'KALAH' : 'SERI');
  UI.overScore.textContent = `${a} — ${b}`;
  UI.overLine.textContent = a > b ? 'Kampung aman. Warga boleh pulang dengan senyum.'
    : a < b ? 'Belum rezeki. Gawang sandal tetangga masih rapat.' : 'Sama kuat. Tanggalkan sandal dulu, lanjut.';
  UI.overKicker.textContent = 'peluit panjang';
  UI.over.classList.remove('hidden');
  UI.hud.classList.add('hidden');
  UI.hint.classList.remove('on');
}

function togglePause() {
  if (['play', 'kickoff', 'goal'].includes(game.phase)) {
    game.prevPhase = game.phase;
    game.phase = 'paused';
    UI.pause.classList.remove('hidden');
  } else if (game.phase === 'paused') {
    game.phase = game.prevPhase || 'play';
    UI.pause.classList.add('hidden');
    if (game.phase === 'play') { game.hintT = 6; UI.hint.classList.add('on'); }
  }
}

/* ---------------- input ---------------- */
const input = { up: false, down: false, left: false, right: false, sprint: false, action: false, pass: false, lob: false, trick: false };
const prev = { action: false, pass: false, lob: false, trick: false };
let override = null;

const KEYS = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  ShiftLeft: 'sprint', ShiftRight: 'sprint', Space: 'action',
  KeyJ: 'pass', KeyK: 'lob', KeyL: 'trick',
};
window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyP' || e.code === 'Escape') { if (!e.repeat) togglePause(); return; }
  if (e.code === 'Enter') {
    if (!e.repeat && (game.phase === 'menu' || game.phase === 'over')) startMatch();
    return;
  }
  if (e.code === 'KeyM') { muted = !muted; return; }
  const k = KEYS[e.code];
  if (!k) return;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  input[k] = true;
});
window.addEventListener('keyup', (e) => {
  const k = KEYS[e.code];
  if (k) input[k] = false;
});
window.addEventListener('blur', () => { for (const k in input) input[k] = false; });

/* true when a human is actually steering/pressing anything */
function hasHumanInput() {
  if (override) {
    const o = override;
    if (o.mx !== undefined && Math.abs(o.mx) > 0.12) return true;
    if (o.mz !== undefined && Math.abs(o.mz) > 0.12) return true;
    return !!(o.up || o.down || o.left || o.right || o.sprint || o.action || o.pass || o.lob || o.trick);
  }
  return !!(input.up || input.down || input.left || input.right || input.sprint || input.action || input.pass || input.lob || input.trick);
}

function readInput() {
  if (override) return {
    mx: override.mx !== undefined ? override.mx : ((override.right ? 1 : 0) - (override.left ? 1 : 0)),
    mz: override.mz !== undefined ? override.mz : ((override.down ? 1 : 0) - (override.up ? 1 : 0)),
    sprint: !!override.sprint, action: !!override.action, pass: !!override.pass,
    lob: !!override.lob, trick: !!override.trick,
  };
  return {
    mx: (input.right ? 1 : 0) - (input.left ? 1 : 0),
    mz: (input.down ? 1 : 0) - (input.up ? 1 : 0),
    sprint: input.sprint, action: input.action, pass: input.pass, lob: input.lob, trick: input.trick,
  };
}

/* ---------------- audio ---------------- */
let actx = null, muted = false;
function audioInit() {
  if (actx) { if (actx.state === 'suspended') actx.resume(); return; }
  try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch { actx = null; }
}
function tone(f, dur, type = 'triangle', vol = 0.07, to = null) {
  if (!actx || muted) return;
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f, actx.currentTime);
  if (to) o.frequency.exponentialRampToValueAtTime(to, actx.currentTime + dur);
  g.gain.setValueAtTime(vol, actx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + dur);
  o.connect(g); g.connect(actx.destination);
  o.start(); o.stop(actx.currentTime + dur + 0.02);
}
const sfx = {
  kick: (p = 1) => tone(150 + p * 80, 0.11, 'triangle', 0.1, 60),
  pass: () => tone(220, 0.07, 'triangle', 0.055, 150),
  whistle: () => { tone(1750, 0.18, 'square', 0.032); setTimeout(() => tone(1750, 0.22, 'square', 0.032), 220); },
  goal: () => { tone(392, 0.2, 'sawtooth', 0.05); setTimeout(() => tone(523, 0.2, 'sawtooth', 0.05), 160); setTimeout(() => tone(659, 0.35, 'sawtooth', 0.05), 320); },
  slide: () => tone(90, 0.22, 'sawtooth', 0.045, 45),
  trick: () => tone(520, 0.07, 'sine', 0.05, 720),
  tackle: () => tone(130, 0.1, 'square', 0.06, 70),
};

/* ---------------- helpers ---------------- */
function addGaya(team, amount) {
  game.gaya[team] = clamp(game.gaya[team] + amount, 0, 1);
}

function pickMate(p, preferZ = 0) {
  const d = dirOf(p.team);
  let best = null, bestScore = -1e9;
  for (const q of players) {
    if (q.team !== p.team || q === p || q.role === 'keeper') continue;
    const dx = (q.x - p.x) * d, dz = q.z - p.z;
    const dist = Math.hypot(dx, dz) + 0.01;
    let score = dx * 0.8 - dist * 0.16;
    if (preferZ !== 0) score += q.z * preferZ * 0.5;
    let blocked = 0;
    for (const o of players) {
      if (o.team === p.team) continue;
      const t = ((o.x - p.x) * (q.x - p.x) + (o.z - p.z) * (q.z - p.z)) / (dist * dist);
      if (t > 0.1 && t < 0.95) {
        const px = p.x + (q.x - p.x) * t, pz = p.z + (q.z - p.z) * t;
        blocked += Math.max(0, 1.6 - Math.hypot(o.x - px, o.z - pz));
      }
    }
    score -= blocked * 1.4;
    if (score > bestScore) { bestScore = score; best = q; }
  }
  return best;
}

function shootBall(p, charge, aimZ, o = {}) {
  const d = dirOf(p.team);
  const gx = d * T.halfLen;
  let tz = clamp(aimZ + (o.error || 0), -T.goalHalf + 0.2, T.goalHalf - 0.2);
  const dx = gx - ball.x, dz = tz - ball.z, dd = Math.hypot(dx, dz) || 1;
  const speed = lerp(CFG.kick.shotMin, CFG.kick.shotMax, charge) * (o.super ? CFG.kick.superShot : 1) * (o.speedMul || 1);
  ball.vx = (dx / dd) * speed;
  ball.vz = (dz / dd) * speed;
  ball.vy = lerp(CFG.kick.liftMin, CFG.kick.liftMax, charge) * (o.liftMul || 1) + (o.extraLift || 0);
  ball.y = Math.max(ball.y, 0.22);
  game.owner = null;
  p.kickCd = 0.32;
  sfx.kick(charge);
  p.accF += 18 * charge;
}

function passBall(p, lob, mate) {
  if (!mate) mate = pickMate(p, 0);
  if (!mate) { shootBall(p, 0.4, 0, { speedMul: 0.8 }); return; }
  const tx = mate.x + mate.vx * 0.35, tz = mate.z + mate.vz * 0.35;
  if (lob) {
    const d = Math.hypot(tx - ball.x, tz - ball.z);
    const t = clamp(0.62 + d * 0.045, 0.78, 1.25);
    ball.vx = ((tx - ball.x) / t) * 1.05;
    ball.vz = ((tz - ball.z) / t) * 1.05;
    ball.vy = (1.5 - ball.y) / t + 0.5 * CFG.ball.gravity * t;
    ball.y = Math.max(ball.y, 0.25);
  } else {
    const dx = tx - ball.x, dz = tz - ball.z, d = Math.hypot(dx, dz) || 1;
    const sp = CFG.kick.passBase + CFG.kick.passPerMetre * d;
    ball.vx = (dx / d) * sp;
    ball.vz = (dz / d) * sp;
    ball.vy = 0.55;
  }
  game.owner = null;
  game.pendingReceiver = mate;
  p.kickCd = 0.3;
  sfx.pass();
}

function giveBall(p, o = {}) {
  if (game.pendingReceiver === p && !game.owner) {
    if (!o.silent) addGaya(p.team, 0.035);
    game.pendingReceiver = null;
  }
  game.owner = p;
  if (p.team === 0) game.controlledId = p.id;
  if (p.role === 'keeper') p.hold = 0.9 + Math.random() * 0.3;
  p.kickCd = Math.max(p.kickCd, 0.14);
}

function slide(p, dx, dz) {
  if (p.slideCd > 0 || p.state !== 'run' || p.timer > 0) return;
  let l = Math.hypot(dx, dz);
  if (l < 0.15) { dx = p.fx; dz = p.fz; l = 1; }
  p.state = 'slide';
  p.timer = CFG.player.slideTime;
  p.slideCd = 1.0;
  p.fx = dx / l; p.fz = dz / l;
  p.vx = p.fx * CFG.player.slideSpeed;
  p.vz = p.fz * CFG.player.slideSpeed;
  sfx.slide();
}

function doTrick(p) {
  if (p.trickCd > 0 || p.state !== 'run') return;
  const side = input.mz !== 0 ? Math.sign(input.mz) : (Math.random() < 0.5 ? 1 : -1);
  const px = -p.fz * side, pz = p.fx * side;
  p.vx += px * 4.4; p.vz += pz * 4.4;
  p.trickCd = 0.65;
  p.fx = p.fx * 0.4 + px * 0.6;
  p.fz = p.fz * 0.4 + pz * 0.6;
  const fl = Math.hypot(p.fx, p.fz) || 1;
  p.fx /= fl; p.fz /= fl;
  addGaya(p.team, CFG.gaya.trick);
  if (game.owner === p) { ball.vx += px * 2.2; ball.vz += pz * 2.2; }
  sfx.trick();
}

/* ---------------- human ---------------- */
function updateHuman(dt) {
  const p = controlled();
  if (!p) return;
  const i = readInput();
  const edge = {
    action: i.action && !prev.action, pass: i.pass && !prev.pass,
    lob: i.lob && !prev.lob, trick: i.trick && !prev.trick,
  };
  const owns = game.owner === p;

  if (edge.trick) doTrick(p);

  if (edge.pass) {
    if (owns) passBall(p, false, pickMate(p, i.mz));
    else {
      const mates = fielders(0).filter((q) => q !== p)
        .sort((a, b) => Math.hypot(a.x - ball.x, a.z - ball.z) - Math.hypot(b.x - ball.x, b.z - ball.z));
      if (mates[0]) game.controlledId = mates[0].id;
    }
  }
  if (edge.lob && owns) passBall(p, true, pickMate(p, i.mz));

  if (owns) {
    if (i.action) {
      if (!game.charging) { game.aimDir = 0; }
      game.charging = true;
      game.charge = Math.min(1, game.charge + dt / CFG.kick.chargeTime);
      if (i.mz < 0) game.aimDir = -1; else if (i.mz > 0) game.aimDir = 1;
    }
    if (game.charging && !i.action) {
      const full = game.charge >= 0.999;
      const superShot = full && game.gaya[0] >= 1;
      if (superShot) game.gaya[0] = 0;
      shootBall(p, game.charge, game.aimDir * (T.goalHalf - 0.42) * 0.9, { super: superShot });
      game.charging = false; game.charge = 0;
      if (superShot) banner('SUPER!', 0.7, '#ffd52e');
      return;
    }
  } else {
    if (game.charging) { game.charging = false; game.charge = 0; }
    if (edge.action) {
      const d = Math.hypot(ball.x - p.x, ball.z - p.z);
      if (!game.owner && ball.y > 0.85 && d < 1.5 && ball.vy > -2) {
        shootBall(p, 0.75, -p.z * 0.4, { speedMul: 1.25, liftMul: 0.9, extraLift: 1.5 });
        addGaya(0, CFG.gaya.air);
        banner('AKROBAT!', 0.5, '#ffd52e');
      } else {
        slide(p, i.mx || p.fx, i.mz);
      }
    }
  }

  let speed = i.sprint ? CFG.player.sprint : CFG.player.speed;
  if (game.charging) speed *= 0.8;
  movePlayer(p, i.mx, i.mz, speed, dt);
}

/* ---------------- movement (same math as source) ---------------- */
function movePlayer(p, mx, mz, speed, dt) {
  const len = Math.hypot(mx, mz);

  if (p.state === 'slide') {
    p.timer -= dt;
    p.x += p.vx * dt; p.z += p.vz * dt;
    clampPlayer(p);
    if (p.timer <= 0) { p.state = 'recover'; p.timer = CFG.player.slideRecover; p.vx *= 0.35; p.vz *= 0.35; }
    return;
  }
  if (p.state === 'recover' || p.state === 'stun') {
    p.timer -= dt;
    if (p.timer <= 0) p.state = 'run';
    speed *= 0.55;
  }
  if (p.slideCd > 0) p.slideCd -= dt;
  if (p.kickCd > 0) p.kickCd -= dt;
  if (p.trickCd > 0) p.trickCd -= dt;

  const isOwner = game.owner === p;
  let sp = speed * (isOwner ? CFG.player.dribbleSlow : 1);

  const tx = len > 0.01 ? (mx / len) * sp : 0;
  const tz = len > 0.01 ? (mz / len) * sp : 0;
  let dvx = tx - p.vx, dvz = tz - p.vz;
  const dv = Math.hypot(dvx, dvz);
  const maxDv = CFG.player.accel * dt;
  if (dv > maxDv) { dvx *= maxDv / dv; dvz *= maxDv / dv; }
  p.vx += dvx; p.vz += dvz;

  p.x += p.vx * dt; p.z += p.vz * dt;
  clampPlayer(p);

  let wx = mx, wz = mz;
  if (len < 0.05) {
    const bx = ball.x - p.x, bz = ball.z - p.z, bl = Math.hypot(bx, bz);
    if (bl > 0.4) { wx = bx; wz = bz; } else { wx = dirOf(p.team); wz = 0; }
  }
  const wl = Math.hypot(wx, wz) || 1;
  wx /= wl; wz /= wl;
  const k = Math.min(1, 14 * dt);
  p.fx += (wx - p.fx) * k; p.fz += (wz - p.fz) * k;
  const fl = Math.hypot(p.fx, p.fz) || 1;
  p.fx /= fl; p.fz /= fl;

  const s = Math.hypot(p.vx, p.vz);
  p.animSpeed += (s - p.animSpeed) * Math.min(1, 8 * dt);
  // stride advance: cycle length = .95 + .29 * speed (from source)
  const cyc = 0.95 + 0.29 * s;
  p.stride = (p.stride + (s * dt) / cyc) % 1;
}

function clampPlayer(p) {
  p.x = clamp(p.x, -(T.halfLen + 1), T.halfLen + 1);
  p.z = clamp(p.z, -(T.wall - 0.45), T.wall - 0.45);
}

/* ---------------- ball ---------------- */
function updateBall(dt) {
  const b = ball;
  /* free the ball after a pass/shot so a parked receiver can't be outrun */
  if (game.pendingReceiver && game.pendingReceiver.kickCd <= 0) game.pendingReceiver = null;

  if (game.owner) {
    const p = game.owner;
    const off = p.role === 'keeper' ? 0.3 : 0.62;
    const k = Math.min(1, 20 * dt);
    const ty = p.role === 'keeper' ? 0.95 : T.ballR;
    b.x += (p.x + p.fx * off - b.x) * k + p.vx * dt * (1 - k);
    b.z += (p.z + p.fz * off - b.z) * k + p.vz * dt * (1 - k);
    b.y += (ty - b.y) * k;
    b.vx = p.vx; b.vz = p.vz; b.vy = 0;
  } else {
    b.vy -= CFG.ball.gravity * dt;
    b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;

    if (b.y <= T.ballR) {
      b.y = T.ballR;
      if (b.vy < -1.1) { b.vy = -b.vy * CFG.ball.bounce; sfx.kick(0.2); } else b.vy = 0;
      const f = Math.exp(-CFG.ball.friction * dt);
      b.vx *= f; b.vz *= f;
      if (Math.hypot(b.vx, b.vz) < 0.22) { b.vx = 0; b.vz = 0; }
    }
    const zlim = T.wall - T.ballR;
    if (b.z > zlim) { b.z = zlim; b.vz = -Math.abs(b.vz) * 0.6; }
    if (b.z < -zlim) { b.z = -zlim; b.vz = Math.abs(b.vz) * 0.6; }
    const xlim = T.backWall - T.ballR;
    if (b.x > xlim) { b.x = xlim; b.vx = -Math.abs(b.vx) * 0.5; }
    if (b.x < -xlim) { b.x = -xlim; b.vx = Math.abs(b.vx) * 0.5; }
  }

  // pickup
  if (game.phase === 'play' && !game.owner) {
    let best = null, bestD = 1e9;
    for (const p of players) {
      if (p.kickCd > 0 || p.state === 'stun') continue;
      const reach = p.role === 'keeper' ? 0.68 : (p.state === 'slide' ? 1.05 : 0.86);
      const d = Math.hypot(b.x - p.x, b.z - p.z);
      const maxY = p.role === 'keeper' ? 1.6 : 1.15;
      if (d < reach && b.y < maxY) {
        const sp = Math.hypot(b.vx, b.vz);
        if (p.role !== 'keeper' && sp > CFG.ball.catchSpeed) continue;
        if (d < bestD) { bestD = d; best = p; }
      }
    }
    if (best) giveBall(best);
  }

  // slide tackle
  if (game.phase === 'play' && game.owner) {
    for (const p of players) {
      if (p.state !== 'slide' || p.team === game.owner.team) continue;
      if (Math.hypot(b.x - p.x, b.z - p.z) < 0.95) {
        const victim = game.owner;
        game.owner = null;
        b.vx = p.vx * 0.8 + (Math.random() - 0.5) * 2;
        b.vz = p.vz * 0.8 + (Math.random() - 0.5) * 2;
        b.vy = 1.6;
        victim.state = 'stun'; victim.timer = 0.45; victim.kickCd = 0.5;
        p.kickCd = 0.35;
        addGaya(p.team, 0.07);
        sfx.tackle();
        break;
      }
    }
  }

  // goal
  if (game.phase === 'play') {
    if (b.x > T.halfLen - 0.02 && Math.abs(b.z) < T.goalHalf && b.y < T.goalHeight) scoreGoal(0);
    else if (b.x < -T.halfLen + 0.02 && Math.abs(b.z) < T.goalHalf && b.y < T.goalHeight) scoreGoal(1);
  }
}

/* ---------------- AI ---------------- */
function nearestToBall(team) {
  let best = null, bd = 1e9;
  for (const p of fielders(team)) {
    const d = Math.hypot(ball.x - p.x, ball.z - p.z);
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}

function aiShoot(p, charge) {
  const side = Math.random() < 0.5 ? -1 : 1;
  const aim = clamp(side * (0.4 + Math.random() * 0.9), -T.goalHalf + 0.3, T.goalHalf - 0.3);
  const superShot = charge >= 0.999 && game.gaya[p.team] >= 1;
  if (superShot) game.gaya[p.team] = 0;
  shootBall(p, charge, aim, { super: superShot, error: (Math.random() - 0.5) * 0.8 });
  p.shootCd = 1.2;
}

function updateKeeper(p, dt) {
  const d = dirOf(p.team);
  const ownX = -d * (T.halfLen - 1.05);
  let targetX = ownX, targetZ = clamp(ball.z * 0.55, -(T.goalHalf - 0.35), T.goalHalf - 0.35);

  if (game.owner === p) {
    p.hold -= dt;
    targetX = ownX + -d * 0.4;
    targetZ = clamp(ball.z * 0.3, -1.2, 1.2);
    if (p.hold <= 0 && game.phase === 'play') {
      const mate = pickMate(p, 0);
      if (mate && Math.random() < 0.75) passBall(p, true, mate);
      else shootBall(p, 0.5, 0, { speedMul: 1.05, extraLift: 3.2 });
    }
  } else if (!game.owner || game.owner.team !== p.team) {
    const toward = ball.vx * -d > 3.5;
    if (toward && !game.owner) {
      if (p.reacting === undefined || (p.reacting <= 0 && !p.wasToward)) p.reacting = 0.15;
      p.wasToward = true;
      if (p.reacting > 0) p.reacting -= dt;
      else {
        const t = (ownX - ball.x) / (ball.vx || 0.001);
        if (t > 0 && t < 1.4) targetZ = clamp(ball.z + ball.vz * t, -(T.goalHalf + 0.1), T.goalHalf + 0.1);
      }
    } else { p.wasToward = false; p.reacting = 0; }

    const dBall = Math.hypot(ball.x - p.x, ball.z - p.z);
    const bSpeed = Math.hypot(ball.vx, ball.vz);
    if (!game.owner && bSpeed < 5.5 && Math.abs(ball.x - ownX) < 4.5 && dBall < 4.2) {
      targetX = ball.x; targetZ = clamp(ball.z, -3, 3);
    } else if (game.owner && game.owner.team !== p.team) {
      const near = clamp(1 - Math.abs(game.owner.x - ownX) / 8, 0, 1);
      targetX = ownX + -d * 1.6 * near;
      targetZ = clamp(ball.z * 0.75, -(T.goalHalf + 0.15), T.goalHalf + 0.15);
    }
  }

  let mx = targetX - p.x, mz = targetZ - p.z;
  const dist = Math.hypot(mx, mz);
  const sp = game.owner === p ? 3.2 : (dist > 0.6 ? 5.9 : Math.min(5.9, dist * 6));
  if (dist < 0.05) { mx = 0; mz = 0; }
  movePlayer(p, mx, mz, sp, dt);
}

function updateFieldAI(p, dt) {
  const d = dirOf(p.team);
  const ownX = -d * T.halfLen;
  const weHave = game.owner && game.owner.team === p.team;
  const chaser = nearestToBall(p.team);
  let mx = 0, mz = 0;
  let speed = CFG.player.aiSpeed * (p.team === 1 ? 0.98 : 1);
  let sprint = false;

  if (game.owner === p) {
    const distGoal = Math.hypot(d * T.halfLen - p.x, p.z);
    let tz = clamp(p.z * 0.5, -2.2, 2.2);
    let nd = 99;
    for (const o of players) {
      if (o.team === p.team) continue;
      const od = Math.hypot(o.x - p.x, o.z - p.z);
      if (od < nd) nd = od;
    }
    if (nd < 2.6) tz = clamp(p.z + (p.z >= 0 ? 1 : -1) * 1.8, -4.4, 4.4);
    mx = d * T.halfLen - p.x;
    mz = tz - p.z;

    p.shootCd -= dt;
    if (distGoal < 10.5 && p.shootCd <= 0) aiShoot(p, clamp(0.45 + Math.random() * 0.5, 0, 1));
    else if (nd < 1.25 && Math.random() < 0.035) {
      const mate = pickMate(p, 0);
      if (mate) passBall(p, Math.random() < 0.2, mate);
    } else if (distGoal > 13) sprint = Math.random() < 0.6;
  } else if (weHave) {
    const side = p.homeZ > 0 ? 1 : -1;
    mx = clamp(game.owner.x + d * 5.2, -T.halfLen + 1.5, T.halfLen - 1.5) - p.x;
    mz = clamp(p.homeZ * 0.6 + side * 1.2 + ball.z * 0.2, -4.4, 4.4) - p.z;
  } else if (!game.owner) {
    if (chaser === p) {
      mx = ball.x + ball.vx * 0.22 - p.x;
      mz = ball.z + ball.vz * 0.22 - p.z;
    } else {
      mx = clamp(ball.x * 0.35 + ownX * 0.65, -T.halfLen + 2, T.halfLen - 2) - p.x;
      mz = clamp(p.homeZ * 0.9 + ball.z * 0.15, -4.2, 4.2) - p.z;
    }
  } else {
    if (chaser === p) {
      mx = game.owner.x + game.owner.vx * 0.18 - p.x;
      mz = game.owner.z + game.owner.vz * 0.18 - p.z;
      const dd = Math.hypot(mx, mz);
      if (dd < 1.15 && dd > 0.6 && p.slideCd <= 0 && Math.random() < 0.02) slide(p, game.owner.x - p.x, game.owner.z - p.z);
      if (dd < 5) sprint = true;
    } else {
      mx = ownX + d * 3.4 - p.x;
      mz = clamp(ball.z * 0.45, -2.6, 2.6) - p.z;
    }
  }

  if (sprint) speed = CFG.player.sprint * 0.86;
  movePlayer(p, mx, mz, speed, dt);
}

/* ---------------- simulation ---------------- */
function separate() {
  for (let i = 0; i < players.length; i++) {
    for (let j = i + 1; j < players.length; j++) {
      const a = players[i], b = players[j];
      let dx = b.x - a.x, dz = b.z - a.z;
      const d = Math.hypot(dx, dz);
      if (d > 0 && d < 0.52) {
        const push = (0.52 - d) * 0.5;
        dx /= d; dz /= d;
        a.x -= dx * push; a.z -= dz * push;
        b.x += dx * push; b.z += dz * push;
      }
    }
  }
}

function simulate(dt) {
  game.time += dt;

  if (game.phase === 'kickoff') {
    game.phaseTimer -= dt;
    for (const p of players) p.animSpeed += (0 - p.animSpeed) * Math.min(1, 8 * dt);
    if (game.phaseTimer <= 0) game.phase = 'play';
    return;
  }
  if (game.phase === 'goal') {
    game.phaseTimer -= dt;
    for (const p of players) p.animSpeed += (0 - p.animSpeed) * Math.min(1, 8 * dt);
    if (game.phaseTimer <= 0) {
      if (Math.max(...game.score) >= CFG.match.firstTo || game.clock <= 0) endMatch();
      else kickoff(1 - game.lastScorer);
    }
    return;
  }
  if (game.phase !== 'play') return;

  game.clock -= dt;
  if (game.clock <= 0) { game.clock = 0; endMatch(); return; }

  updateHuman(dt);
  const cp = controlled();
  for (const p of players) {
    if (p === cp) {
      /* the human slot still needs AI when nobody is driving it */
      if (!hasHumanInput()) {
        if (p.role === 'keeper') updateKeeper(p, dt);
        else updateFieldAI(p, dt);
      }
      continue;
    }
    if (p.role === 'keeper') updateKeeper(p, dt);
    else updateFieldAI(p, dt);
  }
  updateBall(dt);
  separate();

  if (game.charging && game.owner !== cp) { game.charging = false; game.charge = 0; }

  prev.action = readInput().action;
  prev.pass = readInput().pass;
  prev.lob = readInput().lob;
  prev.trick = readInput().trick;

  if (game.bannerT > 0) {
    game.bannerT -= dt;
    if (game.bannerT <= 0) UI.banner.classList.remove('show');
  }
  /* controls legend fades after the first seconds so the pitch stays clear */
  game.hintT = (game.hintT ?? 8) - dt;
  if (game.hintT <= 0) UI.hint.classList.remove('on');
}

/* ---------------- camera (source: playShot) ---------------- */
const cam = { x: 24, y: 9.69, z: 0, lookX: 0, lookY: 6.1, lookZ: 0, fov: 36, dolly: 0, tilt: 0 };
let camSnap = true;
let camBias = 0;
let punchT = 0;

function updateCamera(dt) {
  const p = controlled();
  if (!p) return;

  const ballX = ball.x, ballZ = ball.z;
  const owner = game.owner;
  const vxm = (owner ? owner.vx * 0.5 : ball.vx * 0.28);
  const charge = game.charging ? game.charge : 0;
  const edge = Math.abs(ballZ) > 6 ? Math.sign(ballZ) * clamp((Math.abs(ballZ) - 6) / 8, 0, 1) * 1.2 : 0;

  /* fov: ~36° at 16:9, from source: atan(min(.4..0.533/aspect, .62))*2 */
  const aspect = innerWidth / Math.max(1, innerHeight);
  const fov = THREE.MathUtils.radToDeg(Math.atan(Math.min(Math.max(0.3, lerp(0.4, 0.533, 1) / aspect), 0.62))) * 2;

  /* camera follows along the pitch (x) axis, tracking the ball with a lead */
  const limit = lerp(12.5, 10.5, clamp(Math.abs(ballX) / T.halfLen, 0, 1));
  const u = clamp(lerp(ballX, p.x, 0.22) + clamp(vxm, -3.4, 3.4) + edge, -limit, limit);

  /* pack ahead → dolly out; near a goal → push in */
  let far = 0;
  for (const q of players) {
    if (q.role === 'keeper') continue;
    const t = Math.abs(q.x - u);
    if (t < 15) far = Math.max(far, t);
  }
  const near = clamp((Math.abs(ballX) - 8.5) / 5, 0, 1);
  const h = clamp((far - 8) * 0.42, 0, 2.6) * (1 - near * 0.8) - near * 2.3 - charge * charge * 1.5;

  const k = camSnap ? 1 : 1 - Math.exp(-dt * (charge > 0 ? 4.2 : 3.0));
  camSnap = false;

  cam.dolly += (h - cam.dolly) * k;
  cam.tilt += (clamp((ball.y - 2.6) * 0.5, 0, 2) - cam.tilt) * Math.min(1, 4 * dt);

  const dolly = cam.dolly;
  const xpos = 18.5 * 1.3 + dolly;         /* 24.05: behind the ball line on the long axis */
  const ypos = 5.7 * 1.7 + dolly * 0.22;   /* 9.69 */
  const zpos = clamp(ballZ, -4, 5) * 0.22 + cam.tilt;

  cam.x += (u + xpos - cam.x) * k;
  cam.y += (ypos - cam.y) * k;
  cam.z += (zpos - cam.z) * k;

  /* look 20 units down the pitch, slightly below the camera → same tilt as source */
  const lookDrop = 20 * Math.tan(0.176) + cam.tilt;
  const lookX = u, lookY = ypos - lookDrop, lookZ = zpos;
  cam.lookX += (lookX - cam.lookX) * k;
  cam.lookY += (lookY - cam.lookY) * k;
  cam.lookZ += (lookZ - cam.lookZ) * k;

  cam.fov += (fov - cam.fov) * k;

  camera.position.set(cam.x + Math.sin(game.time * 47) * 0.035, cam.y, cam.z + Math.cos(game.time * 53) * 0.03);
  camera.lookAt(cam.lookX, cam.lookY, cam.lookZ);
  camera.fov = cam.fov;
  camera.updateProjectionMatrix();
}

/* ---------------- procedural animation (from source locomotion) ---------------- */
function animatePose(p, dt) {
  const rig = p.rig;
  const b = rig.bones;
  const speed = Math.hypot(p.vx, p.vz);
  const sprintK = clamp(speed / CFG.player.speed, 0, 1);   // l
  const runK = clamp((speed - 5) / 2.1, 0, 1);             // u
  const moving = clamp(speed * dt / 0.15, 0, 1);           // c (ease into stride)
  const d = p.stride;
  const c = moving, l = sprintK, u = runK;
  const f = Math.cos(d * 6.283), fp = Math.cos((d - 0.07) * 6.283), fm = Math.cos((d * 2 - 0.28) * 6.283);
  const idle = 1 - c;
  const bob1 = Math.sin(game.time * 2.6 + p.id * 1.9);
  const bob2 = Math.sin(game.time * 1.1 + p.id * 2.3);
  const breathe = Math.sin(game.time * 7.5 + p.id * 1.3);
  const inPlay = game.phase === 'play' || game.phase === 'kickoff';
  const act = inPlay ? (p.role === 'keeper' ? 1 : 0.6) : 0;
  const isOwner = game.owner === p;

  // acceleration influence
  const ax = (p.vx - (p.pvx || 0)) / Math.max(dt, 0.001);
  const az = (p.vz - (p.pvz || 0)) / Math.max(dt, 0.001);
  p.pvx = p.vx; p.pvz = p.vz;
  const lat = (ax * -p.fz + az * p.fx) * 0.05;
  const fwd = (ax * p.fx + az * p.fz) * 0.05;

  // body core: lean forward with speed, counter-rotate with stride
  const lean = clamp(7 + 14 * u, 7, 21) * c * l + clamp(fwd * 0.42, -15, 13);
  const roll = clamp(lat, -17, 17);

  set(b.hips, [lean * 0.55 + idle * act * 20, 0, roll], c);
  set(b.hips, [lean * 0.55, 9 * f * c, roll]);
  b.hips.position.y = 0.82 - (idle * (0.012 + act * 0.16) + 0.006 * bob1 * (1 - act) + 0.008 * breathe + c * (0.035 * l + 0.03 * u));
  b.hips.position.z = -0.05 * idle * act;
  b.hips.position.x = bob2 * (0.012 + 0.03 * act) * idle;

  set(b.spine, [lean * 0.22 + idle * (3 * act + bob1 * 0.8), -9 * f * c, -bob2 * 0.016 - roll * 0.15]);
  set(b.chest, [lean * 0.22 - bob1 * 1.6 * idle - 4 * c, -13 * fp * c, -bob2 * 0.014 - 2.5 * Math.sin(d * 6.283) * c]);
  set(b.neck, [-lean * 0.25 - idle * act * 10, 4 * fp * c, -roll * 0.3]);
  set(b.head, [-lean * 0.2 + fm * 2 * c, 7 * fp * c, -roll * 0.3 + bob2 * 1.5 * idle]);

  // legs
  const swing = Math.sin(d * 6.283) * (0.4 + 0.35 * l + 0.12 * u);
  const thighAmp = clamp(40 + 20 * u, 40, 60) * Math.max(0.45, l) * c;
  const liftKnee = clamp(11 + 11 * u, 11, 22) * c;
  for (const side of [-1, 1]) {
    const s = side > 0 ? 'R' : 'L';
    const ph = side > 0 ? 0 : Math.PI;
    const sw = Math.sin(d * 6.283 + ph);
    const th = thighAmp * sw * c;
    const sh = liftKnee * Math.max(0, -sw) * c + 4;
    b['thigh' + s].rotation.set((-th) * RAD, 0, 0);
    b['shin' + s].rotation.set(sh * RAD, 0, 0);
    b['foot' + s].rotation.set((-sh * 0.35) * RAD, 0, 0);
  }

  // arms (counter swing)
  const armAmp = clamp(12 + 32 * l + 6 * u, 12, 44);
  for (const side of [-1, 1]) {
    const s = side > 0 ? 'R' : 'L';
    const sw = Math.sin(d * 6.283 + (side > 0 ? Math.PI : 0));
    const a = (3 + 14 * act + 1.5 * bob1) + (-7 - (armAmp * sw)) * c;
    b['arm' + s].rotation.set(-a * RAD, 0, (side * 0.18) * RAD);
    b['el' + s].rotation.set((18 + 38 * act + 2 * bob1 + (side > 0 ? 1 : -1) * 0) * RAD, 0, 0);
    b['ha' + s].rotation.set(0, (side > 0 ? 12 : -12) * fp * c * RAD, 0);
  }

  // kicker/keeper holds ball high
  if (p.role === 'keeper' && isOwner) {
    for (const s of ['R', 'L']) {
      b['arm' + s].rotation.x = 0.6;
      b['arm' + s].rotation.y = 0.17;
      b['el' + s].rotation.x = 1.32;
      b['ha' + s].rotation.y = 0;
    }
  }

  // slide
  if (p.state === 'slide') {
    rig.root.rotation.x = 0;
    b.hips.rotation.x = (-70) * RAD;
    b.hips.position.y = 0.55;
    b.thighL.rotation.x = 0.3; b.thighR.rotation.x = 0.2;
    b.shinL.rotation.x = 0.5; b.shinR.rotation.x = 0.45;
    b.armL.rotation.x = -0.5; b.armR.rotation.x = -0.5;
  } else if (p.state === 'stun') {
    b.hips.rotation.x = 25 * RAD;
    b.hips.position.y = 0.72;
  }

  // charging windup
  if (game.charging && isOwner) {
    const ch = game.charge;
    b.thighR.rotation.x = (-25 - 18 * ch) * RAD;
    b.shinR.rotation.x = (30 + 20 * ch) * RAD;
    b.armR.rotation.x = (25 - 10 * ch) * RAD;
    b.armL.rotation.x = (-30 - 10 * ch) * RAD;
  }
}

function set(bone, rot, blend = 1) {
  if (!bone) return;
  bone.rotation.x = lerp(bone.rotation.x, rot[0] * RAD, blend);
  bone.rotation.y = lerp(bone.rotation.y, rot[1] * RAD, blend);
  bone.rotation.z = lerp(bone.rotation.z, rot[2] * RAD, blend);
}

/* ---------------- per-frame visuals ---------------- */
function animateVisuals(dt) {
  ballMesh.position.set(ball.x, ball.y, ball.z);
  const bs = Math.hypot(ball.vx, ball.vz);
  ballMesh.rotation.x -= (bs / T.ballR) * dt * 0.9;
  ballMesh.rotation.z += (ball.vz / T.ballR) * dt * 0.35;
  ballShadow.position.set(ball.x, 0.018, ball.z);
  ballShadow.scale.setScalar(1 + ball.y * 0.55);
  ballShadow.material.opacity = clamp(0.38 - ball.y * 0.05, 0.05, 0.38);

  for (const p of players) {
    const r = p.rig.root;
    r.position.set(p.x, 0, p.z);
    r.rotation.y = Math.atan2(p.fx, p.fz);
    animatePose(p, dt);
  }

  if (game.charging) {
    UI.power.classList.add('on');
    UI.powerFill.style.width = `${(game.charge * 100).toFixed(0)}%`;
    UI.power.classList.toggle('super', game.gaya[0] >= 1 && game.charge >= 0.999);
  } else {
    UI.power.classList.remove('on');
  }

  const g = Math.round(game.gaya[0] * 100);
  UI.gaya.style.setProperty('--g', g + '%');
  UI.gaya.classList.toggle('full', g >= 100);
  UI.gayaNote.textContent = g >= 100 ? 'GAYA PENUH — tembak pol jadi SUPER' : (g > 0 ? `${g}%` : '');

  const s = Math.max(0, Math.ceil(game.clock));
  UI.clockText.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  UI.clock.classList.toggle('late', s <= 15);
}

function updateHud() {
  UI.s0.textContent = game.score[0];
  UI.s1.textContent = game.score[1];
}

/* ---------------- touch pad ---------------- */
function setupTouch() {
  const coarse = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
  if (!coarse) return;
  UI.touch.classList.remove('hidden');
  UI.touch.innerHTML = `
    <div id="stickZone"><div id="stick"><i></i><b></b><span>GERAK<small>jauh</small></span></div></div>
    <div id="tbtns">
      <button class="tb" data-k="trick"><span>GOCEK</span></button>
      <button class="tb" data-k="lob"><span>LAMBUNG</span></button>
      <button class="tb" data-k="pass"><span>OPER</span></button>
      <button class="tb big" data-k="action"><span>TEMBAK</span></button>
    </div>`;
  let stickId = null, sx = 0, sy = 0;
  const zone = document.getElementById('stickZone');
  const stick = document.getElementById('stick');
  const moveStick = (dx, dy) => { stick.style.transform = `translate(${dx * 42}px, ${dy * 42}px)`; };
  zone.addEventListener('pointerdown', (e) => {
    stickId = e.pointerId; zone.setPointerCapture(e.pointerId);
    const r = zone.getBoundingClientRect();
    sx = r.left + r.width / 2; sy = r.top + r.height / 2;
    audioInit();
  });
  zone.addEventListener('pointermove', (e) => {
    if (stickId !== e.pointerId) return;
    let dx = (e.clientX - sx) / 42, dy = (e.clientY - sy) / 42;
    const l = Math.hypot(dx, dy);
    if (l > 1) { dx /= l; dy /= l; }
    override = { ...(override || {}), mx: dx, mz: dy, sprint: l > 0.85 };
    moveStick(dx, dy);
  });
  const endStick = (e) => {
    if (stickId !== e.pointerId) return;
    stickId = null;
    if (override) { delete override.mx; delete override.mz; delete override.sprint; }
    moveStick(0, 0);
  };
  zone.addEventListener('pointerup', endStick);
  zone.addEventListener('pointercancel', endStick);
  for (const btn of UI.touch.querySelectorAll('.tb')) {
    const key = btn.dataset.k;
    const press = (e) => { e.preventDefault(); audioInit(); override = { ...(override || {}), [key]: true }; btn.classList.add('down'); };
    const release = () => { if (override) override[key] = false; btn.classList.remove('down'); };
    btn.addEventListener('pointerdown', press);
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('pointerleave', release);
  }
}

/* ---------------- wiring ---------------- */
$('play').addEventListener('click', startMatch);
$('resume').addEventListener('click', togglePause);
$('restart').addEventListener('click', startMatch);
$('again').addEventListener('click', startMatch);

/* ---------------- loop ---------------- */
let last = performance.now();
let acc = 0;
const STEP = 1 / 60;

function frame(now) {
  let dt = Math.min(0.05, (now - last) / 1000);
  last = now;

  if (game.phase === 'play' || game.phase === 'kickoff' || game.phase === 'goal') {
    acc += dt;
    let guard = 0;
    while (acc >= STEP && guard < 5) { simulate(STEP); acc -= STEP; guard++; }
    if (guard >= 5) acc = 0;
  } else acc = 0;

  updateCamera(dt);
  animateVisuals(dt);
  updateHud();

  if (game.bannerT > 0 && game.phase !== 'play') {
    game.bannerT -= dt;
    if (game.bannerT <= 0) UI.banner.classList.remove('show');
  }

  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

resize();
resetPositions(0);
setupTouch();
requestAnimationFrame(frame);

/* ---------------- test hook ---------------- */
window.__kick = {
  game, ball, players,
  start: startMatch,
  drive: (o) => { override = o; },
  clearDrive: () => { override = null; },
  step: (sec) => { const n = Math.round(sec * 60); for (let i = 0; i < n; i++) simulate(1 / 60); },
  snapCam: () => { camSnap = true; },
  state: () => ({
    phase: game.phase, clock: +game.clock.toFixed(2), score: [...game.score], gaya: game.gaya.map((x) => +x.toFixed(2)),
    owner: game.owner ? game.owner.id : null, controlled: game.controlledId, charge: +game.charge.toFixed(2),
    ball: { x: +ball.x.toFixed(2), y: +ball.y.toFixed(2), z: +ball.z.toFixed(2), vx: +ball.vx.toFixed(2), vz: +ball.vz.toFixed(2) },
    player: (() => { const p = controlled(); return { x: +p.x.toFixed(2), z: +p.z.toFixed(2), vx: +p.vx.toFixed(2), vz: +p.vz.toFixed(2), state: p.state }; })(),
  }),
};
