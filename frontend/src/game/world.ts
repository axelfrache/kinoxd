import * as THREE from 'three';
import { A, instance, INK, type ModelKey, type TexKey } from './assets';
import type { WeaponDef } from './weapons';
import { buildExterior, groundTexture } from './exterior';
import type { PerkDef } from './perks';
export type { PerkDef };
import { FACING_VEC, facingYaw, type MapData, type Theme, type Vec2 } from '../maps/format';
import { computeWalls, roomLights, WALL_H, WALL_T, type WallGap, type WallPiece } from '../maps/layout';
export { INK };

const lineMat = new THREE.LineBasicMaterial({ color: INK });
const edgeCache = new Map<THREE.BufferGeometry, THREE.EdgesGeometry>();
export function outlined(geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[]) {
  const m = new THREE.Mesh(geo, mat);
  let e = edgeCache.get(geo);
  if (!e) { e = new THREE.EdgesGeometry(geo, 25); edgeCache.set(geo, e); }
  m.add(new THREE.LineSegments(e, lineMat));
  return m;
}
const PERK_H = 2.3;
/**
 * A perk machine: the vending model with its gold body repainted in the perk's colour and its cyan glass and
 * screen lit in the perk's glow. The texture is a flat palette, so the hue alone tells the parts apart.
 */
