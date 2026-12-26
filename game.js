import * as THREE from 'three';

/* =====================================================================
   KICK KAMPUNG — sepak bola jalanan 3v3
   Gerakan & feel mengikuti tuning: akselerasi 42, lari 5.6/7.3,
   dribble 0.88, sliding 9.5 (0.4s), bola gravitasi 18 / bounce .6 /
   gesekan 3.2, tembak 13–23 dengan charge 0.7s.
   ===================================================================== */

const W = { halfLen: 15, roadHalf: 4, wall: 6, goalHalf: 1.7, goalHeight: 1.9, ballR: 0.2, backWall: 19 };
const R = {
  match: { seconds: 120, firstTo: 5 },
  player: { speed: 5.6, sprint: 7.3, aiSpeed: 5.3, accel: 42, dribbleSlow: 0.88, slideSpeed: 9.5, slideTime: 0.4, slideRecover: 0.35 },
  ball: { gravity: 18, bounce: 0.6, friction: 3.2, catchSpeed: 16 },
  kick: { passBase: 7.5, passPerMetre: 1.3, shotMin: 13, shotMax: 23, liftMin: 1.2, liftMax: 5.6, chargeTime: 0.7, superShot: 1.18, buffer: 0.5 },
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (dt, rate) => 1 - Math.exp(-dt * rate);
const dirOf = (team) => (team === 0 ? 1 : -1);

/* ---------------- DOM ---------------- */
const $ = (id) => document.getElementById(id);
const el = {
  canvas: $('scene'), hud: $('hud'), menu: $('menu'), pause: $('pause'), over: $('over'),
  s0: $('s0'), s1: $('s1'), clock: $('clockText'), gaya: $('gaya'), gayaFill: $('gayaFill'), gayaNote: $('gayaNote'),
  power: $('power'), powerFill: $('powerFill'), banner: $('banner'), touch: $('touch'),
  overTitle: $('overTitle'), overScore: $('overScore'), overLine: $('overLine'), overKicker: $('overKicker'),
  stickZone: $('stickZone'), stick: $('stick'),
};

/* ---------------- renderer ---------------- */
const QS = new URLSearchParams(location.search);
const LOWFX = QS.has('lowfx');

const renderer = new THREE.WebGLRenderer({ canvas: el.canvas, antialias: !LOWFX, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = !LOWFX;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xf0a273, 38, 110);

const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 300);
camera.position.set(-9, 5.5, 0);
camera.lookAt(3, 1, 0);

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

/* ---------------- sky, sun, lights ---------------- */
function buildSky() {
  const geo = new THREE.SphereGeometry(170, 32, 20);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      top: { value: new THREE.Color(0x1f3a72) },
      mid: { value: new THREE.Color(0xd8582b) },
      bot: { value: new THREE.Color(0xf7c48b) },
    },
    vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying vec3 vP; uniform vec3 top; uniform vec3 mid; uniform vec3 bot;
      void main(){
        float h = normalize(vP).y;
        vec3 c = mix(bot, mid, smoothstep(-0.03, 0.20, h));
        c = mix(c, top, smoothstep(0.12, 0.60, h));
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  scene.add(new THREE.Mesh(geo, mat));

  // low sun
  const sun = new THREE.Mesh(
    new THREE.SphereGeometry(7.5, 24, 16),
    new THREE.MeshBasicMaterial({ color: 0xffd48a, fog: false })
  );
  sun.position.set(-110, 20, -120);
  scene.add(sun);
  return sun;
}
buildSky();

scene.add(new THREE.HemisphereLight(0xffd6ae, 0x35283a, 1.15));
const sunLight = new THREE.DirectionalLight(0xffbd85, 2.3);
sunLight.position.set(-18, 16, 14);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(1024, 1024);
sunLight.shadow.camera.left = -24;
sunLight.shadow.camera.right = 24;
sunLight.shadow.camera.top = 20;
sunLight.shadow.camera.bottom = -20;
sunLight.shadow.camera.near = 1;
sunLight.shadow.camera.far = 80;
sunLight.shadow.bias = -0.0008;
scene.add(sunLight);
scene.add(sunLight.target);
sunLight.target.position.set(0, 0, 0);

/* ---------------- textures ---------------- */
function noiseTexture(base, spots, size = 256, count = 900, alpha = 0.08) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = base;
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < count; i++) {
    const r = 1 + Math.random() * 3;
    g.fillStyle = `rgba(${spots[0]},${spots[1]},${spots[2]},${alpha * (0.4 + Math.random())})`;
    g.beginPath();
    g.arc(Math.random() * size, Math.random() * size, r, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function ballTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#f2ede1';
  g.fillRect(0, 0, 128, 64);
  g.fillStyle = '#25202a';
  for (let i = 0; i < 8; i++) {
    const x = 8 + i * 16, y = i % 2 ? 20 : 44;
    g.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const px = x + Math.cos(a) * 6, py = y + Math.sin(a) * 6;
      k ? g.lineTo(px, py) : g.moveTo(px, py);
    }
    g.closePath(); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function netTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 64, 64);
  g.strokeStyle = 'rgba(250,242,224,.85)';
  g.lineWidth = 1.3;
  for (let i = 0; i <= 64; i += 8) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 64); g.stroke();
    g.beginPath(); g.moveTo(0, i); g.lineTo(64, i); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

const asphaltTex = noiseTexture('#45434c', [255, 240, 220], 256, 1400, 0.07);
asphaltTex.repeat.set(10, 3);
const dirtTex = noiseTexture('#8d6b46', [60, 40, 20], 256, 1600, 0.12);
dirtTex.repeat.set(12, 2);

/* ---------------- world ---------------- */
const world = new THREE.Group();
scene.add(world);

function mesh(geo, mat, x = 0, y = 0, z = 0, opts = {}) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  if (opts.rx) m.rotation.x = opts.rx;
  if (opts.ry) m.rotation.y = opts.ry;
  if (opts.rz) m.rotation.z = opts.rz;
  m.castShadow = opts.cast !== false;
  m.receiveShadow = opts.receive !== false;
  if (opts.parent) opts.parent.add(m);
  return m;
}

function buildPitch() {
  const road = mesh(new THREE.PlaneGeometry(34, 8.2), new THREE.MeshStandardMaterial({ map: asphaltTex, roughness: 0.96, color: 0xbcbcc4 }),
    -1, 0, 0, { rx: -Math.PI / 2, cast: false });
  world.add(road);

  for (const s of [-1, 1]) {
    const shoulder = mesh(new THREE.PlaneGeometry(34, 2.6), new THREE.MeshStandardMaterial({ map: dirtTex, roughness: 1, color: 0xcbb392 }),
      -1, -0.008, s * 5.3, { rx: -Math.PI / 2, cast: false });
    world.add(shoulder);
    // road edge strips
    mesh(new THREE.BoxGeometry(34, 0.06, 0.16), new THREE.MeshStandardMaterial({ color: 0xcdc6b4, roughness: 0.9 }), -1, 0.03, s * 4.12, { cast: false });
  }

  // dashed center line
  const dashMat = new THREE.MeshStandardMaterial({ color: 0xe6ddc4, roughness: 0.9 });
  for (let x = -16; x < 16; x += 2.2) {
    mesh(new THREE.PlaneGeometry(1.1, 0.16), dashMat, x, 0.012, 0, { rx: -Math.PI / 2, cast: false });
  }
  // center circle
  const ring = mesh(new THREE.RingGeometry(2.05, 2.2, 48), dashMat, 0, 0.014, 0, { rx: -Math.PI / 2, cast: false });
  ring.material = dashMat;
  // halfway line + touchlines (chalk)
  mesh(new THREE.PlaneGeometry(0.12, 7.9), dashMat, 0, 0.013, 0, { rx: -Math.PI / 2, cast: false });
  for (const s of [-1, 1]) {
    mesh(new THREE.PlaneGeometry(33.4, 0.13), dashMat, -1, 0.013, s * 3.92, { rx: -Math.PI / 2, cast: false });
  }
  // penalty boxes (chalk)
  for (const s of [-1, 1]) {
    const box = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.PlaneGeometry(4.2, 5.4)),
      new THREE.LineBasicMaterial({ color: 0xe6ddc4 })
    );
    box.rotation.x = -Math.PI / 2;
    box.position.set(s * (W.halfLen - 2.4), 0.02, 0);
    world.add(box);
  }

  // boundary walls
  const wallTex = noiseTexture('#9c8468', [70, 50, 30], 128, 500, 0.18);
  wallTex.repeat.set(10, 1);
  const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 1, color: 0xcab59a });
  for (const s of [-1, 1]) {
    mesh(new THREE.BoxGeometry(34.6, 0.85, 0.28), wallMat, -1, 0.425, s * 6.65);
    mesh(new THREE.BoxGeometry(34.6, 0.1, 0.4), new THREE.MeshStandardMaterial({ color: 0x6e5a44 }), -1, 0.9, s * 6.65);
  }

  // goals
  buildGoal(1);
  buildGoal(-1);

  // puddles (flat ellipses reflecting the sky a little)
  const puddleMat = new THREE.MeshStandardMaterial({ color: 0x6d7f9e, roughness: 0.18, metalness: 0.35, transparent: true, opacity: 0.55 });
  for (const [x, z, r] of [[-7.4, 1.6, 1.5], [5.6, -2.3, 1.15], [11.4, 2.6, 0.9], [-12.5, -1.2, 0.8]]) {
    const p = mesh(new THREE.CircleGeometry(r, 20), puddleMat, x, 0.016, z, { rx: -Math.PI / 2, cast: false });
    p.scale.set(1, 0.45, 1);
  }
}

