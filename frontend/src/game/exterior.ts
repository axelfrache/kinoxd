import * as THREE from 'three';
import { instance, type ModelKey } from './assets';

type Prop = (key: ModelKey, x: number, z: number, ry?: number, size?: number | null, collide?: boolean, y?: number) => THREE.Object3D;

/**
 * The night street around the bunker. It is only ever seen through the six windows, so it is pure decor
 * (no colliders). Keep the ground in front of each window clear: zombies spawn 5-9 m out from it and walk
 * straight to it.
 */
export function buildExterior(scene: THREE.Object3D, prop: Prop) {
  const rand = seeded(7);
  const updaters: ((dt: number, t: number) => void)[] = [];

  // ---------- roads: a loop around the compound, and a crossroads fading into the fog ----------
  const tile = (key: ModelKey, x: number, z: number, ry: number) => { const o = instance(key); o.position.set(x, 0, z); o.rotation.y = ry; scene.add(o); };
  const straight = () => (['street', 'street', 'streetCrack', 'streetCrack2'] as const)[Math.floor(rand() * 4)];
  for (let x = -28; x <= 28; x += 8) { tile(straight(), x, -18, Math.PI / 2); tile(straight(), x, 38, Math.PI / 2); }
  for (let z = -10; z <= 30; z += 8) { tile(straight(), -36, z, 0); tile(straight(), 36, z, 0); }
  tile('street4', 36, -18, 0);
  tile('streetTurn', -36, -18, Math.PI); tile('streetTurn', -36, 38, -Math.PI / 2);
  tile('streetTurn', 36, 38, 0);
  for (const x of [44, 52, 60]) tile(straight(), x, -18, Math.PI / 2);
  for (const z of [-26, -34, -42]) tile(straight(), 36, z, 0);

  // ---------- street lights ----------
  const lamp = (x: number, z: number, ry: number, color = 0xffb565) => {
    prop('streetLight', x, z, ry, null, false);
    const l = new THREE.PointLight(color, 30, 20, 1.3);
    l.position.set(x + Math.sin(ry) * 2.6, 6.1, z + Math.cos(ry) * 2.6); scene.add(l);
  };
  lamp(-12, -13.4, Math.PI); lamp(8, -13.4, Math.PI); lamp(26, -13.4, Math.PI); lamp(31.4, 6, -Math.PI / 2);

  // ---------- crossroads ----------
  for (const [x, z, ry] of [[31.4, -13.4, 0], [40.6, -22.6, Math.PI], [40.6, -13.4, Math.PI / 2], [31.4, -22.6, -Math.PI / 2]]) prop('trafficLight', x, z, ry, null, false);

  // ---------- wrecks and debris ----------
  prop('pickup', 11, -20.5, Math.PI / 2 + 0.15, 5.2, false);
  prop('truck', -26, -19, -Math.PI / 2, 7.5, false);
  prop('truckA', 23, -21.6, Math.PI / 2 - 0.25, null, false);
  prop('sports', 39.5, 12, 0.1, 4.6, false);
  prop('pickupA', -22, 9.5, 2.35, null, false);
  prop('sportsCar', -15, 25, 0.45, null, false);
  prop('sportsCar', 30, 33.5, Math.PI / 2 + 0.2, null, false);
  for (const [x, z, ry] of [[-19.6, 7.4, 0.4], [-20.4, 7.9, 1.6], [21, -18.9, 0.9], [-13.2, 23.4, 2.2], [37.6, 9.6, 0.3]]) prop('wheel', x, z, ry, null, false);
  prop('containerR', -20, 15, 0.3, null, false); prop('containerG', -20, 15, 0.25, null, false, 2.6);
  prop('containerG', 9, 18.5, -0.05, null, false); prop('containerR', 15, 22, 1.4, null, false);
  prop('containerG', -27, -26, 0.1, null, false); prop('containerR', 16, -27, -0.08, null, false); prop('containerR', 16, -27, 0.02, null, false, 2.6);
  prop('barrierT', -14, -13.2, 0.1, null, false); prop('barrierT2', 4.5, -13.3, 0, null, false); prop('barrierP', 22, -13.2, 0.3, null, false);
  prop('cone', 23.5, -14.2, 0, null, false); prop('cone', 14.5, -14, 0.6, null, false); prop('hydrant', -6, -13, 0, null, false);
  // roadblock on the east road, left open in front of the warehouse's east window
  for (const z of [-7, -5.6, 5.6, 7]) prop('cone2', 33.5, z, rand() * 3, null, false);
  prop('barrierP', 38.5, -6.5, Math.PI / 2, null, false); prop('barrierT', 38.5, 6.5, Math.PI / 2, null, false);
  prop('waterTower', -34, 26, 0, null, false); prop('sign', -16, -24, 0.2, null, false);
  prop('trash1', -11, 6, 0, null, false); prop('trash2', -11.3, 6.8, 1, null, false); prop('trash1', 27, 4.2, 0, null, false);
  prop('trash2', -24, -14, 0.5, null, false); prop('trash1', 2, -23.5, 2, null, false); prop('trash2', 28.5, 12.2, 0, null, false);
  prop('barrel', 11.5, 10.5, 0, null, false); prop('palletBroken', 17.5, 11, 0.5, 1.3, false);
  prop('wheels', -26, 2, 0.6, 1.0, false); prop('crate', -23.5, 3.2, 0.3, 0.9, false); prop('pallet', 29, -10, 0.4, 1.3, false);
  // old blood trails where the horde comes from
  for (const [x, z, k] of [[1.5, -15, 1], [-15, -1.5, 2], [-6.5, 15, 3], [19, -13, 2], [23, 13.5, 1], [31, 1.5, 3]] as const) {
    const o = instance(('blood' + k) as ModelKey); o.scale.setScalar(0.35 + rand() * 0.2); o.rotation.y = rand() * 6.28; o.position.set(x, 0.015, z); scene.add(o);
  }

  // ---------- fences around the lot ----------
  const chain = chainLinkTexture();
  const fenceMat = new THREE.MeshLambertMaterial({ map: chain, color: 0x9aa0a8, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide });
  const postMat = new THREE.MeshLambertMaterial({ color: 0x55585e });
  const fence = (x1: number, z1: number, x2: number, z2: number, h = 2.3) => {
    const len = Math.hypot(x2 - x1, z2 - z1), ry = Math.atan2(x2 - x1, z2 - z1) - Math.PI / 2;
    const g = new THREE.Group(); g.position.set(x1, 0, z1); g.rotation.y = ry;
    const tex = chain.clone(); tex.repeat.set(len / 0.5, h / 0.5); tex.needsUpdate = true;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(len, h), fenceMat.clone()); (mesh.material as THREE.MeshLambertMaterial).map = tex;
    mesh.position.set(len / 2, h / 2, 0); g.add(mesh);
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, len, 6), postMat); rail.rotation.z = Math.PI / 2; rail.position.set(len / 2, h, 0); g.add(rail);
    for (let d = 0; d <= len + 0.01; d += len / Math.max(1, Math.round(len / 2.5))) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, h + 0.1, 6), postMat); p.position.set(d, (h + 0.1) / 2, 0); g.add(p);
    }
    scene.add(g);
  };
  // north, beyond the street (with a torn-down stretch), west, south and east sides
  fence(-31, -23.2, -6, -23.2); fence(-2, -23.2, 31, -23.2);
  fence(-30.6, -13, -30.6, 33); fence(-30, 33.4, 31, 33.4); fence(41.4, -12, 41.4, 33);

  // ---------- burning barrels ----------
  const flameTex = flameTexture();
  const fire = (x: number, z: number) => {
    prop('barrel', x, z, rand() * 6, null, false);
    const light = new THREE.PointLight(0xff7a2a, 14, 11, 1.6); light.position.set(x, 1.9, z); scene.add(light);
    const flames: THREE.Mesh[] = [];
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 1.1), new THREE.MeshBasicMaterial({ map: flameTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
      m.position.set(x, 1.65, z); m.rotation.y = i * Math.PI / 3; scene.add(m); flames.push(m);
    }
    const seed = rand() * 10;
    updaters.push((_, t) => {
      const f = 0.75 + 0.25 * Math.sin(t * 13 + seed) * Math.sin(t * 7.3 + seed * 2);
      light.intensity = 14 * f;
      flames.forEach((m, i) => { m.scale.set(1 + 0.1 * Math.sin(t * 9 + i), f * (1 + 0.15 * Math.sin(t * 11 + i * 2)), 1); m.position.y = 1.15 + 0.55 * m.scale.y; });
    });
  };
  fire(5, -24.5); fire(-17, 6.5); fire(-11.5, 19.5);

  // ---------- city skyline on the horizon ----------
  buildSkyline(scene, rand);

  return { update: (dt: number, t: number) => { for (const u of updaters) u(dt, t); } };
}

