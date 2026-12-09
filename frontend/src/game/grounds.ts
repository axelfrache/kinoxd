import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { A, type ModelKey } from './assets';
import type { MapData } from '../maps/format';
import { floorOf } from '../maps/format';
import type { GameWindow } from './world';

/**
 * Night grounds of an old estate around any map: a stone boundary wall with a gate, a flagged path, dead trees,
 * a small graveyard, lanterns and hills on the horizon. Pure decor (no colliders), laid out from the map itself:
 * nothing is put on the building, nor in the lane in front of a window, where the zombies spawn and walk in.
 */
type Prop = (key: ModelKey, x: number, z: number, ry?: number, size?: number | null, collide?: boolean, y?: number) => THREE.Object3D;

export function buildGrounds(scene: THREE.Object3D, map: MapData, windows: GameWindow[], prop: Prop) {
  const rand = seeded(21);
  const rooms = map.rooms.filter(r => floorOf(r) === 0).map(r => r.rect);
  const minX = Math.min(...rooms.map(r => r[0])), minZ = Math.min(...rooms.map(r => r[1]));
  const maxX = Math.max(...rooms.map(r => r[2])), maxZ = Math.max(...rooms.map(r => r[3]));
  const cx = (minX + maxX) / 2, M = 16; // the boundary wall runs M m out from the building
  const lanes = windows.map(w => ({ x: w.out.x, z: w.out.z, nx: -w.n.x, nz: -w.n.z }));
  /** Somewhere decor of radius `r` can stand: off the building, out of every window lane, inside the wall. */
  const clear = (x: number, z: number, r: number) => {
    if (x < minX - M + 1.5 || x > maxX + M - 1.5 || z < minZ - M + 1.5 || z > maxZ + M - 1.5) return false;
    if (rooms.some(q => x > q[0] - 1.8 - r && x < q[2] + 1.8 + r && z > q[1] - 1.8 - r && z < q[3] + 1.8 + r)) return false;
    return lanes.every(l => {
      const dx = x - l.x, dz = z - l.z, along = dx * l.nx + dz * l.nz, side = Math.abs(dx * l.nz - dz * l.nx);
      return along < -r || along > 12 + r || side > 4 + r;
    });
  };
  const path = { x0: cx - 1.4, x1: cx + 1.4, z0: maxZ + 0.5, z1: maxZ + M };
  const onPath = (x: number, z: number, r: number) => x > path.x0 - r - 0.6 && x < path.x1 + r + 0.6 && z > path.z0 - r && z < path.z1 + r;

  // merged geometry per material: hundreds of small pieces cost a handful of draw calls
  const parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
    geo.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
    if (!parts.has(mat)) parts.set(mat, []);
    parts.get(mat)!.push(geo.index ? geo.toNonIndexed() : geo);
  };
  const tex = (key: 'wallStone' | 'floorStone', rx: number, ry: number) => { const t = A.tex[key].clone(); t.repeat.set(rx, ry); t.needsUpdate = true; return t; };
  // a faint bluish emissive stands in for moonlight (a real light would shine into the rooms too)
  const moon = (hex: number) => new THREE.Color(hex);
  const stoneMat = new THREE.MeshLambertMaterial({ map: tex('wallStone', 1, 0.5), color: 0x8a8a8a, emissive: moon(0x14161c) });
  const capMat = new THREE.MeshLambertMaterial({ color: 0x5a5650, emissive: moon(0x14161c) });
  const graveMat = new THREE.MeshLambertMaterial({ color: 0x7a7872, emissive: moon(0x22252e) });
  const barkMat = new THREE.MeshLambertMaterial({ color: 0x241c15, emissive: moon(0x0e1014) });
  const ironMat = new THREE.MeshLambertMaterial({ color: 0x1c1c1f });
  const mossMat = new THREE.MeshLambertMaterial({ color: 0x2c3524, emissive: moon(0x0a0d0a) });

  // ---------- boundary wall, with a gate on the south side ----------
  const wx0 = minX - M, wx1 = maxX + M, wz0 = minZ - M, wz1 = maxZ + M, gate = 2.6, WH = 2.4;
  const wallRun = (x0: number, z0: number, x1: number, z1: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0), alongX = z0 === z1;
    const seg = new THREE.Mesh(new THREE.BoxGeometry(alongX ? len : 0.6, WH, alongX ? 0.6 : len), stoneMat.clone());
    (seg.material as THREE.MeshLambertMaterial).map = tex('wallStone', len / 1.6, WH / 3.2);
    seg.position.set((x0 + x1) / 2, WH / 2, (z0 + z1) / 2); scene.add(seg);
    add(new THREE.BoxGeometry(alongX ? len + 0.2 : 0.8, 0.18, alongX ? 0.8 : len + 0.2), capMat, (x0 + x1) / 2, WH + 0.09, (z0 + z1) / 2);
    const n = Math.max(1, Math.round(len / 6));
    for (let i = 0; i <= n; i++) pillar(x0 + (x1 - x0) * i / n, z0 + (z1 - z0) * i / n, 0.9, WH + 0.5);
  };
  const pillar = (x: number, z: number, w: number, h: number) => {
    add(new THREE.BoxGeometry(w, h, w), capMat, x, h / 2, z);
    add(new THREE.BoxGeometry(w + 0.2, 0.2, w + 0.2), capMat, x, h + 0.1, z);
  };
  wallRun(wx0, wz0, wx1, wz0); wallRun(wx0, wz0, wx0, wz1); wallRun(wx1, wz0, wx1, wz1);
  wallRun(wx0, wz1, cx - gate, wz1); wallRun(cx + gate, wz1, wx1, wz1);
  for (const s of [-1, 1]) {
    pillar(cx + s * gate, wz1, 1.2, 3.4);
    add(new THREE.SphereGeometry(0.4, 8, 6), capMat, cx + s * gate, 3.9, wz1);
    // a gate leaf hanging open: vertical bars between two rails
    const ry = s * 1.1, hx = cx + s * (gate - 0.6);
    const leaf = (d: number, y: number) => [hx - s * Math.cos(ry) * d, y, wz1 - Math.sin(Math.abs(ry)) * d] as const;
    for (let d = 0.15; d < 1.95; d += 0.22) { const [x, , z] = leaf(d, 0); add(new THREE.BoxGeometry(0.05, 2.4, 0.05), ironMat, x, 1.25, z); }
    for (const y of [0.25, 2.2]) { const [x, , z] = leaf(1, y); add(new THREE.BoxGeometry(2, 0.07, 0.07), ironMat, x, y, z, 0, -s * ry); }
  }

  // ---------- flagged path from the gate to the house ----------
  const pathMesh = new THREE.Mesh(new THREE.PlaneGeometry(path.x1 - path.x0, path.z1 - path.z0), new THREE.MeshLambertMaterial({ map: tex('floorStone', (path.x1 - path.x0) / 1.6, (path.z1 - path.z0) / 1.6), color: 0x8c8880 }));
  pathMesh.rotation.x = -Math.PI / 2; pathMesh.position.set(cx, 0.005, (path.z0 + path.z1) / 2); scene.add(pathMesh);

  // ---------- lanterns along the path and at the gate (the only lights outside) ----------
  const lanternLights: THREE.PointLight[] = [];
  const lantern = (x: number, z: number) => {
    add(new THREE.CylinderGeometry(0.06, 0.08, 2.6, 6), ironMat, x, 1.3, z);
    add(new THREE.BoxGeometry(0.34, 0.08, 0.34), ironMat, x, 2.62, z);
    const glow = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.34, 0.26), new THREE.MeshBasicMaterial({ color: 0xffc070 }));
    glow.position.set(x, 2.85, z); scene.add(glow);
    add(new THREE.ConeGeometry(0.24, 0.2, 4), ironMat, x, 3.12, z, 0, Math.PI / 4);
    const l = new THREE.PointLight(0xffb060, 9, 13, 1.4); l.position.set(x, 2.8, z); scene.add(l); lanternLights.push(l);
  };
  lantern(cx - gate - 0.3, wz1 - 1.1); lantern(cx + gate + 0.3, wz1 - 1.1);
  // two more beside the path, wherever they stay out of the window lanes
  let lastZ = path.z1 - 1.1, placed = 0;
  for (let z = path.z1 - 5; z > path.z0 + 2 && placed < 2; z--) {
    const x = [cx - 2.4, cx + 2.4].find(x => clear(x, z, 0.3));
    if (x === undefined || lastZ - z < 5) continue;
    lantern(x, z); lastZ = z; placed++;
  }

  // ---------- dead trees ----------
  const branch = (x: number, y: number, z: number, len: number, r: number, yaw: number, pitch: number, depth: number) => {
    const g = new THREE.CylinderGeometry(r * 0.55, r, len, 5); g.translate(0, len / 2, 0);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
    g.applyQuaternion(q); g.translate(x, y, z);
    if (!parts.has(barkMat)) parts.set(barkMat, []);
    parts.get(barkMat)!.push(g.toNonIndexed());
    if (depth <= 0) return;
    const tip = new THREE.Vector3(0, len, 0).applyQuaternion(q).add(new THREE.Vector3(x, y, z));
    const kids = 2 + Math.floor(rand() * 2);
    for (let i = 0; i < kids; i++) branch(tip.x, tip.y, tip.z, len * (0.55 + rand() * 0.2), r * 0.55, yaw + (rand() - 0.5) * 2.4 + i * 2.1, Math.min(1.1, pitch + 0.05 + rand() * 0.25), depth - 1);
  };
  const tree = (x: number, z: number) => {
    const s = 0.8 + rand() * 0.6, h = 2.6 * s;
    branch(x, 0, z, h, 0.22 * s, rand() * 6, (rand() - 0.5) * 0.15, 0);
    const n = 3 + Math.floor(rand() * 2);
    for (let i = 0; i < n; i++) branch(x, h * (0.6 + rand() * 0.35), z, 1.6 * s, 0.11 * s, i * (6.28 / n) + rand(), 0.3 + rand() * 0.35, 2);
  };
  let trees = 0;
  for (let i = 0; i < 400 && trees < 22; i++) {
    const x = wx0 + 2 + rand() * (wx1 - wx0 - 4), z = wz0 + 2 + rand() * (wz1 - wz0 - 4);
    if (!clear(x, z, 1.6) || onPath(x, z, 1.6)) continue;
    // one in four is a crooked pine (Kenney Graveyard Kit), the rest bare branches
    if (trees % 4 === 3) prop('pine', x, z, rand() * 6, 2.6 + rand(), false); else tree(x, z);
    trees++;
  }
  // jack-o'-lanterns at the gate
  for (const s of [-1, 1]) prop('jackOLantern', cx + s * (gate + 1.1), wz1 - 0.9, s * 0.5 + Math.PI, 0.55, false);

  // ---------- graveyard: rows of headstones in the widest clear corner ----------
  const corners: [number, number, number, number][] = [[wx0 + 2, wz0 + 2, 1, 1], [wx1 - 2, wz0 + 2, -1, 1], [wx0 + 2, wz1 - 2, 1, -1], [wx1 - 2, wz1 - 2, -1, -1]];
  const spots = (c: typeof corners[number]) => {
    const out: [number, number][] = [];
    for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) {
      const x = c[0] + c[2] * (0.8 + i * 1.6), z = c[1] + c[3] * (0.8 + j * 2.2);
      if (clear(x, z, 0.6) && !onPath(x, z, 0.6)) out.push([x, z]);
    }
    return out;
  };
  let yard = corners.map(spots).sort((a, b) => b.length - a.length)[0];
  if (yard.length) {
    // a lantern at the graveyard's corner nearest the house
    const [lx, lz] = yard.reduce((best, s) => Math.hypot(s[0] - cx, s[1] - (minZ + maxZ) / 2) < Math.hypot(best[0] - cx, best[1] - (minZ + maxZ) / 2) ? s : best);
    if (clear(lx + 0.9, lz, 0.3)) lantern(lx + 0.9, lz);
  }
  if (yard.length) {
    // the graveyard's far corner: a crypt, an obelisk at its gate, and a grave dug open with the coffin beside it
    const far = yard.reduce((best, s) => Math.hypot(s[0] - cx, s[1] - (minZ + maxZ) / 2) > Math.hypot(best[0] - cx, best[1] - (minZ + maxZ) / 2) ? s : best);
    const sx = Math.sign(far[0] - cx) || 1, sz = Math.sign(far[1] - (minZ + maxZ) / 2) || 1;
    prop('crypt', far[0] - sx * 0.6, far[1] - sz * 0.2, sz > 0 ? Math.PI : 0, 4.6, false);
    for (const k of [-1, 1]) prop('obelisk', far[0] - sx * (0.6 + k * 2.4), far[1] - sz * 3.2, 0, 0.8, false);
    yard = yard.filter(s => Math.abs(s[0] - far[0]) > 3 || Math.abs(s[1] - far[1]) > 3.4); // no headstone inside the crypt
  }
  let dug = false;
  for (const [x, z] of yard) {
    if (rand() < 0.15) continue;
    if (!dug && rand() < 0.2) {
      dug = true;
      const pit = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.02, 1.6), new THREE.MeshBasicMaterial({ color: 0x0b0906 }));
      pit.position.set(x, 0.012, z + 0.8); scene.add(pit);
      prop('coffinOld', x + 1, z + 0.9, 0.2, 2, false); prop('shovel', x - 0.7, z + 1.5, 1.2, 0.9, false);
      continue;
    }
    const ry = (rand() - 0.5) * 0.25, lean = (rand() - 0.5) * 0.3, kind = rand();
    if (kind < 0.45) {
      add(new THREE.BoxGeometry(0.6, 0.7, 0.14), graveMat, x, 0.35, z, lean, ry);
      add(new THREE.CylinderGeometry(0.3, 0.3, 0.14, 10, 1, false, 0, Math.PI), graveMat, x, 0.7, z, Math.PI / 2 + lean, ry, Math.PI / 2);
    } else if (kind < 0.75) {
      add(new THREE.BoxGeometry(0.14, 1.1, 0.14), graveMat, x, 0.55, z, lean, ry);
      add(new THREE.BoxGeometry(0.6, 0.14, 0.14), graveMat, x, 0.8, z, lean, ry);
    } else add(new THREE.BoxGeometry(0.7, 0.45, 0.2), graveMat, x, 0.22, z, lean * 0.5, ry);
    add(new THREE.BoxGeometry(0.7, 0.08, 1.4), mossMat, x, 0.04, z + 0.8, 0, ry); // the grave in front of its stone
  }

  for (const [mat, geos] of parts) { const m = new THREE.Mesh(mergeGeometries(geos), mat); scene.add(m); }

  // ---------- hills on the horizon (outside the fog) ----------
  const hill = new THREE.MeshBasicMaterial({ color: 0x0a0d14, fog: false });
  const cz = (minZ + maxZ) / 2;
  for (let a = 0; a < Math.PI * 2; a += 0.35 + rand() * 0.25) {
    const r = 125 + rand() * 25, h = 7 + rand() * 13, w = 35 + rand() * 35;
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), hill);
    m.scale.set(w, h, w * 0.6); m.rotation.y = -a; m.position.set(cx + Math.cos(a) * r, -1, cz + Math.sin(a) * r); scene.add(m);
  }

  // lanterns gutter a little
  const seeds = lanternLights.map(() => rand() * 10);
  return { update: (_dt: number, t: number) => lanternLights.forEach((l, i) => { l.intensity = 9 * (0.85 + 0.15 * Math.sin(t * 7 + seeds[i]) * Math.sin(t * 3.1 + seeds[i])); }) };
}

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