function buildGoal(side) {
  const g = new THREE.Group();
  g.position.set(side * (W.halfLen + 0.05), 0, 0);
  world.add(g);
  const postMat = new THREE.MeshStandardMaterial({ color: 0xe8dcc0, roughness: 0.85 });
  const stripeMat = new THREE.MeshStandardMaterial({ color: 0xc8452c, roughness: 0.85 });
  const H = W.goalHeight, gh = W.goalHalf;

  for (const z of [-gh, gh]) {
    // striped bamboo post
    for (let i = 0; i < 6; i++) {
      mesh(new THREE.CylinderGeometry(0.055, 0.06, H / 6, 8),
        i % 2 ? stripeMat : postMat, 0, H / 6 * (i + 0.5), z, { parent: g });
    }
    // sandal "footing" at post base
    const sandal = mesh(new THREE.BoxGeometry(0.5, 0.06, 0.26), new THREE.MeshStandardMaterial({ color: side > 0 ? 0x2f6b3a : 0x2a4b8c, roughness: 0.8 }), 0, 0.05, z, { parent: g });
    sandal.rotation.y = 0.5;
  }
  // crossbar
  for (let i = 0; i < 6; i++) {
    mesh(new THREE.CylinderGeometry(0.05, 0.055, (gh * 2) / 6, 8), i % 2 ? stripeMat : postMat,
      new THREE.Euler(0, 0, 0) && 0, H, -gh + (gh * 2) / 6 * (i + 0.5), { parent: g, rx: Math.PI / 2 });
  }
  // net: back panel + two side panels + roof
  const netMat = new THREE.MeshBasicMaterial({ map: netTexture(), transparent: true, side: THREE.DoubleSide, opacity: 0.55, depthWrite: false });
  const netBack = mesh(new THREE.PlaneGeometry(gh * 2, H), netMat, -side * 0.75, H / 2, 0, { parent: g, cast: false });
  netBack.rotation.y = Math.PI / 2;
  for (const z of [-gh, gh]) {
    mesh(new THREE.PlaneGeometry(0.75, H), netMat, -side * 0.375, H / 2, z, { parent: g, cast: false });
  }
  const roof = mesh(new THREE.PlaneGeometry(0.75, gh * 2), netMat, -side * 0.375, H, 0, { parent: g, cast: false });
  roof.rotation.x = Math.PI / 2;
}

function buildHouse(x, z, w, h, d, color, roofColor, lit = true) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  world.add(g);
  mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: 0.95 }), 0, h / 2, 0, { parent: g });
  const roof = mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.78, 1.5, 4), new THREE.MeshStandardMaterial({ color: roofColor, roughness: 0.9 }),
    0, h + 0.75, 0, { parent: g });
  roof.rotation.y = Math.PI / 4;
  // windows facing the road
  const sideZ = z > 0 ? -1 : 1;
  const winMat = new THREE.MeshBasicMaterial({ color: lit ? 0xffcf7a : 0x2c2a35 });
  mesh(new THREE.PlaneGeometry(0.8, 0.9), winMat, -w * 0.22, h * 0.55, sideZ * (d / 2 + 0.02), { parent: g, cast: false });
  mesh(new THREE.PlaneGeometry(0.8, 0.9), winMat, w * 0.22, h * 0.55, sideZ * (d / 2 + 0.02), { parent: g, cast: false });
}

function buildWarung(x, z) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  world.add(g);
  const sideZ = z > 0 ? -1 : 1;
  mesh(new THREE.BoxGeometry(3.2, 2.3, 2.4), new THREE.MeshStandardMaterial({ color: 0xe8d8b8, roughness: 0.95 }), 0, 1.15, 0, { parent: g });
  // awning
  const awn = mesh(new THREE.PlaneGeometry(3.6, 1.9), new THREE.MeshStandardMaterial({ color: 0xd8652a, roughness: 0.9, side: THREE.DoubleSide }),
    0, 2.32, sideZ * 0.95, { parent: g, cast: false });
  awn.rotation.x = sideZ * 0.42;
  // sign
  const sign = mesh(new THREE.BoxGeometry(1.7, 0.42, 0.08), new THREE.MeshStandardMaterial({ color: 0x2f6b3a }), 0, 2.45, sideZ * 1.25, { parent: g });
  sign.rotation.y = 0;
  // counter
  mesh(new THREE.BoxGeometry(2.4, 0.55, 0.6), new THREE.MeshStandardMaterial({ color: 0x6d4b2f }), 0, 1.0, sideZ * 1.3, { parent: g });
}

function buildTree(x, z, scale = 1) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.scale.setScalar(scale);
  world.add(g);
  mesh(new THREE.CylinderGeometry(0.16, 0.24, 2.2, 7), new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: 1 }), 0, 1.1, 0, { parent: g });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x3e6a35, roughness: 0.95 });
  for (const [dx, dy, dz, r] of [[0, 2.5, 0, 1.1], [0.5, 2.1, 0.3, 0.75], [-0.5, 2.2, -0.2, 0.7], [0.1, 3.0, -0.1, 0.6]]) {
    const s = mesh(new THREE.IcosahedronGeometry(r, 0), leafMat, dx, dy, dz, { parent: g });
    s.scale.y = 0.85;
  }
}

function buildPalm(x, z, scale = 1) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.scale.setScalar(scale);
  world.add(g);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x7a5a3a, roughness: 1 });
  mesh(new THREE.CylinderGeometry(0.13, 0.22, 4.4, 6), trunkMat, 0, 2.2, 0, { parent: g, rz: 0.1 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x2f6a3c, roughness: 0.9, side: THREE.DoubleSide });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const leaf = mesh(new THREE.PlaneGeometry(2.2, 0.5), leafMat, Math.cos(a) * 1.05, 4.35, Math.sin(a) * 1.05,
      { parent: g, cast: true });
    leaf.rotation.y = -a;
    leaf.rotation.z = -0.45;
  }
}

function buildPole(x, z) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  world.add(g);
  mesh(new THREE.CylinderGeometry(0.1, 0.14, 7.4, 7), new THREE.MeshStandardMaterial({ color: 0x5b4a3c, roughness: 1 }), 0, 3.7, 0, { parent: g });
  mesh(new THREE.BoxGeometry(0.1, 0.1, 2.2), new THREE.MeshStandardMaterial({ color: 0x4c3e32 }), 0, 6.7, 0, { parent: g });
}