/** Dark packed dirt with patches and gravel, for the ground around the compound (tiled). */
export function groundTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d')!, rand = seeded(3);
  g.fillStyle = '#23241f'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 70; i++) {
    const x = rand() * 256, y = rand() * 256, r = 10 + rand() * 40;
    const tone = rand() < 0.5 ? 'rgba(45,44,36,.35)' : 'rgba(14,16,14,.35)';
    // draw wrapped so the tile is seamless
    for (const dx of [-256, 0, 256]) for (const dy of [-256, 0, 256]) {
      const gr = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r); gr.addColorStop(0, tone); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
    }
  }
  for (let i = 0; i < 1400; i++) { const v = 30 + rand() * 40; g.fillStyle = `rgba(${v},${v},${v - 6},.55)`; g.fillRect(rand() * 256, rand() * 256, 1 + rand() * 1.5, 1 + rand() * 1.5); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

/** Silhouettes of dark buildings with a few lit windows, outside the fog, between the streets and the sky dome. */
function buildSkyline(scene: THREE.Object3D, rand: () => number) {
  const facades = [0, 1, 2].map(i => windowsTexture(rand, i));
  const roof = new THREE.MeshBasicMaterial({ color: 0x080a12, fog: false });
  const cx = 4, cz = 10;
  for (let a = 0; a < Math.PI * 2; a += 0.15 + rand() * 0.12) {
    const r = 92 + rand() * 32, w = 10 + rand() * 16, d = 8 + rand() * 8, h = 9 + rand() * rand() * 30;
    const tex = facades[Math.floor(rand() * facades.length)].clone();
    tex.repeat.set(w / 24, h / 25.6); tex.offset.set(rand(), 0); tex.needsUpdate = true;
    const side = new THREE.MeshBasicMaterial({ map: tex, fog: false });
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [side, side, roof, roof, side, side]);
    b.position.set(cx + Math.cos(a) * r, h / 2 - 0.5, cz + Math.sin(a) * r); b.rotation.y = -a + Math.PI / 2;
    scene.add(b);
  }
}

