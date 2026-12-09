// ─────────────────────────────────────────────────────────────
//  Mundo 3D low-poly: Argentina en parcelas (InstancedMesh para
//  que miles de parcelas y construcciones anden fluido)
// ─────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const REGION_COLORS = { pampa: '#bfd98e', nea: '#98d088', noa: '#e2c693', cuyo: '#e9d7aa', patagonia: '#dcd5bd', andes: '#b8b0a5' };
const COLD = '#d3dccf', SNOW = '#f5f5f2';
const ZONE_COLORS = [null, '#ece6db', '#d6cec2'];

const hash = n => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.85, ...extra });

// ── geometrías de construcciones (cuerpo con colores propios + "acento" que toma el color del dueño)
function part(geo, color, x = 0, y = 0, z = 0, ry = 0) {
  geo = geo.toNonIndexed(); geo.deleteAttribute('uv');
  if (ry) geo.rotateY(ry);
  geo.translate(x, y, z);
  const c = new THREE.Color(color), n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) { a[k * 3] = c.r; a[k * 3 + 1] = c.g; a[k * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}
const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const C = (rt, rb, h, s = 8) => new THREE.CylinderGeometry(rt, rb, h, s);
const K = (r, h, s = 4) => new THREE.ConeGeometry(r, h, s);
function bands(list, w, d, h, n, color) { for (let k = 0; k < n; k++) list.push(part(B(w + 0.02, 0.07, d + 0.02), color, 0, (k + 0.6) * h / n, 0)); }

const MODELS = {
  campo() {
    const body = [], acc = [];
    [-0.3, -0.1, 0.1, 0.3].forEach((z, k) => body.push(part(B(0.86, 0.06, 0.16), k % 2 ? '#d8b24a' : '#8fbf4f', 0, 0.03, z)));
    acc.push(part(C(0.08, 0.08, 0.34), '#fff', 0.34, 0.2, -0.34), part(K(0.09, 0.12, 8), '#fff', 0.34, 0.43, -0.34));
    return { body, acc };
  },
  vinedo() {
    const body = [], acc = [];
    for (let k = 0; k < 5; k++) body.push(part(B(0.8, 0.12, 0.06), '#4f772d', 0, 0.06, -0.32 + k * 0.16));
    acc.push(part(B(0.2, 0.14, 0.2), '#fff', 0.32, 0.07, 0.32), part(K(0.17, 0.1), '#fff', 0.32, 0.19, 0.32, Math.PI / 4));
    return { body, acc };
  },
  casa() {
    const body = [part(B(0.5, 0.34, 0.44), '#f7f3ea', 0, 0.17, 0), part(B(0.1, 0.18, 0.02), '#2b2f3a', 0, 0.09, 0.225), part(B(0.1, 0.08, 0.02), '#5b6b7c', -0.15, 0.22, 0.225), part(B(0.1, 0.08, 0.02), '#5b6b7c', 0.15, 0.22, 0.225)];
    const acc = [part(K(0.4, 0.28), '#fff', 0, 0.48, 0, Math.PI / 4)];
    return { body, acc };
  },
  bar() {
    const body = [part(B(0.62, 0.3, 0.46), '#f1e6d2', 0, 0.15, -0.04), part(B(0.5, 0.12, 0.02), '#ffd27a', 0, 0.15, 0.2), part(C(0.05, 0.05, 0.12), '#8d6e63', -0.2, 0.06, 0.36), part(C(0.05, 0.05, 0.12), '#8d6e63', 0.2, 0.06, 0.36)];
    const acc = [part(B(0.66, 0.04, 0.16), '#fff', 0, 0.27, 0.26), part(B(0.3, 0.1, 0.03), '#fff', 0, 0.36, 0.2)];
    return { body, acc };
  },
  fabrica() {
    const body = [part(B(0.72, 0.34, 0.56), '#cfc8bc', 0, 0.17, 0), part(C(0.06, 0.08, 0.75), '#8a8f99', 0.25, 0.37, -0.18), part(C(0.06, 0.08, 0.6), '#8a8f99', 0.08, 0.3, -0.2)];
    const acc = [];
    for (let k = 0; k < 3; k++) acc.push(part(B(0.22, 0.1, 0.56), '#fff', -0.24 + k * 0.24, 0.39, 0, 0));
    return { body, acc };
  },
  edificio() {
    const body = [part(B(0.58, 1.3, 0.58), '#efe6d8', 0, 0.65, 0)]; bands(body, 0.58, 0.58, 1.3, 7, '#5b6b7c');
    const acc = [part(B(0.64, 0.07, 0.64), '#fff', 0, 1.33, 0), part(C(0.08, 0.08, 0.14), '#fff', 0.15, 1.43, 0.15)];
    return { body, acc };
  },
  oficinas() {
    const body = [part(B(0.48, 2.1, 0.48), '#88aec4', 0, 1.05, 0)]; bands(body, 0.48, 0.48, 2.1, 12, '#cfe3ee');
    const acc = [part(B(0.4, 0.14, 0.4), '#fff', 0, 2.17, 0), part(C(0.015, 0.015, 0.4, 4), '#fff', 0, 2.42, 0)];
    return { body, acc };
  },
  hotel() {
    const body = [part(B(0.76, 0.85, 0.34), '#fbf6ee', 0, 0.425, -0.18), part(B(0.5, 0.04, 0.24), '#7fd1e8', 0, 0.02, 0.24)]; bands(body, 0.76, 0.34, 0.85, 4, '#5b6b7c');
    body.forEach((g, k) => { if (k > 1) g.translate(0, 0, -0.18); });
    const acc = [part(B(0.8, 0.06, 0.38), '#fff', 0, 0.88, -0.18), part(B(0.3, 0.14, 0.03), '#fff', 0, 0.98, -0.02)];
    return { body, acc };
  },
};
const TALL = new Set(['edificio', 'oficinas', 'hotel']);

export class World {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#f3ece1');
    this.scene.fog = new THREE.Fog('#efe6da', 200, 520);
    this.time = 0;
    this.addSky();
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.3, 900);
    this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.controls, { enableDamping: true, maxPolarAngle: Math.PI * 0.42, minDistance: 5, maxDistance: 300, screenSpacePanning: false, zoomSpeed: 1.2 });
    this.controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };

    this.hemi = new THREE.HemisphereLight('#eaf4ff', '#d8c3a3', 0.85);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight('#ffe9c8', 1.9);
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 260 });
    this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.02; this.sun.shadow.radius = 3;
    this.fill = new THREE.DirectionalLight('#b9d4ff', 0.35); this.scene.add(this.fill);
    this.scene.add(this.sun, this.sun.target);

    this.onSelect = () => {}; this.colors = {}; this.effects = [];
    this.raycaster = new THREE.Raycaster(); this.ptr = new THREE.Vector2();
    this.keys = new Set();
    addEventListener('keydown', e => { if (e.target.tagName !== 'INPUT') this.keys.add(e.key.toLowerCase()); });
    addEventListener('keyup', e => this.keys.delete(e.key.toLowerCase()));
    this.clock = new THREE.Clock();
    addEventListener('resize', () => this.resize()); this.resize();
    this.renderer.setAnimationLoop(() => this.frame());
  }
  resize() { this.renderer.setSize(innerWidth, innerHeight, false); this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix(); }

  pos(i) { const m = this.map; return new THREE.Vector3(m.c[i] - m.W / 2 + 0.5, m.h[i], m.r[i] - m.H / 2 + 0.5); }

  addBorders() { // límites entre provincias: una sola malla de líneas
    const { W, H, province, h } = this.map, v = [];
    for (let i = 0; i < this.N; i++) for (const [dc, dr] of [[1, 0], [0, 1]]) {
      const c = this.map.c[i] + dc, r = this.map.r[i] + dr; if (c >= W || r >= H) continue;
      const j = this.grid[r * W + c]; if (j < 0 || province[j] === province[i]) continue;
      const p = this.pos(i), y = Math.max(h[i], h[j]) + 0.03;
      if (dc) v.push(p.x + 0.5, y, p.z - 0.5, p.x + 0.5, y, p.z + 0.5); else v.push(p.x - 0.5, y, p.z + 0.5, p.x + 0.5, y, p.z + 0.5);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    this.borders = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#1f2430', transparent: true, opacity: 0.22 }));
    this.scene.add(this.borders);
  }
  build(map, cities, buildings) {
    this.map = map; this.cities = cities; this.N = map.c.length;
    const { W, H } = map;
    this.grid = new Int32Array(W * H).fill(-1);
    for (let i = 0; i < this.N; i++) this.grid[map.r[i] * W + map.c[i]] = i;
    this.owner = new Array(this.N).fill(null); this.btype = new Array(this.N).fill(null); this.level = new Uint8Array(this.N);

    // mesa, tablero y mar
    const bw = W + 30, bd = H + 30;
    const table = new THREE.Mesh(new THREE.CylinderGeometry(Math.max(bw, bd) * 0.95, Math.max(bw, bd) * 0.95, 3, 64), mat('#cfb08a'));
    table.position.y = -3.6; table.receiveShadow = true; this.scene.add(table);
    const seaBase = new THREE.Mesh(new THREE.BoxGeometry(bw, 1, bd), mat('#6fb3cf', { roughness: 0.5 }));
    seaBase.position.y = -0.62; this.scene.add(seaBase);
    this.sea = this.makeSea(bw, bd); this.scene.add(this.sea);
    const frameM = mat('#2b2f3a');
    for (const [w, d, x, z] of [[bw + 4, 2, 0, -bd / 2 - 1], [bw + 4, 2, 0, bd / 2 + 1], [2, bd, -bw / 2 - 1, 0], [2, bd, bw / 2 + 1, 0]]) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(w, 2.2, d), frameM); f.position.set(x, -0.2, z); f.castShadow = f.receiveShadow = true; this.scene.add(f);
    }
    this.addDecor(bw, bd);

    // parcelas
    const geo = new THREE.BoxGeometry(0.94, 1, 0.94); geo.translate(0, 0.5, 0);
    this.parcels = new THREE.InstancedMesh(geo, mat('#ffffff'), this.N);
    this.parcels.castShadow = this.parcels.receiveShadow = true;
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < this.N; i++) {
      m4.makeScale(1, map.h[i], 1); const p = this.pos(i); m4.setPosition(p.x, 0, p.z);
      this.parcels.setMatrixAt(i, m4);
    }
    this.baseColor = [];
    for (let i = 0; i < this.N; i++) {
      let col = REGION_COLORS[map.region[i]];
      if (map.region[i] === 'patagonia' && map.lat[i] < -49) col = COLD;
      if (map.region[i] === 'andes' && map.h[i] > 1.9) col = SNOW;
      if (map.zone[i]) col = ZONE_COLORS[map.zone[i]];
      const c3 = new THREE.Color(col), j = (hash(i) - 0.5) * 0.07; // variación sutil, más natural
      c3.offsetHSL(j * 0.25, j * 0.4, j);
      this.baseColor[i] = c3;
      this.parcels.setColorAt(i, this.baseColor[i]);
    }
    this.scene.add(this.parcels); this.addBorders();

    this.makeTrees();
    this.makeClouds(bw, bd);

    // construcciones: un par de InstancedMesh por tipo
    this.bmesh = {};
    const bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.8 });
    const accMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.7 });
    for (const t of Object.keys(buildings)) {
      const { body, acc } = MODELS[t]();
      const mk = (parts, material) => { const im = new THREE.InstancedMesh(mergeGeometries(parts), material, this.N); im.count = 0; im.castShadow = im.receiveShadow = true; im.frustumCulled = false; this.scene.add(im); return im; };
      this.bmesh[t] = { body: mk(body, bodyMat), acc: mk(acc, accMat), cells: new Set(), dirty: false };
    }
    this.spawn = new Map(); // parcela -> momento en que apareció (animación de "crecer")

    // selección y hover
    const edge = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)); edge.translate(0, 0.5, 0);
    this.selBox = new THREE.LineSegments(edge, new THREE.LineBasicMaterial({ color: '#1f2430' })); this.selBox.visible = false; this.scene.add(this.selBox);
    this.hovBox = new THREE.Mesh(new THREE.BoxGeometry(1, 0.06, 1), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.55 })); this.hovBox.visible = false; this.scene.add(this.hovBox);

    this.addCityLabels();
    this.bindPointer();
    const ba = cities[0]; this.jumpTo(ba.c - W / 2, ba.r - H / 2, true);
  }

  addCityLabels() {
    for (const ct of this.cities) {
      const cv = document.createElement('canvas'); cv.width = 512; cv.height = 112;
      const g = cv.getContext('2d');
      g.fillStyle = 'rgba(255,255,255,0.93)'; g.beginPath(); g.roundRect(6, 8, 500, 96, 48); g.fill();
      g.fillStyle = ct.tur ? '#ef476f' : '#1f2430'; g.beginPath(); g.arc(56, 56, 14, 0, 7); g.fill();
      g.fillStyle = '#1f2430'; g.textBaseline = 'middle';
      let fs = 46; do { g.font = `800 ${fs}px Inter, sans-serif`; fs -= 2; } while (g.measureText(ct.name.toUpperCase()).width > 400);
      g.fillText(ct.name.toUpperCase(), 86, 58);
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true }));
      const s = 3.2 + ct.w * 1.3; sp.scale.set(s, s * 112 / 512, 1);
      sp.position.set(ct.c - this.map.W / 2 + 0.5, 3.5 + ct.w * 0.8, ct.r - this.map.H / 2 + 0.5); sp.renderOrder = 5;
      this.scene.add(sp);
    }
  }

  addDecor(bw, bd) {
    const white = mat('#ffffff'), dark = mat('#2b2f3a'), red = mat('#e63946'), gold = mat('#e9c46a', { metalness: 0.4, roughness: 0.4 });
    const die = (x, z, ry) => {
      const d = new THREE.Group(), S = 7, h = S / 2 + 0.01;
      const cube = new THREE.Mesh(new THREE.BoxGeometry(S, S, S), white); cube.castShadow = true; d.add(cube);
      const pip = new THREE.SphereGeometry(0.6, 8, 6), q = S * 0.27;
      const L = { 1: [[0, 0]], 3: [[-q, -q], [0, 0], [q, q]], 5: [[-q, -q], [q, -q], [0, 0], [-q, q], [q, q]] };
      for (const [n, f] of [[1, 'y'], [3, 'x'], [5, 'z']]) for (const [a, b] of L[n]) {
        const m = new THREE.Mesh(pip, n === 1 ? red : dark);
        m.position.set(f === 'x' ? h : a, f === 'y' ? h : (f === 'x' ? a : b), f === 'z' ? h : b); d.add(m);
      }
      d.position.set(x, -2.1 + S / 2, z); d.rotation.y = ry; this.scene.add(d);
    };
    die(-bw / 2 - 18, bd / 2 - 20, 0.4); die(-bw / 2 - 10, bd / 2 - 6, 1.2);
    for (let s = 0; s < 5; s++) for (let i = 0; i < 4 + s * 3; i++) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 0.7, 20), gold); c.castShadow = true;
      c.position.set(bw / 2 + 12 + (s % 3) * 6, -1.75 + i * 0.72, -bd / 2 + 20 + Math.floor(s / 3) * 7); this.scene.add(c);
    }
    for (let i = 0; i < 10; i++) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(11, 0.2, 16), i === 9 ? mat('#ef476f') : white); c.castShadow = true;
      c.position.set(bw / 2 + 16, -1.95 + i * 0.21, bd / 2 - 25); c.rotation.y = 0.15 + i * 0.03; this.scene.add(c);
    }
  }

  // ── cielo con degradé ──
  addSky() {
    const geo = new THREE.SphereGeometry(700, 32, 16);
    const m = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color('#9cc7ea') }, mid: { value: new THREE.Color('#f6efe4') }, bot: { value: new THREE.Color('#e9dccb') } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 mid; uniform vec3 bot; varying vec3 vP; void main(){ float h = vP.y; vec3 c = h > 0.0 ? mix(mid, top, pow(smoothstep(0.0, 0.7, h), 0.8)) : mix(mid, bot, smoothstep(0.0, -0.3, h)); gl_FragColor = vec4(c, 1.0); }',
    });
    this.sky = new THREE.Mesh(geo, m); this.sky.renderOrder = -10; this.sky.frustumCulled = false; this.scene.add(this.sky);
  }

  // ── mar con olas suaves (vértices animados en el shader) ──
  makeSea(bw, bd) {
    const geo = new THREE.PlaneGeometry(bw, bd, Math.ceil(bw / 2), Math.ceil(bd / 2)); geo.rotateX(-Math.PI / 2);
    const m = new THREE.MeshStandardMaterial({ color: '#8ccbe2', roughness: 0.25, metalness: 0.05, flatShading: true, transparent: true, opacity: 0.93 });
    m.onBeforeCompile = sh => {
      sh.uniforms.uTime = { value: 0 }; this.seaU = sh.uniforms;
      sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n transformed.y += sin(position.x * 0.45 + uTime * 1.3) * 0.07 + cos(position.z * 0.38 + uTime * 1.1) * 0.07;');
    };
    const sea = new THREE.Mesh(geo, m); sea.position.y = -0.1; sea.receiveShadow = true;
    return sea;
  }

  // ── árboles low-poly en el campo vacío ──
  makeTrees() {
    const pine = mergeGeometries([part(C(0.035, 0.05, 0.22, 5), '#7a5a3c', 0, 0.11, 0), part(K(0.2, 0.42, 6), '#3f7d4e', 0, 0.38, 0), part(K(0.15, 0.3, 6), '#4c8f5a', 0, 0.58, 0)]);
    const leafy = mergeGeometries([part(C(0.035, 0.05, 0.24, 5), '#7a5a3c', 0, 0.12, 0), part(new THREE.IcosahedronGeometry(0.22, 0), '#6aa84f', 0, 0.4, 0)]);
    const cactus = mergeGeometries([part(C(0.06, 0.07, 0.4, 6), '#7fa36a', 0, 0.2, 0), part(C(0.035, 0.035, 0.16, 5), '#7fa36a', 0.09, 0.24, 0), part(C(0.035, 0.035, 0.12, 5), '#7fa36a', -0.08, 0.18, 0)]);
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9 });
    const DENS = { nea: [0.55, 'leafy'], pampa: [0.14, 'leafy'], noa: [0.3, 'leafy'], cuyo: [0.1, 'cactus'], patagonia: [0.1, 'pine'], andes: [0.22, 'pine'] };
    this.treeList = { pine: [], leafy: [], cactus: [] }; this.treeCells = new Set();
    const m = this.map;
    for (let i = 0; i < this.N; i++) {
      if (m.zone[i]) continue;
      let [d, kind] = DENS[m.region[i]] || [0, 'leafy'];
      if (m.region[i] === 'andes' && m.h[i] > 2.2) continue; // nieve
      if (m.region[i] === 'patagonia' && m.lat[i] < -50) d *= 0.5;
      const n = hash(i * 3 + 1) < d ? (hash(i * 7 + 2) < 0.5 ? 1 : 2 + (hash(i * 11) < 0.4 ? 1 : 0)) : 0;
      for (let k = 0; k < n; k++) this.treeList[kind].push([i, (hash(i * 13 + k) - 0.5) * 0.7, (hash(i * 17 + k) - 0.5) * 0.7, 0.7 + hash(i * 19 + k) * 0.6]);
      if (n) this.treeCells.add(i);
    }
    this.trees = {};
    for (const [kind, geo] of [['pine', pine], ['leafy', leafy], ['cactus', cactus]]) {
      const im = new THREE.InstancedMesh(geo, material, Math.max(1, this.treeList[kind].length));
      im.castShadow = true; im.receiveShadow = true; this.scene.add(im); this.trees[kind] = im;
    }
    this.layoutTrees();
  }
  layoutTrees() {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    for (const [kind, list] of Object.entries(this.treeList)) {
      const im = this.trees[kind]; let k = 0;
      for (const [i, dx, dz, s] of list) {
        if (this.btype[i]) continue; // si construís, los árboles se talan
        const p = this.pos(i); p.x += dx; p.z += dz;
        q.setFromAxisAngle(up, dx * 9); sc.setScalar(s); m4.compose(p, q, sc); im.setMatrixAt(k++, m4);
      }
      im.count = k; im.instanceMatrix.needsUpdate = true;
    }
    this.treesDirty = false;
  }

  // ── nubes que pasan y dan sombra ──
  makeClouds(bw, bd) {
    this.clouds = new THREE.Group(); this.cloudW = bw / 2 + 40;
    const cm = new THREE.MeshStandardMaterial({ color: '#ffffff', flatShading: true, roughness: 1, transparent: true, opacity: 0.92 });
    for (let k = 0; k < 28; k++) {
      const parts = [], n = 3 + Math.floor(hash(k * 5) * 3);
      for (let j = 0; j < n; j++) { const g = new THREE.IcosahedronGeometry(1.4 + hash(k * 9 + j) * 1.6, 0); g.translate(j * 1.8 - n, hash(k * 3 + j) * 0.8, (hash(k + j * 7) - 0.5) * 1.6); parts.push(g); }
      const c = new THREE.Mesh(mergeGeometries(parts), cm); c.scale.y = 0.6; c.castShadow = true;
      c.position.set((hash(k * 31) - 0.5) * this.cloudW * 2, 14 + hash(k * 37) * 8, (hash(k * 41) - 0.5) * bd);
      c.userData.v = 0.6 + hash(k * 43) * 0.8; this.clouds.add(c);
    }
    this.scene.add(this.clouds);
  }

  // ── estado de parcelas ──
  setPlayerColors(colors) { this.colors = colors; }
  updateCell(i, owner, type, level, mine, live = false) {
    const prevType = this.btype[i], prevOwner = this.owner[i];
    this.owner[i] = owner; this.btype[i] = type; this.level[i] = level;
    const col = this.baseColor[i].clone(); if (owner && this.colors[owner]) col.lerp(new THREE.Color(this.colors[owner]), 0.6);
    this.parcels.setColorAt(i, col); this.parcels.instanceColor.needsUpdate = true;
    if (prevType && this.bmesh[prevType]) { this.bmesh[prevType].cells.delete(i); this.bmesh[prevType].dirty = true; }
    if (type) { this.bmesh[type].cells.add(i); this.bmesh[type].dirty = true; if (type !== prevType && live) this.spawn.set(i, this.time); }
    if (!!type !== !!prevType && this.treeCells && this.treeCells.has(i)) this.treesDirty = true;
    if (mine && (owner !== prevOwner || type !== prevType)) this.coinBurst(this.pos(i));
  }
  rebuildType(t) {
    const bm = this.bmesh[t], m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), white = new THREE.Color('#f0ece4');
    let k = 0, animating = false;
    for (const i of bm.cells) {
      const p = this.pos(i), l = this.level[i];
      if (TALL.has(t)) sc.set(1, 1 + 0.35 * l, 1); else sc.set(1 + 0.06 * l, 1 + 0.15 * l, 1 + 0.06 * l);
      const st = this.spawn.get(i);
      if (st !== undefined) {
        const a = Math.min(1, (this.time - st) / 0.7), e = a < 1 ? 1 - Math.pow(1 - a, 3) * Math.cos(a * 6) : 1;
        sc.x *= Math.max(0.01, 0.6 + 0.4 * e); sc.z *= Math.max(0.01, 0.6 + 0.4 * e); sc.y *= Math.max(0.01, e);
        if (a >= 1) this.spawn.delete(i); else animating = true;
      }
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), ((i * 7) % 4) * Math.PI / 2);
      m4.compose(p, q, sc);
      bm.body.setMatrixAt(k, m4); bm.acc.setMatrixAt(k, m4);
      bm.acc.setColorAt(k, this.owner[i] && this.colors[this.owner[i]] ? new THREE.Color(this.colors[this.owner[i]]) : white);
      k++;
    }
    bm.body.count = bm.acc.count = k;
    bm.body.instanceMatrix.needsUpdate = bm.acc.instanceMatrix.needsUpdate = true;
    if (bm.acc.instanceColor) bm.acc.instanceColor.needsUpdate = true;
    bm.dirty = animating;
  }
  recolorAll() { for (let i = 0; i < this.N; i++) if (this.owner[i]) this.updateCell(i, this.owner[i], this.btype[i], this.level[i], false); }

  coinBurst(p) {
    const gold = mat('#e9c46a', { metalness: 0.4, roughness: 0.4 });
    for (let k = 0; k < 8; k++) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.03, 10), gold);
      c.position.copy(p).add(new THREE.Vector3(0, 0.8, 0)); c.rotation.x = Math.PI / 2;
      c.userData = { v: new THREE.Vector3((Math.random() - 0.5) * 2.5, 3 + Math.random() * 2, (Math.random() - 0.5) * 2.5), life: 1 };
      this.scene.add(c); this.effects.push(c);
    }
  }

  // ── interacción ──
  bindPointer() {
    let down = null;
    this.canvas.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
    this.canvas.addEventListener('pointerup', e => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
      this.onSelect(this.pick(e));
    });
    this.canvas.addEventListener('pointermove', e => {
      const i = this.pick(e);
      this.hovBox.visible = i !== null;
      if (i !== null) { const p = this.pos(i); this.hovBox.position.set(p.x, p.y + 0.04, p.z); }
    });
    this.canvas.addEventListener('contextmenu', e => e.preventDefault());
  }
  pick(e) {
    this.ptr.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    this.raycaster.setFromCamera(this.ptr, this.camera);
    const hit = this.raycaster.intersectObject(this.parcels, false)[0];
    if (hit) return hit.instanceId;
    // si cae justo en la "calle" entre parcelas, uso el plano del suelo
    const p = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.3), p)) return null;
    const c = Math.floor(p.x + this.map.W / 2), r = Math.floor(p.z + this.map.H / 2);
    if (c < 0 || r < 0 || c >= this.map.W || r >= this.map.H) return null;
    const i = this.grid[r * this.map.W + c]; return i >= 0 ? i : null;
  }
  select(i) {
    this.selBox.visible = i !== null && i !== undefined;
    if (this.selBox.visible) { const p = this.pos(i); this.selBox.position.set(p.x, 0, p.z); this.selBox.scale.set(1.02, p.y + 0.05, 1.02); }
  }
  jumpTo(x, z, instant = false) {
    const t = new THREE.Vector3(x, 0, z);
    if (instant) { this.controls.target.copy(t); this.camera.position.set(x, 26, z + 30); }
    else this.focus = t;
  }
  focusCell(i) { const p = this.pos(i); this.jumpTo(p.x, p.z); }
  viewCenter() { const t = this.controls.target; return { c: t.x + this.map.W / 2, r: t.z + this.map.H / 2 }; }

  frame() {
    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.time += dt;
    if (this.seaU) this.seaU.uTime.value = this.time;
    if (this.clouds) for (const c of this.clouds.children) { c.position.x += c.userData.v * dt; if (c.position.x > this.cloudW) c.position.x = -this.cloudW; }
    if (this.treesDirty) this.layoutTrees();
    if (this.focus) {
      const d = this.focus.clone().sub(this.controls.target).multiplyScalar(0.1);
      this.controls.target.add(d); this.camera.position.add(d);
      if (d.length() < 0.01) this.focus = null;
    }
    if (this.keys.size) { // WASD / flechas para moverse
      const fwd = new THREE.Vector3(); this.camera.getWorldDirection(fwd); fwd.y = 0; fwd.normalize();
      const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0));
      const sp = this.camera.position.distanceTo(this.controls.target) * 0.9 * dt, mv = new THREE.Vector3();
      if (this.keys.has('w') || this.keys.has('arrowup')) mv.add(fwd);
      if (this.keys.has('s') || this.keys.has('arrowdown')) mv.sub(fwd);
      if (this.keys.has('d') || this.keys.has('arrowright')) mv.add(right);
      if (this.keys.has('a') || this.keys.has('arrowleft')) mv.sub(right);
      mv.multiplyScalar(sp); this.controls.target.add(mv); this.camera.position.add(mv);
    }
    this.controls.update();
    const t = this.controls.target;
    this.sun.position.set(t.x - 45, 85, t.z + 35); this.sun.target.position.copy(t);
    this.fill.position.set(t.x + 60, 40, t.z - 50);
    if (this.sky) this.sky.position.copy(this.camera.position);
    if (this.bmesh) for (const [k, bm] of Object.entries(this.bmesh)) if (bm.dirty) this.rebuildType(k);
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const c = this.effects[i]; c.userData.life -= dt; c.userData.v.y -= 9 * dt;
      c.position.addScaledVector(c.userData.v, dt); c.rotation.z += dt * 8;
      if (c.userData.life <= 0) { this.scene.remove(c); this.effects.splice(i, 1); }
    }
    this.renderer.render(this.scene, this.camera);
  }
}