function buildWires() {
  const pts = [];
  for (let i = 0; i < 5; i++) {
    const x = -20 + i * 10;
    pts.push(new THREE.Vector3(x, 6.85, -7.6));
    pts.push(new THREE.Vector3(x, 6.85, 7.6));
  }
  const mat = new THREE.LineBasicMaterial({ color: 0x1f1a1c, transparent: true, opacity: 0.7 });
  for (const z of [-7.6, 7.6]) {
    for (const off of [0, 0.32]) {
      const curvePts = [];
      for (let i = 0; i < 5; i++) {
        const x0 = -20 + i * 10, x1 = x0 + 10;
        for (let k = 0; k <= 10; k++) {
          if (i > 0 && k === 0) continue;
          const t = k / 10;
          curvePts.push(new THREE.Vector3(lerp(x0, x1, t), 6.85 - off - Math.sin(t * Math.PI) * 0.55, z));
        }
      }
      const geo = new THREE.BufferGeometry().setFromPoints(curvePts);
      world.add(new THREE.Line(geo, mat));
    }
  }
}

function buildVan(x, z, ry = 0) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  world.add(g);
  const body = new THREE.MeshStandardMaterial({ color: 0xd7e3ea, roughness: 0.7 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x2a3a48, roughness: 0.25, metalness: 0.4 });
  const orange = new THREE.MeshStandardMaterial({ color: 0xd95f24, roughness: 0.7 });
  mesh(new THREE.BoxGeometry(4.2, 1.5, 1.8), body, 0, 1.0, 0, { parent: g });
  mesh(new THREE.BoxGeometry(4.05, 0.32, 1.82), orange, 0, 1.02, 0, { parent: g });
  mesh(new THREE.BoxGeometry(2.0, 0.5, 1.84), glass, 0.55, 1.48, 0, { parent: g });
  mesh(new THREE.BoxGeometry(0.2, 0.5, 1.7), glass, -1.75, 1.45, 0, { parent: g });
  for (const [wx, wz] of [[-1.35, 0.85], [-1.35, -0.85], [1.4, 0.85], [1.4, -0.85]]) {
    mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 12), new THREE.MeshStandardMaterial({ color: 0x1a181b, roughness: 0.9 }),
      wx, 0.34, wz, { parent: g, rx: Math.PI / 2 });
  }
}

function buildWorld() {
  buildPitch();

  // houses along both sides
  const palettes = [
    [0xe7cfa8, 0x9c3d2a], [0xd9b58a, 0x7a3324], [0xc7d3b5, 0x8a3a26], [0xe4c0a0, 0x5e2e23], [0xd8d0bd, 0x99402b],
  ];
  const xs = [-19, -15.5, -11.5, -4.6, 0.2, 5.4, 10.2, 14.6, 18.6];
  let i = 0;
  for (const s of [-1, 1]) {
    for (const x of xs) {
      if (Math.abs(x + 1) < 1.5) continue;
      const p = palettes[(i++) % palettes.length];
      if (x > -6 && x < 4) continue; // room for warung & tree gap
      buildHouse(x + (Math.random() - 0.5) * 0.8, s * (9.9 + Math.random() * 1.2), 3.0 + Math.random() * 0.9, 2.4 + Math.random() * 0.7, 2.8, p[0], p[1], Math.random() < 0.7);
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
  for (const x of [-20, -10, 0, 10, 20]) {
    buildPole(x, -7.9);
    buildPole(x, 7.9);
  }
  buildWires();
  buildVan(-8.2, 5.4, 0.04);
  buildVan(13.8, -5.5, Math.PI + 0.03);

  // distant backdrop strip of trees/houses silhouette
  for (let x = -34; x <= 34; x += 6.5) {
    buildTree(x + Math.random() * 2, 14 + Math.random() * 5, 1.5 + Math.random());
    buildTree(x + Math.random() * 2, -14 - Math.random() * 5, 1.5 + Math.random());
  }
}
buildWorld();

/* ---------------- ball ---------------- */
const ballMesh = new THREE.Mesh(
  new THREE.SphereGeometry(W.ballR, 24, 16),
  new THREE.MeshStandardMaterial({ map: ballTexture(), roughness: 0.55, metalness: 0.05 })
);
ballMesh.castShadow = true;
ballMesh.receiveShadow = false;
scene.add(ballMesh);
const ballShadow = new THREE.Mesh(
  new THREE.CircleGeometry(W.ballR * 1.15, 16),
  new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false })
);
ballShadow.rotation.x = -Math.PI / 2;
ballShadow.position.y = 0.018;
scene.add(ballShadow);

/* ---------------- players ---------------- */
const SKINS = [0xc98e62, 0xb57a4f, 0x8d5a38, 0xd9a074];
const HAIR = [0x1a1512, 0x2a1c14, 0x0f0e0e, 0x3a2a1a];
const KITS = [
  { shirt: 0xf3e8cd, trim: 0xe06a2c, shorts: 0xe06a2c, sock: 0xe06a2c },
  { shirt: 0x2a4b8c, trim: 0xf3e8cd, shorts: 0xf3e8cd, sock: 0x2a4b8c },
];

function makePlayerMesh(kit, skin, hair) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const shirtMat = new THREE.MeshStandardMaterial({ color: kit.shirt, roughness: 0.9 });
  const trimMat = new THREE.MeshStandardMaterial({ color: kit.trim, roughness: 0.9 });
  const shortMat = new THREE.MeshStandardMaterial({ color: kit.shorts, roughness: 0.9 });
  const sockMat = new THREE.MeshStandardMaterial({ color: kit.sock, roughness: 0.9 });
  const skinMat = new THREE.MeshStandardMaterial({ color: skin, roughness: 0.85 });
  const hairMat = new THREE.MeshStandardMaterial({ color: hair, roughness: 0.95 });
  const bootMat = new THREE.MeshStandardMaterial({ color: 0x22201e, roughness: 0.7 });

  // torso
  mesh(new THREE.BoxGeometry(0.46, 0.56, 0.26), shirtMat, 0, 1.14, 0, { parent: body });
  mesh(new THREE.BoxGeometry(0.48, 0.12, 0.28), trimMat, 0, 1.14, 0, { parent: body });
  // hips / shorts
  mesh(new THREE.BoxGeometry(0.42, 0.22, 0.28), shortMat, 0, 0.82, 0, { parent: body });
  // head
  const head = mesh(new THREE.SphereGeometry(0.165, 16, 12), skinMat, 0, 1.57, 0, { parent: body });
  head.scale.y = 1.08;
  const hairMesh = mesh(new THREE.SphereGeometry(0.17, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52), hairMat, 0, 1.6, -0.012, { parent: body });
  hairMesh.scale.set(1.02, 0.95, 1.02);
  // eyes (facing +z)
  for (const ex of [-0.06, 0.06]) {
    mesh(new THREE.SphereGeometry(0.017, 6, 6), new THREE.MeshBasicMaterial({ color: 0x1b120b }), ex, 1.59, 0.152, { parent: body, cast: false });
  }

  // arms
  const arms = [];
  for (const sx of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(sx * 0.3, 1.36, 0);
    body.add(arm);
    mesh(new THREE.BoxGeometry(0.12, 0.3, 0.13), shirtMat, 0, -0.14, 0, { parent: arm });
    mesh(new THREE.BoxGeometry(0.105, 0.28, 0.115), skinMat, 0, -0.42, 0, { parent: arm });
    arms.push(arm);
  }
  // legs
  const legs = [];
  for (const sx of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(sx * 0.125, 0.76, 0);
    body.add(leg);
    mesh(new THREE.BoxGeometry(0.155, 0.36, 0.17), skinMat, 0, -0.19, 0, { parent: leg });
    mesh(new THREE.BoxGeometry(0.15, 0.2, 0.16), sockMat, 0, -0.46, 0, { parent: leg });
    const boot = mesh(new THREE.BoxGeometry(0.17, 0.1, 0.27), bootMat, 0, -0.59, 0.045, { parent: leg });
    legs.push(leg);
  }
  body.position.y = 0.02;

  return { root, body, arms, legs, head };
}

function makePlayer(id, team, role, index) {
  const kit = KITS[team];
  const skin = SKINS[(id + team * 2) % SKINS.length];
  const hair = HAIR[(id * 3) % HAIR.length];
  const m = makePlayerMesh(kit, skin, hair);
  scene.add(m.root);
  const p = {
    id, team, role, index,
    x: 0, y: 0, z: 0, vx: 0, vz: 0, fx: dirOf(team), fz: 0,
    state: 'run', timer: 0, kickCd: 0, slideCd: 0, trickCd: 0, think: 0, shootCd: 0,
    move: 'none', moveT: 0, animPhase: Math.random() * 6, animSpeed: 0,
    homeZ: index === 0 ? -2.2 : 2.2,
    mesh: m,
  };
  return p;
}