/** 8 × 8 windows (24 m × 25.6 m at the building scale): dark facade, a few warm or cold lights. */
function windowsTexture(rand: () => number, variant: number) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = ['#0e1222', '#121424', '#0c1019'][variant]; g.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const lit = rand() < 0.09;
    g.fillStyle = lit ? (rand() < 0.75 ? '#e8b866' : '#9fb8e6') : '#161b2e';
    g.fillRect(x * 16 + 4, y * 16 + 4, 8, 9);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.NearestFilter;
  return t;
}

/** One diamond of chain-link mesh (tiled). */
function chainLinkTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const g = c.getContext('2d')!;
  g.strokeStyle = '#ffffff'; g.lineWidth = 2.2;
  g.beginPath(); g.moveTo(0, 16); g.lineTo(16, 0); g.lineTo(32, 16); g.lineTo(16, 32); g.closePath(); g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}

function flameTexture() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 96;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 70, 4, 32, 60, 40);
  grad.addColorStop(0, 'rgba(255,240,180,1)'); grad.addColorStop(0.35, 'rgba(255,150,40,.9)'); grad.addColorStop(1, 'rgba(255,60,0,0)');
  g.fillStyle = grad;
  g.beginPath(); g.moveTo(32, 2); g.bezierCurveTo(58, 40, 60, 80, 32, 94); g.bezierCurveTo(4, 80, 6, 40, 32, 2); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
