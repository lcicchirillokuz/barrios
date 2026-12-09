// Escena 3D de Barrios: mapa procedural de Argentina, edificios, árboles y cámara orbital
import * as THREE from 'https://unpkg.com/three@0.160.0/build/three.module.js';
import { OrbitControls } from 'https://unpkg.com/three@0.160.0/examples/jsm/controls/OrbitControls.js';
import { mergeGeometries } from 'https://unpkg.com/three@0.160.0/examples/jsm/utils/BufferGeometryUtils.js';

const CELL = 1.05;
const ZONE_COLORS = {
  centro: '#c9c1b2',
  residencial: '#b7c79a',
  industrial: '#b6b0a6',
  turistica: '#dfcfa5',
  rural: '#93b679'
};

// Auxiliares para armar los modelos procedurales con colores por vértice
function paint(g, hex) {
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
function part(geom, color, x = 0, y = 0, z = 0, rz = 0) {
  if (rz) geom.rotateZ(rz);
  geom.translate(x, y, z);
  return paint(geom, color);
}
const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const C = (rt, rb, h, s = 10) => new THREE.CylinderGeometry(rt, rb, h, s);
const K = (r, h, s = 4) => new THREE.ConeGeometry(r, h, s);

// Prisma triangular para techos a dos aguas reales
function gable(w, h, d, color, x = 0, y = 0, z = 0, ry = 0) {
  const hw = w / 2, hd = d / 2;
  const g = new THREE.BufferGeometry();
  const v = [
    -hw,0,hd, hw,0,hd, 0,h,hd,
    hw,0,-hd, -hw,0,-hd, 0,h,-hd,
    -hw,0,-hd, -hw,0,hd, 0,h,hd, -hw,0,-hd, 0,h,hd, 0,h,-hd,
    hw,0,hd, hw,0,-hd, 0,h,-hd, hw,0,hd, 0,h,-hd, 0,h,hd,
    -hw,0,-hd, hw,0,-hd, hw,0,hd, -hw,0,-hd, hw,0,hd, -hw,0,hd,
  ];
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return paint(g, color);
}

// Franjas de ventanas oscuras sobre los cuatro lados de una torre
function bands(list, w, d, h, floors, color) {
  for (let f = 0; f < floors; f++) {
    const y = 0.14 + (f + 0.5) * (h - 0.18) / floors;
    list.push(part(B(w + 0.014, 0.055, d + 0.014), color, 0, y, 0));
  }
}

// Cada construcción se separa en `body` (colores propios) y `acc` (se tiñe con el color del dueño) y evoluciona en niveles 0..3
const MODELS = {
  campo(lvl = 0) {
    const body = [], acc = [];
    // Surcos verdes/dorados
    [-0.3, -0.1, 0.1, 0.3].forEach((z, k) => body.push(part(B(0.82, 0.06, 0.15), (k + lvl) % 2 ? '#d8b24a' : '#8fbf4f', 0, 0.03, z)));
    // Cerco perimetral fino
    for (const [w, d, x, z] of [[0.88, 0.025, 0, -0.43], [0.88, 0.025, 0, 0.43], [0.025, 0.88, -0.43, 0], [0.025, 0.88, 0.43, 0]])
      body.push(part(B(w, 0.08, d), '#8d6e63', x, 0.04, z));
    // Silo (crece con nivel)
    const sh = 0.28 + lvl * 0.08;
    acc.push(part(C(0.08, 0.08, sh), '#fff', 0.32, sh / 2, -0.32), part(K(0.09, 0.11, 8), '#fff', 0.32, sh + 0.055, -0.32));
    if (lvl >= 2) acc.push(part(C(0.07, 0.07, sh * 0.85), '#fff', 0.15, (sh * 0.85) / 2, -0.33), part(K(0.08, 0.1, 8), '#fff', 0.15, sh * 0.85 + 0.05, -0.33));
    // Molino desde nivel 1
    if (lvl >= 1) {
      const mh = 0.36 + lvl * 0.06;
      body.push(part(C(0.02, 0.04, mh, 6), '#6b7280', -0.3, mh / 2, -0.3));
      acc.push(part(B(0.24, 0.03, 0.015), '#fff', -0.3, mh, -0.27, 0.4), part(B(0.03, 0.24, 0.015), '#fff', -0.3, mh, -0.27, 0.4));
    }
    return { body, acc };
  },
  vinedo(lvl = 0) {
    const body = [], acc = [];
    const rows = 4 + Math.min(2, lvl);
    for (let k = 0; k < rows; k++) {
      const z = -0.34 + (k * 0.68) / (rows - 1);
      body.push(part(B(0.78, 0.11 + lvl * 0.015, 0.055), '#4f772d', 0, 0.06, z));
      if (lvl >= 2) body.push(part(B(0.74, 0.04, 0.065), '#6a397b', 0, 0.11, z));
    }
    const bh = 0.14 + lvl * 0.05;
    acc.push(part(B(0.22, bh, 0.22), '#fff', 0.3, bh / 2, 0.3), gable(0.24, 0.1, 0.24, '#fff', 0.3, bh, 0.3));
    return { body, acc };
  },
  casa(lvl = 0) {
    const body = [
      part(B(0.82, 0.02, 0.82), '#8fbf4f', 0, 0.01, 0), // jardín frontal
      part(B(0.14, 0.025, 0.22), '#d6cec2', 0, 0.015, 0.29), // sendero
    ];
    const w = 0.52 + lvl * 0.04, d = 0.44 + lvl * 0.03, h = 0.3 + lvl * 0.12;
    body.push(part(B(w + 0.03, 0.06, d + 0.03), '#8a8378', 0, 0.03, -0.04)); // zócalo
    body.push(part(B(w, h, d), '#f7f3ea', 0, h / 2 + 0.03, -0.04));
    body.push(part(B(0.1, 0.18, 0.02), '#2b2f3a', 0, 0.11, d / 2 - 0.035)); // puerta
    body.push(part(B(0.1, 0.08, 0.02), '#5b6b7c', -w * 0.28, 0.21, d / 2 - 0.035), part(B(0.1, 0.08, 0.02), '#5b6b7c', w * 0.28, 0.21, d / 2 - 0.035));
    if (lvl >= 2) { // ventanas segundo piso
      body.push(part(B(0.1, 0.08, 0.02), '#5b6b7c', -w * 0.28, 0.39, d / 2 - 0.035), part(B(0.1, 0.08, 0.02), '#5b6b7c', w * 0.28, 0.39, d / 2 - 0.035));
    }
    const acc = [gable(w + 0.06, 0.24 + lvl * 0.03, d + 0.06, '#fff', 0, h + 0.03, -0.04)];
    if (lvl >= 1) body.push(part(B(0.08, 0.22, 0.08), '#a65e4e', w * 0.28, h + 0.16, -0.1)); // chimenea
    if (lvl >= 3) body.push(part(B(0.2, 0.24, 0.26), '#efe6d8', -w * 0.65, 0.14, -0.02), part(B(0.22, 0.03, 0.28), '#8a8378', -w * 0.65, 0.27, -0.02));
    return { body, acc };
  },
  bar(lvl = 0) {
    const h = 0.3 + lvl * 0.1;
    const body = [
      part(B(0.66, 0.07, 0.5), '#8a8378', 0, 0.035, -0.04),
      part(B(0.64, h, 0.48), '#f1e6d2', 0, h / 2 + 0.03, -0.04),
      part(B(0.52, 0.13, 0.02), '#ffd27a', 0, 0.16, 0.205),
      part(C(0.05, 0.05, 0.11), '#8d6e63', -0.22, 0.055, 0.35),
      part(C(0.05, 0.05, 0.11), '#8d6e63', 0.22, 0.055, 0.35),
    ];
    if (lvl >= 2) body.push(part(C(0.05, 0.05, 0.11), '#8d6e63', 0, 0.055, 0.37));
    const acc = [];
    // Toldo rayado
    for (let k = 0; k < 5; k++) {
      const strip = k % 2 === 0 ? acc : body;
      strip.push(part(B(0.135, 0.04, 0.18), k % 2 === 0 ? '#fff' : '#f7f3ea', -0.27 + k * 0.135, 0.26 + lvl * 0.04, 0.26));
    }
    // Cartel luminoso arriba
    body.push(part(B(0.36 + lvl * 0.06, 0.11, 0.03), '#ffd166', 0, h + 0.09, 0.18));
    acc.push(part(B(0.38 + lvl * 0.06, 0.13, 0.02), '#fff', 0, h + 0.09, 0.165));
    return { body, acc };
  },
  fabrica(lvl = 0) {
    const h = 0.34 + lvl * 0.08;
    const body = [
      part(B(0.74, h, 0.58), '#cfc8bc', 0, h / 2, 0),
      part(C(0.06, 0.08, 0.72 + lvl * 0.15), '#8a8f99', 0.25, (0.72 + lvl * 0.15) / 2, -0.18),
    ];
    if (lvl >= 1) body.push(part(C(0.06, 0.08, 0.6 + lvl * 0.12), '#8a8f99', 0.07, (0.6 + lvl * 0.12) / 2, -0.2));
    if (lvl >= 3) body.push(part(C(0.06, 0.08, 0.55), '#8a8f99', -0.11, 0.275, -0.2));
    const acc = [];
    for (let k = 0; k < 3; k++) acc.push(part(B(0.22, 0.1, 0.58), '#fff', -0.24 + k * 0.24, h + 0.05, 0));
    return { body, acc };
  },
  edificio(lvl = 0) {
    const floors = 5 + lvl * 2;
    const h = 0.9 + lvl * 0.35;
    const body = [
      part(B(0.62, 0.22, 0.62), '#6b7280', 0, 0.11, 0), // planta baja diferenciada
      part(B(0.56, 0.12, 0.03), '#ffd27a', 0, 0.1, 0.305), // hall vidriado
      part(B(0.58, h, 0.58), '#efe6d8', 0, 0.22 + h / 2, 0),
    ];
    // Grilla de ventanas más definida
    for (let f = 0; f < floors; f++) {
      const fy = 0.28 + (f + 0.5) * (h - 0.1) / floors;
      for (const s of [-0.15, 0.15]) {
        body.push(part(B(0.14, 0.06, 0.6), '#4a5a6a', s, fy, 0));
        body.push(part(B(0.6, 0.06, 0.14), '#4a5a6a', 0, fy, s));
      }
    }
    const top = 0.22 + h;
    const acc = [part(B(0.64, 0.07, 0.64), '#fff', 0, top + 0.035, 0)];
    // Azotea: tanque de agua y antena en niveles altos
    body.push(part(C(0.07, 0.07, 0.13, 8), '#9ca3af', 0.16, top + 0.13, 0.16));
    if (lvl >= 2) acc.push(part(C(0.015, 0.02, 0.35, 5), '#fff', -0.15, top + 0.24, -0.15));
    return { body, acc };
  },
  oficinas(lvl = 0) {
    const floors = 8 + lvl * 3;
    const h = 1.45 + lvl * 0.45;
    const body = [
      part(B(0.56, 0.26, 0.56), '#374151', 0, 0.13, 0), // basamento corporativo
      part(B(0.5, 0.15, 0.58), '#93c5fd', 0, 0.12, 0),  // lobby vidriado
      part(B(0.48, h, 0.48), '#7da4bc', 0, 0.26 + h / 2, 0),
    ];
    bands(body, 0.48, 0.48, h, floors, '#dbeafe');
    body.forEach((g, k) => { if (k > 2) g.translate(0, 0.26, 0); });
    const top = 0.26 + h;
    const acc = [part(B(0.42, 0.12, 0.42), '#fff', 0, top + 0.06, 0)];
    if (lvl >= 2) { // Helipuerto en azotea
      body.push(part(C(0.18, 0.18, 0.03, 12), '#374151', 0, top + 0.135, 0));
      body.push(part(B(0.12, 0.035, 0.03), '#facc15', 0, top + 0.14, 0), part(B(0.03, 0.035, 0.14), '#facc15', -0.05, top + 0.14, 0), part(B(0.03, 0.035, 0.14), '#facc15', 0.05, top + 0.14, 0));
    }
    if (lvl >= 1) acc.push(part(C(0.014, 0.014, 0.35 + lvl * 0.1, 4), '#fff', 0.16, top + 0.28, -0.16));
    return { body, acc };
  },
  hotel(lvl = 0) {
    const floors = 3 + lvl;
    const h = 0.65 + lvl * 0.22;
    const body = [
      part(B(0.78, h, 0.34), '#fbf6ee', 0, h / 2, -0.18),
      // Pileta con borde
      part(B(0.58, 0.05, 0.32), '#e5e7eb', 0, 0.025, 0.24),
      part(B(0.48, 0.055, 0.22), '#38bdf8', 0, 0.028, 0.24),
    ];
    bands(body, 0.78, 0.34, h, floors, '#5b6b7c');
    body.forEach((g, k) => { if (k > 2) g.translate(0, 0, -0.18); });
    const acc = [part(B(0.82, 0.06, 0.38), '#fff', 0, h + 0.03, -0.18)];
    // Toldos rayados frente a la pileta
    for (let k = 0; k < 5; k++) {
      const strip = k % 2 === 0 ? acc : body;
      strip.push(part(B(0.12, 0.03, 0.12), k % 2 === 0 ? '#fff' : '#f7f3ea', -0.24 + k * 0.12, 0.22, 0.03));
    }
    // Cartel luminoso
    body.push(part(B(0.34, 0.13, 0.03), '#ffd166', 0, h + 0.12, -0.01));
    acc.push(part(B(0.36, 0.15, 0.02), '#fff', 0, h + 0.12, -0.025));
    return { body, acc };
  },
};

export class World {
  constructor(container) {
    this.container = container;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2('#f4ece1', 0.0046);

    this.camera = new THREE.PerspectiveCamera(44, container.clientWidth / container.clientHeight, 0.5, 420);
    this.camera.position.set(16, 48, 56);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.maxPolarAngle = Math.PI * 0.45;
    this.controls.minDistance = 12;
    this.controls.maxDistance = 120;
    this.controls.target.set(0, 0, 2);

    this.addLights();
    this.addSky();

    this.ray = new THREE.Raycaster();
    this.ptr = new THREE.Vector2();
    this.colors = {};
    this.onSelect = () => {};
    this.onHover = () => {};
    this.hoverIdx = -1;
    this.selectedIdx = -1;
    this.dayPhase = 0;
    this.particles = [];
    this.labels = [];

    this.bindEvents();
    this.clock = new THREE.Clock();
    this.animate();
  }

  addLights() {
    this.hemi = new THREE.HemisphereLight('#fffdf8', '#c6b89e', 0.85);
    this.scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight('#ffe9c8', 1.9);
    this.sun.position.set(42, 68, 34);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 10;
    this.sun.shadow.camera.far = 175;
    const d = 56;
    Object.assign(this.sun.shadow.camera, { left: -d, right: d, top: d, bottom: -d });
    this.sun.shadow.bias = -0.0005;
    this.scene.add(this.sun);

    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(520, 520),
      new THREE.MeshStandardMaterial({ color: '#8ab8cf', roughness: 0.35, metalness: 0.08 })
    );
    water.rotation.x = -Math.PI / 2;
    water.position.y = -0.06;
    water.receiveShadow = true;
    this.scene.add(water);
  }

  addSky() {
    const g = new THREE.SphereGeometry(260, 24, 16);
    const m = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: { top: { value: new THREE.Color('#9cc7ea') }, mid: { value: new THREE.Color('#f6efe4') }, bot: { value: new THREE.Color('#e9dccb') } },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 top,mid,bot; varying vec3 vP; void main(){ float h = normalize(vP).y; vec3 c = h > 0.0 ? mix(mid, top, pow(h, 0.55)) : mix(mid, bot, min(1.0, -h * 4.0)); gl_FragColor = vec4(c,1.0); }'
    });
    this.skyU = m.uniforms;
    this.scene.add(new THREE.Mesh(g, m));
  }

  build(map, data) {
    this.map = map; this.data = data;
    if (this.group) this.scene.remove(this.group);
    this.group = new THREE.Group();
    this.scene.add(this.group);

    this.N = map.W * map.H;
    this.owner = new Array(this.N).fill(null);
    this.btype = new Array(this.N).fill(null);
    this.level = new Uint8Array(this.N);
    this.baseColor = new Array(this.N);
    this.topY = new Float32Array(this.N);

    const geo = new THREE.BoxGeometry(CELL * 0.94, 1, CELL * 0.94);
    geo.translate(0, 0.5, 0);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0.02 });
    this.parcels = new THREE.InstancedMesh(geo, mat, this.N);
    this.parcels.receiveShadow = true;
    this.parcels.castShadow = true;

    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), sc = new THREE.Vector3();
    for (let i = 0; i < this.N; i++) {
      const c = map.cells[i];
      if (!c) { sc.set(0, 0, 0); m4.compose(pos.set(0, -10, 0), q, sc); this.parcels.setMatrixAt(i, m4); this.parcels.setColorAt(i, new THREE.Color(0)); continue; }
      const h = 0.22 + c.elevation * 0.85;
      this.topY[i] = h;
      const wx = (c.c - map.W / 2) * CELL, wz = (c.r - map.H / 2) * CELL;
      m4.compose(pos.set(wx, 0, wz), q, sc.set(1, h, 1));
      this.parcels.setMatrixAt(i, m4);

      const provTint = new THREE.Color(data.provinces[c.province].tint);
      const col = new THREE.Color(ZONE_COLORS[c.zone]).lerp(provTint, 0.32);
      if (c.river) col.lerp(new THREE.Color('#6ca8c7'), 0.65);
      if (c.coast) col.lerp(new THREE.Color('#e6d7b0'), 0.35);
      this.baseColor[i] = col;
      this.parcels.setColorAt(i, col);
    }
    this.parcels.instanceMatrix.needsUpdate = true;
    this.parcels.instanceColor.needsUpdate = true;
    this.group.add(this.parcels);

    // construcciones: 4 variantes por tipo (niveles 0..3) en InstancedMesh
    this.bmesh = {};
    const bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.8 });
    const accMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.7 });
    for (const t of Object.keys(data.buildings)) {
      this.bmesh[t] = [];
      for (let l = 0; l < 4; l++) {
        const { body, acc } = MODELS[t](l);
        const mk = (parts, material) => { const im = new THREE.InstancedMesh(mergeGeometries(parts), material, this.N); im.count = 0; im.castShadow = im.receiveShadow = true; im.frustumCulled = false; this.group.add(im); return im; };
        this.bmesh[t][l] = { body: mk(body, bodyMat), acc: mk(acc, accMat), cells: new Set(), dirty: false };
      }
    }
    this.spawn = new Map();

    // árboles decorativos en parcelas rurales libres
    this.buildTrees();

    // anillo marcador de selección y de hover
    const ringGeo = new THREE.RingGeometry(CELL * 0.44, CELL * 0.56, 4);
    ringGeo.rotateX(-Math.PI / 2); ringGeo.rotateY(Math.PI / 4);
    this.selRing = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide }));
    this.selRing.visible = false;
    this.hovRing = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: '#fff3c4', transparent: true, opacity: 0.65, side: THREE.DoubleSide }));
    this.hovRing.visible = false;
    this.group.add(this.selRing, this.hovRing);

    // etiquetas flotantes de ciudades principales
    this.buildCityLabels();
  }

  buildTrees() {
    this.treeCells = new Set();
    for (let i = 0; i < this.N; i++) {
      const c = this.map.cells[i];
      if (c && c.zone === 'rural' && !c.river && ((c.c * 13 + c.r * 7) % 5 === 0)) this.treeCells.add(i);
    }
    const trunk = C(0.05, 0.07, 0.25, 6); trunk.translate(0, 0.125, 0);
    const crown = new THREE.DodecahedronGeometry(0.22, 0); crown.translate(0, 0.34, 0);
    this.trunks = new THREE.InstancedMesh(trunk, new THREE.MeshStandardMaterial({ color: '#6f523b', roughness: 0.9 }), this.treeCells.size);
    this.crowns = new THREE.InstancedMesh(crown, new THREE.MeshStandardMaterial({ color: '#5c8c46', roughness: 0.85, flatShading: true }), this.treeCells.size);
    this.crowns.castShadow = true;
    this.group.add(this.trunks, this.crowns);
    this.rebuildTrees();
  }

  rebuildTrees() {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(1, 1, 1);
    let k = 0;
    for (const i of this.treeCells) {
      if (this.btype[i]) continue;
      const p = this.pos(i);
      m4.compose(p, q, sc);
      this.trunks.setMatrixAt(k, m4);
      this.crowns.setMatrixAt(k, m4);
      k++;
    }
    this.trunks.count = this.crowns.count = k;
    this.trunks.instanceMatrix.needsUpdate = this.crowns.instanceMatrix.needsUpdate = true;
    this.treesDirty = false;
  }

  buildCityLabels() {
    this.labels.forEach(s => this.group.remove(s));
    this.labels = [];
    for (const cc of this.map.cityCells) {
      if (cc.i < 0) continue;
      const city = this.data.cities[cc.idx];
      if (city.radius < 3.4) continue;
      const cv = document.createElement('canvas'); cv.width = 256; cv.height = 56;
      const ctx = cv.getContext('2d');
      ctx.font = '600 22px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(28, 32, 38, 0.72)';
      const w = ctx.measureText(city.name).width + 26;
      ctx.beginPath(); ctx.roundRect(128 - w / 2, 10, w, 34, 17); ctx.fill();
      ctx.fillStyle = '#faf6ee';
      ctx.fillText(city.name, 128, 34);
      const tex = new THREE.CanvasTexture(cv);
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
      const p = this.pos(cc.i);
      sp.position.set(p.x, p.y + 2.5, p.z);
      sp.scale.set(6.4, 1.4, 1);
      this.group.add(sp);
      this.labels.push(sp);
    }
  }

  pos(i) {
    const c = this.map.cells[i];
    return new THREE.Vector3((c.c - this.map.W / 2) * CELL, this.topY[i], (c.r - this.map.H / 2) * CELL);
  }

  setPlayerColors(players) {
    this.colors = {};
    for (const p of players) this.colors[p.id] = p.color;
    if (this.bmesh) for (const list of Object.values(this.bmesh)) for (let l = 0; l < 4; l++) list[l].dirty = true;
  }

  setDayPhase(phase) { this.dayPhase = phase; }

  updateDayNight() {
    const p = this.dayPhase || 0; // 0..0.666 día (8 min), 0.666..1.0 noche (4 min)
    const dusk = Math.exp(-Math.pow((p - 0.66) / 0.045, 2)) + Math.exp(-Math.pow((p < 0.1 ? p : p - 1.0) / 0.045, 2));
    const night = Math.min(1, Math.max(0, p < 0.62 ? 0 : p < 0.71 ? (p - 0.62) / 0.09 : p < 0.94 ? 1 : (1 - p) / 0.06));

    this.sun.intensity = 1.9 * (1 - night) + 0.28 * night;
    this.hemi.intensity = 0.85 * (1 - night) + 0.35 * night;

    const sunCol = new THREE.Color('#ffe9c8').lerp(new THREE.Color('#3b5998'), night);
    if (dusk > 0.05) sunCol.lerp(new THREE.Color('#ff7b54'), Math.min(1, dusk * 0.85));
    this.sun.color.copy(sunCol);

    if (this.skyU) {
      const top = new THREE.Color('#9cc7ea').lerp(new THREE.Color('#0f172a'), night);
      const mid = new THREE.Color('#f6efe4').lerp(new THREE.Color('#1e293b'), night);
      const bot = new THREE.Color('#e9dccb').lerp(new THREE.Color('#0f172a'), night);
      if (dusk > 0.05) {
        top.lerp(new THREE.Color('#4c1d95'), Math.min(1, dusk * 0.5));
        mid.lerp(new THREE.Color('#fb7185'), Math.min(1, dusk * 0.75));
      }
      this.skyU.top.value.copy(top);
      this.skyU.mid.value.copy(mid);
      this.skyU.bot.value.copy(bot);
      this.scene.fog.color.copy(mid);
    }
  }

  // actualiza dueño / edificio de una parcela en O(1)
  updateCell(i, owner, type, level, live = false, mine = false) {
    if (!this.map?.cells[i]) return;
    const prevType = this.btype[i], prevOwner = this.owner[i], prevLvl = this.level[i] || 0;
    const lvl = Math.min(3, level || 0);
    this.owner[i] = owner; this.btype[i] = type; this.level[i] = lvl;
    const col = this.baseColor[i].clone();
    if (owner && this.colors[owner]) col.lerp(new THREE.Color(this.colors[owner]), 0.6);
    this.parcels.setColorAt(i, col);
    this.parcels.instanceColor.needsUpdate = true;

    if (prevType && this.bmesh[prevType]?.[prevLvl]) { this.bmesh[prevType][prevLvl].cells.delete(i); this.bmesh[prevType][prevLvl].dirty = true; }
    if (type) { this.bmesh[type][lvl].cells.add(i); this.bmesh[type][lvl].dirty = true; if ((type !== prevType || lvl !== prevLvl) && live) this.spawn.set(i, this.time); }
    if (!!type !== !!prevType && this.treeCells && this.treeCells.has(i)) this.treesDirty = true;
    if (mine && (owner !== prevOwner || type !== prevType)) this.coinBurst(this.pos(i));
  }

  rebuildType(t, l) {
    const bm = this.bmesh[t][l], m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), white = new THREE.Color('#f0ece4');
    let k = 0, animating = false;
    for (const i of bm.cells) {
      const p = this.pos(i);
      sc.set(1, 1, 1);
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

  selectCell(i) {
    this.selectedIdx = i;
    if (i < 0 || !this.map?.cells[i]) { this.selRing.visible = false; return; }
    const p = this.pos(i);
    this.selRing.position.set(p.x, p.y + 0.03, p.z);
    this.selRing.visible = true;
  }

  // cámara suave hacia una parcela (p. ej. al abrirse un remate)
  focusCell(i, dist = 26) {
    if (i < 0 || !this.map?.cells[i]) return;
    const p = this.pos(i);
    this.camGoal = { target: p.clone(), pos: p.clone().add(new THREE.Vector3(dist * 0.45, dist * 0.95, dist)) };
  }

  resetCamera() {
    this.camGoal = { target: new THREE.Vector3(0, 0, 2), pos: new THREE.Vector3(16, 48, 56) };
  }

  coinBurst(origin) {
    const geo = new THREE.CylinderGeometry(0.14, 0.14, 0.05, 10);
    const mat = new THREE.MeshBasicMaterial({ color: '#ffd166' });
    for (let k = 0; k < 10; k++) {
      const m = new THREE.Mesh(geo, mat);
      m.position.copy(origin).add(new THREE.Vector3(0, 0.6, 0));
      const a = (k / 10) * Math.PI * 2;
      m.userData = { v: new THREE.Vector3(Math.cos(a) * 2.2, 4.2 + Math.random() * 2, Math.sin(a) * 2.2), life: 0.9 };
      this.group.add(m);
      this.particles.push(m);
    }
  }

  bindEvents() {
    const dom = this.renderer.domElement;
    let down = null;
    dom.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; this.camGoal = null; });
    dom.addEventListener('pointermove', e => {
      if (!this.parcels) return;
      const r = dom.getBoundingClientRect();
      this.ptr.x = ((e.clientX - r.left) / r.width) * 2 - 1;
      this.ptr.y = -((e.clientY - r.top) / r.height) * 2 + 1;
      this.ray.setFromCamera(this.ptr, this.camera);
      const hit = this.ray.intersectObject(this.parcels)[0];
      const idx = hit && this.map.cells[hit.instanceId] ? hit.instanceId : -1;
      if (idx !== this.hoverIdx) {
        this.hoverIdx = idx;
        dom.style.cursor = idx >= 0 ? 'pointer' : 'grab';
        if (idx >= 0) { const p = this.pos(idx); this.hovRing.position.set(p.x, p.y + 0.025, p.z); this.hovRing.visible = true; }
        else this.hovRing.visible = false;
        this.onHover(idx);
      }
    });
    dom.addEventListener('pointerup', e => {
      if (!down) return;
      const moved = Math.hypot(e.clientX - down[0], e.clientY - down[1]);
      down = null;
      if (moved < 6 && this.hoverIdx >= 0) this.onSelect(this.hoverIdx);
    });
    window.addEventListener('resize', () => {
      const w = this.container.clientWidth, h = this.container.clientHeight;
      this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    });
  }

  animate() {
    requestAnimationFrame(() => this.animate());
    const dt = Math.min(0.05, this.clock.getDelta());
    this.time = (this.time || 0) + dt;
    this.updateDayNight();
    if (this.bmesh) for (const [k, list] of Object.entries(this.bmesh)) for (let l = 0; l < 4; l++) if (list[l].dirty) this.rebuildType(k, l);
    if (this.treesDirty) this.rebuildTrees();

    if (this.camGoal) {
      this.controls.target.lerp(this.camGoal.target, 0.08);
      this.camera.position.lerp(this.camGoal.pos, 0.08);
      if (this.camera.position.distanceTo(this.camGoal.pos) < 0.25) this.camGoal = null;
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.userData.life -= dt;
      p.userData.v.y -= 11 * dt;
      p.position.addScaledVector(p.userData.v, dt);
      p.rotation.y += 8 * dt;
      if (p.userData.life <= 0) { this.group.remove(p); this.particles.splice(i, 1); }
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}