let players = [];
for (let team = 0; team < 2; team++) {
  for (let i = 0; i < 3; i++) {
    players.push(makePlayer(team * 3 + i, team, i === 0 ? 'keeper' : 'field', i));
  }
}
const keeper = (team) => players[team * 3];
const fielders = (team) => players.filter((p) => p.team === team && p.role === 'field');

/* ---------------- game state ---------------- */
const ball = { x: 0, y: W.ballR, z: 0, vx: 0, vy: 0, vz: 0, spin: 0 };

const game = {
  phase: 'menu',   // menu | kickoff | play | goal | over | paused
  prevPhase: null,
  clock: R.match.seconds,
  time: 0,
  score: [0, 0],
  gaya: [0, 0],
  owner: null,
  controlledId: 1,
  kickoffTeam: 0,
  phaseTimer: 0,
  charging: false,
  charge: 0,
  bannerT: 0,
  pendingReceiver: null,
  lastTouch: 0,
};

function controlledPlayer() {
  return players.find((p) => p.id === game.controlledId) || fielders(0)[0];
}

function addGaya(team, amount) {
  game.gaya[team] = clamp(game.gaya[team] + amount, 0, 1);
}

/* ---------------- input ---------------- */
const input = { mx: 0, mz: 0, sprint: false, action: false, pass: false, lob: false, trick: false, pause: false, up: false, down: false, left: false, right: false };
let override = null;
const prevInput = { action: false, pass: false, lob: false, trick: false, pause: false };

const KEYMAP = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  ShiftLeft: 'sprint', ShiftRight: 'sprint', Space: 'action',
  KeyJ: 'pass', KeyK: 'lob', KeyL: 'trick', KeyP: 'pause', Escape: 'pause', Enter: 'enter',
};

window.addEventListener('keydown', (e) => {
  const k = KEYMAP[e.code];
  if (!k) return;
  if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'ArrowDown' || e.code === 'ArrowLeft' || e.code === 'ArrowRight') e.preventDefault();
  if (k === 'pause') { if (e.repeat) return; togglePause(); return; }
  if (k === 'enter') { if (game.phase === 'menu') startMatch(); else if (game.phase === 'over') startMatch(); return; }
  input[k] = true;
});
window.addEventListener('keyup', (e) => {
  const k = KEYMAP[e.code];
  if (!k) return;
  input[k] = false;
});
window.addEventListener('blur', () => {
  for (const k of Object.keys(input)) if (typeof input[k] === 'boolean') input[k] = false;
});

function readInput() {
  if (override) return convertOverride(override);
  const left = input.left ? 1 : 0, right = input.right ? 1 : 0, up = input.up ? 1 : 0, down = input.down ? 1 : 0;
  return {
    mx: right - left, mz: down - up,
    sprint: input.sprint, action: input.action, pass: input.pass, lob: input.lob, trick: input.trick,
  };
}
function convertOverride(o) {
  const left = o.left ? 1 : 0, right = o.right ? 1 : 0, up = o.up ? 1 : 0, down = o.down ? 1 : 0;
  return {
    mx: o.mx !== undefined ? o.mx : right - left,
    mz: o.mz !== undefined ? o.mz : down - up,
    sprint: !!o.sprint, action: !!o.action, pass: !!o.pass, lob: !!o.lob, trick: !!o.trick,
  };
}

/* ---------------- audio (tiny synth) ---------------- */
let actx = null, muted = false;
function audioInit() {
  if (actx) { if (actx.state === 'suspended') actx.resume(); return; }
  try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch { actx = null; }
}
function beep(freq, dur, type = 'triangle', vol = 0.07, slideTo = null) {
  if (!actx || muted) return;
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, actx.currentTime);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, actx.currentTime + dur);
  g.gain.setValueAtTime(vol, actx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + dur);
  o.connect(g); g.connect(actx.destination);
  o.start(); o.stop(actx.currentTime + dur + 0.02);
}
const sfx = {
  kick: (power = 1) => { beep(150 + power * 80, 0.11, 'triangle', 0.1, 60); },
  pass: () => beep(220, 0.07, 'triangle', 0.055, 150),
  whistle: () => { beep(1750, 0.18, 'square', 0.035); setTimeout(() => beep(1750, 0.22, 'square', 0.035), 220); },
  goal: () => { beep(392, 0.22, 'sawtooth', 0.06); setTimeout(() => beep(523, 0.22, 'sawtooth', 0.06), 170); setTimeout(() => beep(659, 0.4, 'sawtooth', 0.06), 340); },
  slide: () => beep(90, 0.22, 'sawtooth', 0.045, 45),
  trick: () => beep(520, 0.07, 'sine', 0.05, 720),
  tackle: () => beep(130, 0.1, 'square', 0.06, 70),
};
window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyM') muted = !muted;
});

/* ---------------- match flow ---------------- */
function resetPositions(kickoffTeam) {
  game.kickoffTeam = kickoffTeam;
  game.owner = null;
  game.pendingReceiver = null;
  game.charging = false;
  game.charge = 0;
  for (const p of players) {
    const d = dirOf(p.team);
    p.state = 'run'; p.timer = 0; p.kickCd = 0; p.slideCd = 0; p.trickCd = 0; p.shootCd = 0; p.think = 0;
    p.vx = 0; p.vz = 0; p.move = 'none'; p.moveT = 0;
    p.fx = d; p.fz = 0;
    if (p.role === 'keeper') { p.x = -d * (W.halfLen - 1.15); p.z = 0; }
    else {
      const f = fielders(p.team).indexOf(p);
      p.x = -d * (f === 0 ? 5.2 : 2.3);
      p.z = f === 0 ? -2.2 : 2.2;
    }
  }
  // kickoff taker
  const taker = fielders(kickoffTeam).find((p) => p.z > 0) || fielders(kickoffTeam)[0];
  taker.x = -dirOf(kickoffTeam) * 0.75; taker.z = 0.25;
  for (const p of fielders(kickoffTeam)) p.fx = dirOf(kickoffTeam);
  ball.x = 0; ball.y = W.ballR; ball.z = 0; ball.vx = ball.vy = ball.vz = 0;
  game.controlledId = kickoffTeam === 0 ? taker.id : fielders(0).sort((a, b) => Math.hypot(a.x - ball.x, a.z - ball.z) - Math.hypot(b.x - ball.x, b.z - ball.z))[0].id;
  giveBall(taker, { silent: true });
  // snap camera
  const c = controlledPlayer();
  camPos.set(c.x - 7.4, 4.35, c.z * 0.7);
  camLook.set(c.x + 3.1, 0.85, c.z * 0.7);
}

function startMatch() {
  audioInit();
  game.score = [0, 0];
  game.gaya = [0, 0];
  game.clock = R.match.seconds;
  game.time = 0;
  game.phase = 'kickoff';
  game.phaseTimer = 1.15;
  resetPositions(0);
  el.menu.classList.add('hidden');
  el.pause.classList.add('hidden');
  el.over.classList.add('hidden');
  el.hud.classList.remove('hidden');
  showBanner('MULAI', 0.9);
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
  game.phaseTimer = 1.7;
  game.owner = null;
  game.charging = false;
  game.charge = 0;
  showBanner(team === 0 ? 'GOL!' : 'KEMASUKAN!', 1.5);
  sfx.goal();
  updateHud();
  // make players stop
  for (const p of players) { p.vx *= 0.2; p.vz *= 0.2; }
  game.lastScorer = team;
}

function endMatch() {
  game.phase = 'over';
  for (const p of players) { p.vx = 0; p.vz = 0; }
  sfx.whistle();
  const [a, b] = game.score;
  let title, line, kicker;
  if (a > b) { title = 'MENANG!'; line = 'Kampung aman. Warga boleh pulang dengan senyum.'; kicker = 'peluit panjang'; }
  else if (a < b) { title = 'KALAH'; line = 'Belum rezeki. Gawang sandal tetangga masih rapat.'; kicker = 'peluit panjang'; }
  else { title = 'SERI'; line = 'Sama kuat. Tanggalkan sandal dulu, lanjut.'; kicker = 'peluit panjang'; }
  el.overTitle.textContent = title;
  el.overScore.textContent = `${a} — ${b}`;
  el.overLine.textContent = line;
  el.overKicker.textContent = kicker;
  el.over.classList.remove('hidden');
  el.hud.classList.add('hidden');
}