function vendingMachine(p: PerkDef) {
  const m = instance('vending');
  const tint = new THREE.Color(p.color), glow = new THREE.Color(p.glow), mats = new Map<THREE.Material, THREE.Material>();
  m.traverse(o => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || mesh.userData.outline) return;
    const src = mesh.material as THREE.MeshLambertMaterial;
    if (!src.map) return;
    let mat = mats.get(src);
    if (!mat) {
      const c = src.clone();
      c.onBeforeCompile = sh => {
        sh.uniforms.uTint = { value: tint }; sh.uniforms.uGlow = { value: glow };
        sh.fragmentShader = 'uniform vec3 uTint;\nuniform vec3 uGlow;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
  {
    vec3 t = diffuseColor.rgb;
    float lum = dot(t, vec3(0.2126, 0.7152, 0.0722));
    float gold = smoothstep(0.2, 0.4, t.r - t.b), cyan = smoothstep(0.2, 0.35, t.b - t.r);
    diffuseColor.rgb = mix(t, uTint * (lum / 0.43) * 1.4, gold);
    diffuseColor.rgb = mix(diffuseColor.rgb, uGlow * 0.35, cyan);
    totalEmissiveRadiance += uGlow * cyan * 0.9;
  }`);
      };
      c.customProgramCacheKey = () => 'perkVending';
      mats.set(src, mat = c);
    }
    mesh.material = mat;
  });
  return m;
}

export function box(w: number, h: number, d: number, color: THREE.ColorRepresentation) {
  return outlined(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color }));
}

export interface Collider { minX: number; maxX: number; minZ: number; maxZ: number; type: string; ref?: unknown; active: boolean }
type XZ = { x: number; z: number };

export function collideCircle(p: XZ, r: number, cols: Collider[], skipWindows: boolean) {
  for (const c of cols) {
    if (!c.active || (skipWindows && c.type === 'window')) continue;
    const cx = Math.max(c.minX, Math.min(p.x, c.maxX)), cz = Math.max(c.minZ, Math.min(p.z, c.maxZ));
    const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
    if (d2 >= r * r) continue;
    if (d2 > 1e-8) { const d = Math.sqrt(d2); p.x += dx / d * (r - d); p.z += dz / d * (r - d); }
    else {
      const l = p.x - c.minX, rr = c.maxX - p.x, t = p.z - c.minZ, b = c.maxZ - p.z, m = Math.min(l, rr, t, b);
      if (m === l) p.x = c.minX - r; else if (m === rr) p.x = c.maxX + r; else if (m === t) p.z = c.minZ - r; else p.z = c.maxZ + r;
    }
  }
}

function worldUV(geo: THREE.BufferGeometry, ox: number, oy: number, oz: number, tw: number, th: number) {
  const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) + ox, y = p.getY(i) + oy, z = p.getZ(i) + oz;
    if (Math.abs(n.getY(i)) > 0.5) uv.setXY(i, x / tw, z / tw);
    else if (Math.abs(n.getX(i)) > 0.5) uv.setXY(i, z / tw * Math.sign(n.getX(i)), y / th);
    else uv.setXY(i, -x / tw * Math.sign(n.getZ(i)), y / th);
  }
  uv.needsUpdate = true;
}
const repeatTex = (key: TexKey, rx: number, ry: number) => { const t = A.tex[key].clone(); t.repeat.set(rx, ry); t.needsUpdate = true; return t; };

const CHALK = 0xf2efe6;

export type RoomId = string;
export interface Room { id: RoomId; name: string; minX: number; maxX: number; minZ: number; maxZ: number; open: boolean }
export interface GameWindow {
  center: THREE.Vector3; n: THREE.Vector3; room: RoomId; count: number; planks: THREE.Mesh[];
  out: THREE.Vector3; in: THREE.Vector3; collider: Collider; blocked?: boolean; setCount(k: number): void;
}
export interface Door {
  mesh: THREE.Group; panel: THREE.Mesh; center: THREE.Vector3; cost: number; open: boolean; a: RoomId; b: RoomId;
  side: Partial<Record<RoomId, THREE.Vector3>>; collider: Collider;
}
export interface WallBuy { def: WeaponDef; pos: THREE.Vector3; group: THREE.Group }
export interface PerkMachine extends PerkDef { pos: THREE.Vector3; group: THREE.Group; light: THREE.PointLight; body: THREE.Object3D; collider: Collider }
interface CeilLight { l: THREE.PointLight; p: THREE.Mesh; base: number; flicker: boolean; t: number }
export interface MysteryBox { pos: THREE.Vector3; chest: THREE.Object3D; light: THREE.PointLight; beam: THREE.Mesh; cost: number }

export interface World {
  colliders: Collider[]; solids: THREE.Object3D[]; windows: GameWindow[]; doors: Door[]; wallBuys: WallBuy[];
  perks: PerkMachine[]; rooms: Room[]; lights: CeilLight[]; blood: THREE.Object3D[];
  room(id: RoomId): Room; roomAt(x: number, z: number): Room | null;
  box: MysteryBox; panelOn: THREE.Material; panelOff: THREE.Material;
  prop(key: ModelKey, x: number, z: number, ry?: number, size?: number | null, collide?: boolean, y?: number): THREE.Object3D;
  addWallBuy(def: WeaponDef, pos: THREE.Vector3, normal: THREE.Vector3): WallBuy;
  addPerk(p: PerkDef, x: number, z: number): PerkMachine;
  /** Takes every perk machine out of the map (Hell mode). */
  removePerks(): void;
  addBlood(x: number, z: number): void;
  openDoor(door: Door): void;
  update(dt: number, t: number): void;
}

/** Look of each room theme: wall texture (and tint), floor, ceiling tint, light colour. */
const THEME_LOOK: Record<Theme, { wall: TexKey; wallTint?: number; floor: TexKey; floorTint?: number; ceil: number; light: number; intensity: number }> = {
  bunker: { wall: 'wallA', floor: 'floorA', ceil: 0xd8d0c0, light: 0xffe0b0, intensity: 16 },
  warehouse: { wall: 'wallB', floor: 'floorB', floorTint: 0xbcbcbc, ceil: 0xa8b0b8, light: 0xdce6ff, intensity: 15 },
  office: { wall: 'wallA2', floor: 'floorA', floorTint: 0xc8c0b0, ceil: 0xe0dccf, light: 0xfff0d8, intensity: 15 },
  concrete: { wall: 'wallOut', wallTint: 0x9a9a9a, floor: 'floorB', floorTint: 0x8a8a8a, ceil: 0x9a9a9a, light: 0xe8eeff, intensity: 14 },
};

/**
 * Builds a map's level under `scene` (a group the game can drop wholesale when another map is played):
 * rooms, walls with their windows and doors, floors, ceilings, lights, props, the mystery box and the decor outside.
 * Perks, wall buys, the Overclock machine and traps are added by the game from the same map.
 */
export function buildWorld(scene: THREE.Object3D, map: MapData): World {
  const W = { colliders: [], solids: [], windows: [], doors: [], wallBuys: [], perks: [], rooms: [], lights: [], blood: [] } as unknown as World;
  const H = WALL_H, T = WALL_T;
  for (const r of map.rooms) W.rooms.push({ id: r.id, name: r.name, minX: r.rect[0], minZ: r.rect[1], maxX: r.rect[2], maxZ: r.rect[3], open: !!r.start });
  W.room = id => W.rooms.find(r => r.id === id)!;
  W.roomAt = (x, z) => W.rooms.find(r => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ) || null;

  const theme = new Map(map.rooms.map(r => [r.id, r.theme]));
  const wallMats = new Map<Theme, THREE.Material>();
  const out = new THREE.MeshLambertMaterial({ map: A.tex.wallOut, color: 0xb8b8b8 });
  const top = new THREE.MeshLambertMaterial({ color: 0x3a3632 });
  const sideMat = (room: string | null) => {
    if (!room) return out;
    const th = theme.get(room)!, L = THEME_LOOK[th];
    if (!wallMats.has(th)) wallMats.set(th, new THREE.MeshLambertMaterial({ map: A.tex[L.wall], color: L.wallTint ?? 0xffffff }));
    return wallMats.get(th)!;
  };
  const col = (x1: number, z1: number, x2: number, z2: number, type = 'wall', ref: unknown = null): Collider => {
    const c = { minX: Math.min(x1, x2), maxX: Math.max(x1, x2), minZ: Math.min(z1, z2), maxZ: Math.max(z1, z2), type, ref, active: true };
    W.colliders.push(c); return c;
  };
  type Rect = [number, number, number, number];
  const wallBox = (x1: number, z1: number, x2: number, z2: number, y0: number, y1: number, mats: THREE.Material[]) => {
    const w = Math.abs(x2 - x1), h = y1 - y0, d = Math.abs(z2 - z1);
    const geo = new THREE.BoxGeometry(w, h, d);
    const cx = (x1 + x2) / 2, cy = (y0 + y1) / 2, cz = (z1 + z2) / 2;
    worldUV(geo, cx, cy, cz, 1.6, H);
    const m = new THREE.Mesh(geo, mats); m.position.set(cx, cy, cz);
    m.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), lineMat));
    scene.add(m); W.solids.push(m); return m;
  };

  function wall(p: WallPiece) {
    const { alongX, c } = p;
    const rect = (a: number, b: number): Rect => alongX ? [a, c - T / 2, b, c + T / 2] : [c - T / 2, a, c + T / 2, b];
    const mats: THREE.Material[] = [out, out, top, top, out, out];
    mats[alongX ? 4 : 0] = sideMat(p.plus); mats[alongX ? 5 : 1] = sideMat(p.minus);
    let cur = p.a;
    for (const g of p.gaps) {
      if (g.a > cur) { const r = rect(cur, g.a); wallBox(...r, 0, H, mats); col(...r); }
      gap(g); cur = g.b;
    }
    if (p.b > cur) { const r = rect(cur, p.b); wallBox(...r, 0, H, mats); col(...r); }

    function gap(g: WallGap) {
      const r = rect(g.a, g.b), mid = (g.a + g.b) / 2, w = g.b - g.a;
      const center = alongX ? new THREE.Vector3(mid, 0, c) : new THREE.Vector3(c, 0, mid);
      const axis = alongX ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
      if (g.type === 'window') {
        const n = axis.clone().multiplyScalar(g.inward!);
        wallBox(...r, 0, 1.0, mats); wallBox(...r, 2.4, H, mats);
        const win = { center, n, room: g.room!, count: 6, planks: [] as THREE.Mesh[],
          out: center.clone().addScaledVector(n, -1.6), in: center.clone().addScaledVector(n, 1.0) } as GameWindow;
        win.collider = col(...r, 'window', win);
        const pm = new THREE.MeshLambertMaterial({ color: 0x8a5a33 });
        for (let i = 0; i < 6; i++) {
          const pl = outlined(alongX ? new THREE.BoxGeometry(w + 0.3, 0.17, 0.07) : new THREE.BoxGeometry(0.07, 0.17, w + 0.3), pm);
          pl.position.copy(center).addScaledVector(n, -0.12); pl.position.y = 1.12 + i * 0.21;
          const tilt = (Math.random() - 0.5) * 0.3;
          if (alongX) pl.rotation.z = tilt; else pl.rotation.x = tilt;
          pl.userData.home = pl.position.clone(); pl.userData.rot = tilt;
          scene.add(pl); win.planks.push(pl);
        }
        win.setCount = k => { win.count = k; win.planks.forEach((pl, i) => pl.visible = i < k); };
        W.windows.push(win);
      } else {
        wallBox(...r, 2.6, H, mats);
        const mesh = new THREE.Group();
        const dm = new THREE.MeshLambertMaterial({ map: repeatTex('door', 2, 1) });
        const panel = outlined(new THREE.BoxGeometry(alongX ? w : 0.2, 2.6, alongX ? 0.2 : w), [top, top, top, top, top, top].map((m, i) => (alongX ? i >= 4 : i <= 1) ? dm : m));
        panel.position.y = 1.3; mesh.add(panel);
        mesh.position.copy(center); scene.add(mesh); W.solids.push(panel);
        const door = { mesh, panel, center, cost: g.cost, open: false, a: g.minus!, b: g.plus!,
          side: { [g.minus!]: center.clone().addScaledVector(axis, -1.0), [g.plus!]: center.clone().addScaledVector(axis, 1.0) } } as Door;
        door.collider = col(...r, 'door', door);
        W.doors.push(door);
      }
    }
  }
  const { pieces } = computeWalls(map);
  pieces.forEach(wall);

  // floors, ceilings & lights
  const plane = (w: number, d: number, mat: THREE.Material, x: number, y: number, z: number, down?: boolean) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
    m.rotation.x = down ? Math.PI / 2 : -Math.PI / 2; m.position.set(x, y, z); scene.add(m); return m;
  };
  const bx = map.rooms.map(r => r.rect);
  const cx = bx.length ? (Math.min(...bx.map(r => r[0])) + Math.max(...bx.map(r => r[2]))) / 2 : 0;
  const cz = bx.length ? (Math.min(...bx.map(r => r[1])) + Math.max(...bx.map(r => r[3]))) / 2 : 0;
  const ground = groundTexture(); ground.repeat.set(260 / 7, 260 / 7);
  plane(260, 260, new THREE.MeshLambertMaterial({ map: ground }), map.exterior === 'street' ? 4 : cx, -0.02, map.exterior === 'street' ? 0 : cz);
  const panelMat = new THREE.MeshBasicMaterial({ map: A.tex.ceilLight });
  const panelOff = new THREE.MeshLambertMaterial({ map: A.tex.ceilLight, color: 0x555555 });
  const ceilLight = (x: number, z: number, color: number, intensity: number) => {
    const p = plane(1.6, 1.6, panelMat, x, H - 0.01, z, true);
    const l = new THREE.PointLight(color, intensity, 16, 1.4); l.position.set(x, H - 0.4, z); scene.add(l);
    W.lights.push({ l, p, base: intensity, flicker: Math.random() < 0.35, t: Math.random() * 10 });
  };
  for (const r of map.rooms) {
    const [x1, z1, x2, z2] = r.rect, w = x2 - x1, d = z2 - z1, mx = (x1 + x2) / 2, mz = (z1 + z2) / 2, L = THEME_LOOK[r.theme];
    plane(w, d, new THREE.MeshLambertMaterial({ map: repeatTex(L.floor, w / 1.6, d / 1.6), color: L.floorTint ?? 0xffffff }), mx, 0, mz);
    plane(w + T, d + T, new THREE.MeshLambertMaterial({ map: repeatTex('ceil', (w + T) / 1.6, (d + T) / 1.6), color: L.ceil }), mx, H, mz, true);
    for (const [x, z] of roomLights(r)) ceilLight(x, z, L.light, L.intensity);
  }
  W.panelOn = panelMat; W.panelOff = panelOff;

  // props
  const prop = (key: ModelKey, x: number, z: number, ry = 0, size: number | null = null, collide = true, y = 0) => {
    const o = instance(key); if (size) { const b = new THREE.Box3().setFromObject(o), s = new THREE.Vector3(); b.getSize(s); o.scale.multiplyScalar(size / Math.max(s.x, s.z)); }
    o.rotation.y = ry; o.position.set(x, y, z); scene.add(o);
    if (collide) {
      o.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(o);
      col(b.min.x + 0.05, b.min.z + 0.05, b.max.x - 0.05, b.max.z - 0.05);
      const hb = new THREE.Mesh(new THREE.BoxGeometry(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z), new THREE.MeshBasicMaterial({ visible: false }));
      b.getCenter(hb.position); scene.add(hb); W.solids.push(hb);
    }
    return o;
  };
  W.prop = prop;
  for (const o of map.objects) if (o.kind === 'prop') prop(o.model as ModelKey, o.at[0], o.at[1], o.rot ?? 0, o.size ?? null, o.collide ?? true, o.y ?? 0);

  // night street around the compound (decor only)
  const exterior = map.exterior === 'street' ? buildExterior(scene, prop) : { update() {} };

  // mystery box spot (a map always has one: the validator makes sure of it)
  const bo = map.objects.find(o => o.kind === 'box') ?? { kind: 'box' as const, at: [0, 0] as Vec2, facing: 'S' as const };
  const [bxp, bzp] = bo.at, fv = FACING_VEC[bo.facing];
  const chest = prop('chest', bxp, bzp, facingYaw(bo.facing), 1.4);
  const boxLight = new THREE.PointLight(0x6fd0ff, 4, 5, 1.5); boxLight.position.set(bxp + fv[0] * 0.25, 1.2, bzp + fv[1] * 0.25); scene.add(boxLight);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.6, 9, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0x6fd0ff, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  beam.position.set(bxp, 4.5, bzp); scene.add(beam);
  W.box = { pos: new THREE.Vector3(bxp, 0, bzp), chest, light: boxLight, beam, cost: 950 };

  W.addWallBuy = (def, pos, normal) => {
    const g = new THREE.Group(); g.position.copy(pos); g.lookAt(pos.clone().add(normal));
    const frame = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(1.5, 0.75)), new THREE.LineBasicMaterial({ color: CHALK }));
    g.add(frame);
    const gun = instance(def.model!); gun.rotation.y = Math.PI / 2;
    const b = new THREE.Box3().setFromObject(gun), s = new THREE.Vector3(), c = new THREE.Vector3(); b.getSize(s);
    gun.scale.multiplyScalar(1.15 / s.x); b.setFromObject(gun); b.getCenter(c); gun.position.set(-c.x, -c.y, 0.08);
    g.add(gun); scene.add(g);
    const wb = { def, pos: pos.clone(), group: g };
    W.wallBuys.push(wb); return wb;
  };

  W.addPerk = (p, x, z) => {
    const g = new THREE.Group(); g.position.set(x, 0, z);
    // back against the nearest wall, front (the model's +Z) toward the room
    scene.updateMatrixWorld(); // nothing has been rendered yet: the walls' world matrices are still unset
    const ray = new THREE.Raycaster(), from = new THREE.Vector3(x, 1, z), walls = W.solids.filter(o => !W.perks.some(pk => pk.body === o));
    let face = new THREE.Vector3(0, 0, 1), best = Infinity;
    for (const d of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      ray.set(from, new THREE.Vector3(d[0], 0, d[1])); ray.far = 4;
      const h = ray.intersectObjects(walls, false)[0];
      if (h && h.distance < best) { best = h.distance; face = new THREE.Vector3(-d[0], 0, -d[1]); }
    }
    const holder = new THREE.Group(); holder.rotation.y = Math.atan2(face.x, face.z); g.add(holder);
    const m = vendingMachine(p);
    const b = new THREE.Box3().setFromObject(m), s = new THREE.Vector3(), c = new THREE.Vector3(); b.getSize(s);
    m.scale.multiplyScalar(PERK_H / s.y); b.setFromObject(m); b.getCenter(c); b.getSize(s);
    m.position.set(-c.x, -b.min.y, -c.z); holder.add(m);
    const body = new THREE.Mesh(new THREE.BoxGeometry(s.x, s.y, s.z), new THREE.MeshBasicMaterial({ visible: false }));
    body.position.y = s.y / 2; holder.add(body);
    const l = new THREE.PointLight(p.glow, 6, 5, 1.5); l.position.set(0, 1.6, s.z / 2 + 0.4); holder.add(l);
    scene.add(g); W.solids.push(body);
    const hw = (face.x ? s.z : s.x) / 2, hd = (face.x ? s.x : s.z) / 2;
    const collider = col(x - hw, z - hd, x + hw, z + hd);
    const pk = { ...p, pos: new THREE.Vector3(x, 0, z), group: g, light: l, body, collider };
    W.perks.push(pk); return pk;
  };

  W.removePerks = () => {
    for (const p of W.perks) {
      scene.remove(p.group); p.collider.active = false;
      const i = W.solids.indexOf(p.body); if (i >= 0) W.solids.splice(i, 1);
    }
    W.perks.length = 0;
  };

  W.addBlood = (x, z) => {
    const o = instance(('blood' + (1 + Math.floor(Math.random() * 3))) as ModelKey);
    o.scale.setScalar(0.25 + Math.random() * 0.2); o.rotation.y = Math.random() * 6.28; o.position.set(x, 0.012 + W.blood.length * 0.0002, z);
    scene.add(o); W.blood.push(o);
    if (W.blood.length > 30) scene.remove(W.blood.shift()!);
  };

  W.openDoor = door => {
    door.open = true; door.collider.active = false;
    const i = W.solids.indexOf(door.panel); if (i >= 0) W.solids.splice(i, 1);
    W.room(door.a).open = true; W.room(door.b).open = true;
  };

  W.update = (dt, t) => {
    for (const d of W.doors) if (d.open && d.mesh.visible) {
      d.mesh.position.y -= dt * 2.2;
      if (d.mesh.position.y < -2.7) d.mesh.visible = false;
    }
    for (const p of W.perks) p.light.intensity = 5 + Math.sin(t * 3 + p.pos.x) * 1.5;
    for (const L of W.lights) {
      if (!L.flicker) continue;
      L.t -= dt;
      if (L.t <= 0) { const off = L.l.intensity > 0 && Math.random() < 0.5; L.l.intensity = off ? 0 : L.base; L.p.material = off ? panelOff : panelMat; L.t = off ? 0.05 + Math.random() * 0.15 : 0.5 + Math.random() * 6; }
    }
    (W.box.beam.material as THREE.MeshBasicMaterial).opacity = 0.1 + Math.sin(t * 2) * 0.04;
    exterior.update(dt, t);
  };
  return W;
}