function togglePause() {
  if (game.phase === 'play' || game.phase === 'kickoff' || game.phase === 'goal') {
    game.prevPhase = game.phase;
    game.phase = 'paused';
    el.pause.classList.remove('hidden');
  } else if (game.phase === 'paused') {
    game.phase = game.prevPhase || 'play';
    el.pause.classList.add('hidden');
  }
}

function showBanner(text, dur) {
  el.banner.textContent = text;
  el.banner.classList.add('show');
  game.bannerT = dur;
}

/* ---------------- gameplay helpers ---------------- */
function dist2D(a, b) { return Math.hypot(a.x - b.x, a.z - b.z); }

function pickMate(p, preferZ = 0) {
  const d = dirOf(p.team);
  let best = null, bestScore = -1e9;
  for (const q of players) {
    if (q.team !== p.team || q === p || q.role === 'keeper') continue;
    const dx = (q.x - p.x) * d;
    const dz = q.z - p.z;
    const dist = Math.hypot(dx, dz) + 0.01;
    let score = dx * 0.8 - dist * 0.16;
    if (preferZ !== 0) score += q.z * preferZ * 0.5;
    // lane check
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

function shootBall(p, charge, aimZ, opts = {}) {
  const b = ball, d = dirOf(p.team);
  const gx = d * W.halfLen;
  let tz = clamp(aimZ, -W.goalHalf + 0.3, W.goalHalf - 0.3);
  // aim assist toward the goal mouth for humans, tiny error for AI
  const err = opts.error || 0;
  tz = clamp(tz + err, -W.goalHalf + 0.2, W.goalHalf - 0.2);
  let dx = gx - b.x, dz = tz - b.z;
  const dd = Math.hypot(dx, dz) || 1;
  let speed = lerp(R.kick.shotMin, R.kick.shotMax, charge) * (opts.super ? R.kick.superShot : 1) * (opts.speedMul || 1);
  b.vx = (dx / dd) * speed;
  b.vz = (dz / dd) * speed;
  b.vy = lerp(R.kick.liftMin, R.kick.liftMax, charge) * (opts.liftMul || 1) + (opts.extraLift || 0);
  b.y = Math.max(b.y, 0.22);
  b.spin = opts.spin || 0;
  game.owner = null;
  game.pendingReceiver = null;
  p.kickCd = 0.32;
  p.lastKick = 'shot';
  sfx.kick(charge);
  // squash/stretch & dust could go here
}

function passBall(p, lob, mate) {
  const b = ball;
  if (!mate) mate = pickMate(p, 0);
  if (!mate) { shootBall(p, 0.4, 0, { speedMul: 0.8 }); return; }
  let tx = mate.x + mate.vx * 0.35, tz = mate.z + mate.vz * 0.35;
  if (lob) {
    const d = Math.hypot(tx - b.x, tz - b.z);
    const t = clamp(0.62 + d * 0.045, 0.78, 1.25);
    b.vx = ((tx - b.x) / t) * 1.05;
    b.vz = ((tz - b.z) / t) * 1.05;
    b.vy = (1.5 - b.y) / t + 0.5 * R.ball.gravity * t;
    b.y = Math.max(b.y, 0.25);
  } else {
    const dx = tx - b.x, dz = tz - b.z, d = Math.hypot(dx, dz) || 1;
    const sp = R.kick.passBase + R.kick.passPerMetre * d;
    b.vx = (dx / d) * sp;
    b.vz = (dz / d) * sp;
    b.vy = 0.55;
  }
  game.owner = null;
  game.pendingReceiver = mate;
  p.kickCd = 0.3;
  p.lastKick = 'pass';
  sfx.pass();
}

function giveBall(p, opts = {}) {
  if (game.pendingReceiver === p && game.owner === null) {
    if (!opts.silent) addGaya(p.team, 0.035);
    game.pendingReceiver = null;
  }
  game.owner = p;
  game.lastTouch = p.team;
  p.kickCd = Math.max(p.kickCd, 0.14);
  if (p.team === 0) {
    game.controlledId = p.id;
    if (p.role === 'keeper') { /* keeper controlled too */ }
  }
  if (p.role === 'keeper') {
    p.hold = 0.9 + Math.random() * 0.3;
  }
}

function slide(p, dx, dz) {
  if (p.slideCd > 0 || p.state !== 'run' || p.timer > 0) return;
  let l = Math.hypot(dx, dz);
  if (l < 0.15) { dx = p.fx; dz = p.fz; l = 1; }
  p.state = 'slide';
  p.timer = R.player.slideTime;
  p.slideCd = 1.0;
  p.fx = dx / l; p.fz = dz / l;
  p.vx = p.fx * R.player.slideSpeed;
  p.vz = p.fz * R.player.slideSpeed;
  sfx.slide();
}

function doTrick(p) {
  if (p.trickCd > 0 || p.state !== 'run') return;
  const side = (input.mz < 0 || input.mz > 0 ? (input.mz > 0 ? 1 : -1) : (Math.random() < 0.5 ? 1 : -1));
  const px = -p.fz * side, pz = p.fx * side;
  p.vx += px * 4.4;
  p.vz += pz * 4.4;
  p.trickCd = 0.65;
  p.fx = p.fx * 0.4 + px * 0.6;
  p.fz = p.fz * 0.4 + pz * 0.6;
  const fl = Math.hypot(p.fx, p.fz) || 1;
  p.fx /= fl; p.fz /= fl;
  addGaya(p.team, 0.09);
  if (game.owner === p) { ball.vx += px * 2.2; ball.vz += pz * 2.2; }
  sfx.trick();
}

/* ---------------- human ---------------- */
function updateHuman(dt) {
  const p = controlledPlayer();
  if (!p) return;
  const inp = readInput();
  const edge = {
    action: inp.action && !prevInput.action,
    pass: inp.pass && !prevInput.pass,
    lob: inp.lob && !prevInput.lob,
    trick: inp.trick && !prevInput.trick,
  };
  const ownerIsP = game.owner === p;

  if (edge.trick) doTrick(p);

  if (edge.pass) {
    if (ownerIsP) passBall(p, false, pickMate(p, inp.mz));
    else {
      // switch to the other fielder / nearest to ball
      const mates = fielders(0).filter((q) => q !== p);
      mates.sort((a, b) => Math.hypot(a.x - ball.x, a.z - ball.z) - Math.hypot(b.x - ball.x, b.z - ball.z));
      const target = mates[0] || players[0];
      if (target && target.kickCd <= 0) game.controlledId = target.id;
    }
  }
  if (edge.lob) {
    if (ownerIsP) passBall(p, true, pickMate(p, inp.mz));
  }

  if (ownerIsP) {
    if (inp.action) {
      if (!game.charging) { game.aimDir = 0; }
      game.charging = true;
      game.charge = Math.min(1, game.charge + dt / R.kick.chargeTime);
      if (inp.mz < 0) game.aimDir = -1;
      else if (inp.mz > 0) game.aimDir = 1;
    }
    if (game.charging && !inp.action) {
      const full = game.charge >= 0.999;
      const superShot = full && game.gaya[0] >= 1;
      if (superShot) game.gaya[0] = 0;
      const aimZ = game.aimDir * (W.goalHalf - 0.42) * 0.9;
      shootBall(p, game.charge, aimZ, { super: superShot });
      game.charging = false;
      game.charge = 0;
      if (superShot) showBanner('SUPER!', 0.7);
      return;
    }
  } else {
    if (game.charging) { game.charging = false; game.charge = 0; }
    if (edge.action) {
      const d = dist2D(p, ball);
      if (!game.owner && ball.y > 0.85 && d < 1.5 && ball.vy > -2) {
        // volley / bicycle
        const ddir = dirOf(p.team);
        let aimZ = p.z * 0.4 * -1;
        shootBall(p, 0.75, aimZ, { speedMul: 1.25, liftMul: 0.9, extraLift: 1.5 });
        p.fx = ddir; p.fz = 0;
        showBanner('AKROBAT!', 0.5);
      } else {
        slide(p, inp.mx || p.fx, inp.mz || 0);
      }
    }
  }

  // movement
  let speed = inp.sprint ? R.player.sprint : R.player.speed;
  if (game.charging) speed *= 0.8;
  movePlayer(p, inp.mx, inp.mz, speed, dt);
}

/* ---------------- movement ---------------- */
function movePlayer(p, mx, mz, speed, dt) {
  const len = Math.hypot(mx, mz);

  if (p.state === 'slide') {
    p.timer -= dt;
    p.x += p.vx * dt;
    p.z += p.vz * dt;
    p.slideCd = Math.max(p.slideCd, 0);
    clampPlayer(p);
    if (p.timer <= 0) {
      p.state = 'recover';
      p.timer = R.player.slideRecover;
      p.vx *= 0.35; p.vz *= 0.35;
    }
    return;
  }
  if (p.state === 'recover' || p.state === 'stun') {
    p.timer -= dt;
    if (p.timer <= 0) p.state = 'run';
    // can steer a bit during recovery but slower
    speed *= 0.55;
  }
  if (p.slideCd > 0) p.slideCd -= dt;
  if (p.kickCd > 0) p.kickCd -= dt;
  if (p.trickCd > 0) p.trickCd -= dt;

  const isOwner = game.owner === p;
  let sp = speed;
  if (isOwner) sp *= R.player.dribbleSlow;

  const tx = len > 0.01 ? (mx / len) * sp : 0;
  const tz = len > 0.01 ? (mz / len) * sp : 0;
  let dvx = tx - p.vx, dvz = tz - p.vz;
  const dv = Math.hypot(dvx, dvz);
  const maxDv = R.player.accel * dt;
  if (dv > maxDv) { dvx *= maxDv / dv; dvz *= maxDv / dv; }
  p.vx += dvx;
  p.vz += dvz;

  p.x += p.vx * dt;
  p.z += p.vz * dt;
  clampPlayer(p);

  // facing
  let wantX = mx, wantZ = mz;
  if (len < 0.05) {
    // face ball when idle
    const bx = ball.x - p.x, bz = ball.z - p.z, bl = Math.hypot(bx, bz);
    if (bl > 0.4) { wantX = bx; wantZ = bz; }
    else { wantX = dirOf(p.team); wantZ = 0; }
  }
  const wl = Math.hypot(wantX, wantZ) || 1;
  wantX /= wl; wantZ /= wl;
  const k = Math.min(1, 14 * dt);
  p.fx += (wantX - p.fx) * k;
  p.fz += (wantZ - p.fz) * k;
  const fl = Math.hypot(p.fx, p.fz) || 1;
  p.fx /= fl; p.fz /= fl;

  // animation phase
  const spd = Math.hypot(p.vx, p.vz);
  p.animSpeed += (spd - p.animSpeed) * Math.min(1, 8 * dt);
  p.animPhase += dt * (4 + p.animSpeed * 2.1);
}

function clampPlayer(p) {
  p.x = clamp(p.x, -(W.halfLen + 1.0), W.halfLen + 1.0);
  p.z = clamp(p.z, -(W.wall - 0.45), W.wall - 0.45);
}

/* ---------------- ball ---------------- */
function updateBall(dt) {
  const b = ball;
  if (game.owner) {
    const p = game.owner;
    const off = p.role === 'keeper' ? 0.3 : 0.62;
    const k = Math.min(1, 20 * dt);
    const targetY = p.role === 'keeper' ? 0.95 : W.ballR;
    b.x += (p.x + p.fx * off - b.x) * k + p.vx * dt * (1 - k);
    b.z += (p.z + p.fz * off - b.z) * k + p.vz * dt * (1 - k);
    b.y += (targetY - b.y) * k;
    b.vx = p.vx; b.vz = p.vz; b.vy = 0;
    b.spin = 0;
  } else {
    b.vy -= R.ball.gravity * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;

    if (b.y <= W.ballR) {
      b.y = W.ballR;
      if (b.vy < -1.1) {
        b.vy = -b.vy * R.ball.bounce;
        sfx.kick(0.2);
      } else {
        b.vy = 0;
      }
      const f = Math.exp(-R.ball.friction * dt);
      b.vx *= f; b.vz *= f;
      if (Math.hypot(b.vx, b.vz) < 0.22) { b.vx = 0; b.vz = 0; }
    }
    // touchline "wall" at z = ±wall
    const zlim = W.wall - W.ballR;
    if (b.z > zlim) { b.z = zlim; b.vz = -Math.abs(b.vz) * 0.6; }
    if (b.z < -zlim) { b.z = -zlim; b.vz = Math.abs(b.vz) * 0.6; }
    // back walls
    const xlim = W.backWall - W.ballR;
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
        if (p.role !== 'keeper' && sp > R.ball.catchSpeed) continue;
        if (d < bestD) { bestD = d; best = p; }
      }
    }
    if (best) giveBall(best);
  }

  // slide tackles against a dribbler
  if (game.phase === 'play' && game.owner) {
    for (const p of players) {
      if (p.state !== 'slide' || p.team === game.owner.team) continue;
      if (Math.hypot(b.x - p.x, b.z - p.z) < 0.95) {
        const victim = game.owner;
        game.owner = null;
        b.vx = p.vx * 0.8 + (Math.random() - 0.5) * 2;
        b.vz = p.vz * 0.8 + (Math.random() - 0.5) * 2;
        b.vy = 1.6;
        victim.state = 'stun';
        victim.timer = 0.45;
        victim.kickCd = 0.5;
        p.kickCd = 0.35;
        addGaya(p.team, 0.07);
        sfx.tackle();
        break;
      }
    }
  }

  // goal check
  if (game.phase === 'play') {
    if (b.x > W.halfLen - 0.02 && Math.abs(b.z) < W.goalHalf && b.y < W.goalHeight) scoreGoal(0);
    else if (b.x < -W.halfLen + 0.02 && Math.abs(b.z) < W.goalHalf && b.y < W.goalHeight) scoreGoal(1);
  }
}

function ballPickups() {} // (handled in updateBall)

/* ---------------- AI ---------------- */
function nearestToBall(team, filter) {
  let best = null, bd = 1e9;
  for (const p of fielders(team)) {
    if (filter && !filter(p)) continue;
    const d = Math.hypot(ball.x - p.x, ball.z - p.z);
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}

function aiShoot(p, charge, error = 0) {
  const side = Math.random() < 0.5 ? -1 : 1;
  const aim = clamp(side * (0.4 + Math.random() * 0.9) + error, -W.goalHalf + 0.3, W.goalHalf - 0.3);
  const superShot = charge >= 0.999 && game.gaya[p.team] >= 1;
  if (superShot) game.gaya[p.team] = 0;
  shootBall(p, charge, aim, {
    super: superShot,
    error: (Math.random() - 0.5) * 0.9 * (p.team === 1 ? 1 : 0.5),
  });
  p.shootCd = 1.2;
}

function updateKeeper(p, dt) {
  const d = dirOf(p.team); // attacking dir
  const ownX = -d * (W.halfLen - 1.05);
  let targetX = ownX;
  let targetZ = clamp(ball.z * 0.55, -(W.goalHalf - 0.35), W.goalHalf - 0.35);

  if (game.owner === p) {
    // keeper holds the ball: step out a little and distribute
    p.hold -= dt;
    targetX = ownX + -d * 0.4;
    targetZ = clamp(ball.z * 0.3, -1.2, 1.2);
    if (p.hold <= 0 && game.phase === 'play') {
      // throw to a mate upfield or big clearance
      const mate = pickMate(p, 0);
      if (mate && Math.random() < 0.75) passBall(p, true, mate);
      else shootBall(p, 0.5, 0, { speedMul: 1.05, extraLift: 3.2 });
    }
  } else if (!game.owner || game.owner.team !== p.team) {
    // read the shot after a short reaction beat
    const towardOwn = ball.vx * -d > 3.5;
    if (towardOwn && !game.owner) {
      if (p.reacting === undefined || p.reacting <= 0 && !p.wasToward) p.reacting = 0.15;
      p.wasToward = true;
      if (p.reacting > 0) p.reacting -= dt;
      else {
        const t = (ownX - ball.x) / (ball.vx || 0.001);
        if (t > 0 && t < 1.4) {
          const predZ = ball.z + ball.vz * t;
          targetZ = clamp(predZ, -(W.goalHalf + 0.1), W.goalHalf + 0.1);
        }
      }
    } else {
      p.wasToward = false;
      p.reacting = 0;
    }
    // rush out only for a slow, loose ball
    const dToBall = Math.hypot(ball.x - p.x, ball.z - p.z);
    const bSpeed = Math.hypot(ball.vx, ball.vz);
    if (!game.owner && bSpeed < 5.5 && Math.abs(ball.x - ownX) < 4.5 && dToBall < 4.2) {
      targetX = ball.x;
      targetZ = clamp(ball.z, -3, 3);
    } else if (game.owner && game.owner.team !== p.team) {
      const threat = Math.abs(game.owner.x - ownX) < 8 ? 1 : 0;
      targetX = ownX + threat * -d * 1.6 * clamp(1 - Math.abs(game.owner.x - ownX) / 8, 0, 1);
      targetZ = clamp(ball.z * 0.75, -(W.goalHalf + 0.15), W.goalHalf + 0.15);
    }
  }

  let mx = targetX - p.x, mz = targetZ - p.z;
  const dist = Math.hypot(mx, mz);
  const sp = game.owner === p ? 3.2 : (dist > 0.6 ? 5.9 : Math.min(5.9, dist * 6));
  p.dbg = [targetX, targetZ, sp];
  if (dist < 0.05) { mx = 0; mz = 0; }
  movePlayer(p, mx, mz, sp, dt);
}

function updateFieldAI(p, dt) {
  const d = dirOf(p.team);
  const ownGoalX = -d * W.halfLen;
  const myTeamHasBall = game.owner && game.owner.team === p.team;
  const chaser = nearestToBall(p.team);
  let mx = 0, mz = 0;
  let speed = R.player.aiSpeed * (p.team === 1 ? 0.98 : 1.0);
  let sprint = false;

  if (game.owner === p) {
    // dribble toward goal
    const distGoal = Math.hypot(d * W.halfLen - p.x, p.z);
    let tz = clamp(p.z * 0.5, -2.2, 2.2);
    // avoid nearest opponent by veering
    let nearest = null, nd = 99;
    for (const o of players) {
      if (o.team === p.team) continue;
      const od = Math.hypot(o.x - p.x, o.z - p.z);
      if (od < nd) { nd = od; nearest = o; }
    }
    if (nearest && nd < 2.6) {
      const sideZ = p.z >= nearest.z ? 1 : -1;
      tz = clamp(p.z + sideZ * 1.8, -4.4, 4.4);
    }
    mx = d * W.halfLen - p.x;
    mz = tz - p.z;

    p.shootCd -= dt;
    if (distGoal < 10.5 && p.shootCd <= 0) {
      aiShoot(p, clamp(0.45 + Math.random() * 0.5, 0, 1));
    } else if (nd < 1.25 && Math.random() < 0.035) {
      const mate = pickMate(p, 0);
      if (mate) passBall(p, Math.random() < 0.2, mate);
    } else if (distGoal > 13) {
      sprint = Math.random() < 0.6;
    }
  } else if (myTeamHasBall) {
    // support the carrier
    const side = p.homeZ > 0 ? 1 : -1;
    let tx = clamp(game.owner.x + d * 5.2, -W.halfLen + 1.5, W.halfLen - 1.5);
    let tz = clamp(p.homeZ * 0.6 + side * 1.2 + ball.z * 0.2, -4.4, 4.4);
    mx = tx - p.x;
    mz = tz - p.z;
  } else if (!game.owner) {
    if (chaser === p) {
      mx = ball.x + ball.vx * 0.22 - p.x;
      mz = ball.z + ball.vz * 0.22 - p.z;
    } else {
      let tx = clamp(ball.x * 0.35 + ownGoalX * 0.65, -W.halfLen + 2, W.halfLen - 2);
      let tz = clamp(p.homeZ * 0.9 + ball.z * 0.15, -4.2, 4.2);
      mx = tx - p.x;
      mz = tz - p.z;
    }
  } else {
    // defending
    if (chaser === p) {
      mx = game.owner.x + game.owner.vx * 0.18 - p.x;
      mz = game.owner.z + game.owner.vz * 0.18 - p.z;
      const dd = Math.hypot(mx, mz);
      if (dd < 1.15 && dd > 0.6 && p.slideCd <= 0 && Math.random() < 0.02) {
        slide(p, game.owner.x - p.x, game.owner.z - p.z);
      }
      if (dd < 5) sprint = true;
    } else {
      let tx = ownGoalX + d * 3.4;
      let tz = clamp(ball.z * 0.45, -2.6, 2.6);
      mx = tx - p.x;
      mz = tz - p.z;
    }
  }

  if (sprint) speed = R.player.sprint * 0.86;
  movePlayer(p, mx, mz, speed, dt);
}

/* ---------------- simulation step ---------------- */
function separate() {
  for (let i = 0; i < players.length; i++) {
    for (let j = i + 1; j < players.length; j++) {
      const a = players[i], b = players[j];
      let dx = b.x - a.x, dz = b.z - a.z;
      let d = Math.hypot(dx, dz);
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
    // idle animation only
    for (const p of players) { p.animSpeed += (0 - p.animSpeed) * Math.min(1, 8 * dt); }
    if (game.phaseTimer <= 0) game.phase = 'play';
    return;
  }
  if (game.phase === 'goal') {
    game.phaseTimer -= dt;
    for (const p of players) {
      p.animSpeed += (0 - p.animSpeed) * Math.min(1, 8 * dt);
    }
    if (game.phaseTimer <= 0) {
      if (Math.max(...game.score) >= R.match.firstTo || game.clock <= 0) endMatch();
      else kickoff(1 - game.lastScorer);
    }
    return;
  }
  if (game.phase !== 'play') return;

  // clock
  game.clock -= dt;
  if (game.clock <= 0) { game.clock = 0; endMatch(); return; }

  // human
  updateHuman(dt);

  // AI: keeper + fielders (skip controlled player on team 0; keepers always AI unless user controlled keeper with ball)
  for (const p of players) {
    if (p === controlledPlayer()) continue;
    if (p.role === 'keeper') updateKeeper(p, dt);
    else updateFieldAI(p, dt);
  }
  // if the user controls a keeper, run keeper AI only while not controlling
  const cp = controlledPlayer();
  if (cp.role === 'keeper') {
    // controllable keeper: handled by updateHuman movement; but if user has no input and ball far, hold position
  }

  updateBall(dt);
  separate();

  // face & bounds already handled
  // charging indicator
  if (game.charging) {
    const p = controlledPlayer();
    if (game.owner !== p) { game.charging = false; game.charge = 0; }
  }

  prevInput.action = readInput().action;
  prevInput.pass = readInput().pass;
  prevInput.lob = readInput().lob;
  prevInput.trick = readInput().trick;

  // banner timer
  if (game.bannerT > 0) {
    game.bannerT -= dt;
    if (game.bannerT <= 0) el.banner.classList.remove('show');
  }
}

/* ---------------- visuals per frame ---------------- */
const camPos = new THREE.Vector3(-8.6, 5.1, 0);
const camLook = new THREE.Vector3(3.6, 0.9, 0);
let camInit = false;

function updateCamera(dt) {
  const p = controlledPlayer();
  if (!p) return;
  const tz = p.z * 0.7 + ball.z * 0.2;
  const tx = p.x - 7.4, ty = 4.35, lx = p.x + 3.1, ly = 0.85;
  const k = camInit ? smooth(dt, 4.5) : 1;
  camInit = true;
  camPos.x += (tx - camPos.x) * k;
  camPos.y += (ty - camPos.y) * k;
  camPos.z += (tz - camPos.z) * k;
  camLook.x += (lx - camLook.x) * k;
  camLook.y += (ly - camLook.y) * k;
  camLook.z += (tz - camLook.z) * k;
  // subtle shake when charging near full
  camera.position.copy(camPos);
  camera.lookAt(camLook);
  camera.fov = 36;
  camera.updateProjectionMatrix();
}

function animate(dt) {
  // ball visual
  ballMesh.position.set(ball.x, ball.y, ball.z);
  ballMesh.rotation.x -= (Math.hypot(ball.vx, ball.vz) / W.ballR) * dt * 0.9;
  ballMesh.rotation.z += (ball.vz / W.ballR) * dt * 0.35;
  if (game.owner) ballMesh.rotation.y += (game.owner.vx) * dt * 1.5;
  const bh = Math.max(0, ball.y);
  ballShadow.position.set(ball.x, 0.018, ball.z);
  ballShadow.scale.setScalar(1 + bh * 0.55);
  ballShadow.material.opacity = clamp(0.38 - bh * 0.05, 0.05, 0.38);

  // players
  for (const p of players) {
    const m = p.mesh;
    m.root.position.set(p.x, 0, p.z);
    const ang = Math.atan2(p.fx, p.fz);
    m.root.rotation.y = ang;

    if (p.state === 'slide') {
      m.body.rotation.x = -1.15;
      m.body.position.y = 0.22;
      m.root.position.y = 0.06;
      m.arms[0].rotation.x = -1.6;
      m.arms[1].rotation.x = -1.6;
      m.legs[0].rotation.x = 0.3;
      m.legs[1].rotation.x = 0.15;
    } else if (p.state === 'stun') {
      m.body.rotation.x = 0.35;
      m.body.position.y = -0.08;
      m.root.position.y = 0;
      m.arms[0].rotation.x = 0.4; m.arms[1].rotation.x = 0.4;
      m.legs[0].rotation.x = 0; m.legs[1].rotation.x = 0;
    } else {
      m.body.rotation.x += (0 - m.body.rotation.x) * Math.min(1, 10 * dt);
      m.body.position.y += (0.02 - m.body.position.y) * Math.min(1, 10 * dt);
      m.root.position.y = 0;
      const run = clamp(p.animSpeed / 5.0, 0, 1.25);
      const sw = Math.sin(p.animPhase * 2.2) * 0.85 * Math.min(1, run);
      m.legs[0].rotation.x = sw;
      m.legs[1].rotation.x = -sw;
      m.arms[0].rotation.x = -sw * 0.75;
      m.arms[1].rotation.x = sw * 0.75;
      // slight lean into the run
      m.body.rotation.z = 0;
      m.body.rotation.x += (clamp(-p.animSpeed * 0.012, -0.1, 0) - m.body.rotation.x) * 0.3;
      // idle bob
      m.root.position.y = Math.sin(game.time * 2 + p.id) * 0.012 * (1 - run);
    }

    // keeper holding ball: arms up
    if (p.role === 'keeper' && game.owner === p) {
      m.arms[0].rotation.x = -1.9; m.arms[1].rotation.x = -1.9;
    }

    m.root.visible = true;
  }

  // HUD power bar
  if (game.charging) {
    el.power.classList.add('on');
    el.powerFill.style.width = `${(game.charge * 100).toFixed(0)}%`;
    el.power.classList.toggle('super', game.gaya[0] >= 1 && game.charge >= 0.999);
  } else {
    el.power.classList.remove('on');
  }

  // HUD gaya
  const g = Math.round(game.gaya[0] * 100);
  el.gayaFill.style.width = `${g}%`;
  el.gaya.classList.toggle('full', g >= 100);
  el.gayaNote.textContent = g >= 100 ? 'GAYA PENUH — tembak pol jadi SUPER' : (g > 0 ? `${g}%` : '');

  // clock
  const s = Math.max(0, Math.ceil(game.clock));
  el.clock.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function updateHud() {
  el.s0.textContent = game.score[0];
  el.s1.textContent = game.score[1];
}

/* ---------------- touch controls ---------------- */
function setupTouch() {
  if (!matchMedia('(pointer: coarse)').matches && !('ontouchstart' in window)) return;
  document.body.classList.add('touch');
  el.touch.classList.remove('hidden');

  let stickId = null, sx = 0, sy = 0;
  const zone = el.stickZone;
  const setStick = (dx, dy) => {
    const r = 40;
    el.stick.style.transform = `translate(${dx * r}px, ${dy * r}px)`;
  };
  zone.addEventListener('pointerdown', (e) => {
    stickId = e.pointerId;
    zone.setPointerCapture(e.pointerId);
    const r = zone.getBoundingClientRect();
    sx = r.left + r.width / 2; sy = r.top + r.height / 2;
    audioInit();
  });
  zone.addEventListener('pointermove', (e) => {
    if (stickId !== e.pointerId) return;
    let dx = (e.clientX - sx) / 40, dy = (e.clientY - sy) / 40;
    const l = Math.hypot(dx, dy);
    if (l > 1) { dx /= l; dy /= l; }
    override = { ...(override || {}), mx: dx, mz: dy, sprint: l > 0.85 };
    setStick(dx, dy);
  });
  const endStick = (e) => {
    if (stickId !== e.pointerId) return;
    stickId = null;
    if (override) { delete override.mx; delete override.mz; delete override.sprint; }
    setStick(0, 0);
  };
  zone.addEventListener('pointerup', endStick);
  zone.addEventListener('pointercancel', endStick);

  for (const btn of el.touch.querySelectorAll('button')) {
    const key = btn.dataset.k;
    let down = false;
    const press = (e) => {
      e.preventDefault();
      audioInit();
      if (key === 'action') { if (!override) override = {}; override.action = true; }
      else if (key === 'pass') { override = { ...(override || {}), pass: true }; }
      else if (key === 'lob') { override = { ...(override || {}), lob: true }; }
      else if (key === 'trick') { override = { ...(override || {}), trick: true }; }
      down = true;
    };
    const release = (e) => {
      if (!down) return;
      down = false;
      if (!override) return;
      if (key === 'action') override.action = false;
      if (key === 'pass') override.pass = false;
      if (key === 'lob') override.lob = false;
      if (key === 'trick') override.trick = false;
    };
    btn.addEventListener('pointerdown', press);
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('pointerleave', release);
  }
}

/* ---------------- UI wiring ---------------- */
$('play').addEventListener('click', startMatch);
$('resume').addEventListener('click', togglePause);
$('restart').addEventListener('click', startMatch);
$('again').addEventListener('click', startMatch);

/* ---------------- main loop ---------------- */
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
  } else {
    acc = 0;
  }

  if (game.phase !== 'menu') {
    updateCamera(dt);
  } else {
    // idle menu camera drift
    camPos.set(-10.5, 5.6, 3.2); camLook.set(2.2, 1.0, 0);
    camInit = false;
    camera.position.copy(camPos);
    camera.lookAt(camLook);
  }

  animate(dt);
  updateHud();

  // banner auto-hide in non-play phases (handled by simulate too)
  if (game.bannerT > 0 && game.phase !== 'play' && game.phase !== 'kickoff') {
    game.bannerT -= dt;
    if (game.bannerT <= 0) el.banner.classList.remove('show');
  }

  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

resize();
setupTouch();
resetPositions(0);
requestAnimationFrame(frame);

// debug / automation hook
window.__kick = {
  game, ball, players, input,
  start: startMatch,
  drive: (o) => { override = o; },
  clearDrive: () => { override = null; },
  step: (seconds) => { const n = Math.round(seconds * 60); for (let i = 0; i < n; i++) simulate(1 / 60); },
  snapCam: () => { camInit = false; },
  state: () => ({
    phase: game.phase, clock: game.clock, score: [...game.score], gaya: [...game.gaya],
    owner: game.owner ? game.owner.id : null, controlled: game.controlledId, charge: game.charge,
    ball: { x: +ball.x.toFixed(2), y: +ball.y.toFixed(2), z: +ball.z.toFixed(2), vx: +ball.vx.toFixed(2), vz: +ball.vz.toFixed(2) },
    player: (() => { const p = controlledPlayer(); return { x: +p.x.toFixed(2), z: +p.z.toFixed(2), vx: +p.vx.toFixed(2), vz: +p.vz.toFixed(2) }; })(),
  }),
};
