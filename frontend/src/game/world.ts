import * as THREE from 'three';
import { A, instance, INK, RECENTER, type ModelKey, type TexKey } from './assets';
import type { WeaponDef } from './weapons';
import { buildExterior, groundTexture } from './exterior';
import { buildGrounds } from './grounds';
import type { PerkDef } from './perks';
export type { PerkDef };
import { FACING_VEC, facingYaw, floorOf, STAIRS, type MapData, type Theme, type Vec2 } from '../maps/format';
import { computeWalls, FLOOR_H, floorY, insideRect, mapVoids, overlapRect, roomLights, stairsGeom, stairsRooms, WALL_H, WALL_T, type WallGap, type WallPiece } from '../maps/layout';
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

/** A box that blocks movement: its extent on the ground, and (when set) the heights it spans. */
export interface Collider { minX: number; maxX: number; minZ: number; maxZ: number; y0?: number; y1?: number; type: string; ref?: unknown; active: boolean }
type XZ = { x: number; z: number; y?: number };

/**
 * Pushes a circle of radius `r` out of the colliders. Only colliders that overlap the heights `p.y + lo` to
 * `p.y + hi` count (a body by default), so walls of another floor do not get in the way.
 */
export function collideCircle(p: XZ, r: number, cols: Collider[], skipWindows: boolean, lo = 0.3, hi = 1.7) {
  const y = p.y ?? 0;
  for (const c of cols) {
    if (!c.active || (skipWindows && c.type === 'window')) continue;
    if (c.y0 !== undefined && (y + hi <= c.y0 + 0.05 || y + lo >= c.y1!)) continue;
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
export interface Room { id: RoomId; name: string; minX: number; maxX: number; minZ: number; maxZ: number; open: boolean; floor: number; y: number }
export interface GameWindow {
  center: THREE.Vector3; n: THREE.Vector3; room: RoomId; count: number; planks: THREE.Mesh[];
  out: THREE.Vector3; in: THREE.Vector3; collider: Collider; blocked?: boolean; setCount(k: number): void;
}
export interface Door {
  mesh: THREE.Group; panel: THREE.Mesh; center: THREE.Vector3; cost: number; open: boolean; a: RoomId; b: RoomId;
  side: Partial<Record<RoomId, THREE.Vector3>>; collider: Collider;
  /** Stairs: the flight this gate closes (the door links the room at its foot to the room above). */
  stairs?: Stairs;
}
/** A flight of stairs: a ramp from `foot` (floor `floor`) to `head` (the floor above), walled on its sides. */
export interface Stairs {
  rect: [number, number, number, number]; floor: number; base: number; dir: Vec2; low: Vec2;
  foot: THREE.Vector3; head: THREE.Vector3; lower: RoomId; upper: RoomId; door: Door;
  /** Height of the steps at (x, z) (inside the flight). */
  heightAt(x: number, z: number): number;
}
export interface WallBuy { def: WeaponDef; pos: THREE.Vector3; group: THREE.Group }
export interface PerkMachine extends PerkDef { pos: THREE.Vector3; group: THREE.Group; light: THREE.PointLight; body: THREE.Object3D; collider: Collider }
interface CeilLight { l: THREE.PointLight; p: THREE.Mesh; base: number; flicker: boolean; t: number }
export interface MysteryBox { pos: THREE.Vector3; chest: THREE.Object3D; light: THREE.PointLight; beam: THREE.Mesh; cost: number }

export interface World {
  colliders: Collider[]; solids: THREE.Object3D[]; windows: GameWindow[]; doors: Door[]; wallBuys: WallBuy[];
  perks: PerkMachine[]; rooms: Room[]; lights: CeilLight[]; blood: THREE.Object3D[];
  stairs: Stairs[];
  /** The flights as obstacles, for zombies that are not taking them. */
  stairBlocks: Collider[];
  /** Voids upstairs as obstacles for zombies (they take the stairs, even where players may drop). */
  voidBlocks: Collider[];
  /** The floor of floor `f` is open at (x, z) (stairs climbing through it, or a void). */
  holeAt(x: number, z: number, f: number): boolean;
  room(id: RoomId): Room;
  /** Room at (x, z) on the floor of a body standing at height `y` (ground floor by default). */
  roomAt(x: number, z: number, y?: number): Room | null;
  /** Height of what you would stand on at (x, z), coming from height `y`: floors, steps or the ground. */
  groundAt(x: number, z: number, y: number): number;
  /** Flight of stairs under (x, z) for a body at height `y`, if any. */
  stairsAt(x: number, z: number, y: number): Stairs | null;
  box: MysteryBox; panelOn: THREE.Material; panelOff: THREE.Material;
  prop(key: ModelKey, x: number, z: number, ry?: number, size?: number | null, collide?: boolean, y?: number): THREE.Object3D;
  addWallBuy(def: WeaponDef, pos: THREE.Vector3, normal: THREE.Vector3): WallBuy;
  addPerk(p: PerkDef, x: number, z: number, y?: number): PerkMachine;
  /** Takes every perk machine out of the map (Hell mode). */
  removePerks(): void;
  addBlood(x: number, z: number, y?: number): void;
  openDoor(door: Door): void;
  update(dt: number, t: number): void;
}

/** Look of each room theme: wall texture (and tint), floor, ceiling tint, light colour. */
const THEME_LOOK: Record<Theme, { wall: TexKey; wallTint?: number; floor: TexKey; floorTint?: number; ceil: number; ceilTex?: TexKey; door?: TexKey; trim?: TexKey; rail?: number; light: number; intensity: number }> = {
  bunker: { wall: 'wallA', floor: 'floorA', ceil: 0xd8d0c0, light: 0xffe0b0, intensity: 16 },
  warehouse: { wall: 'wallB', floor: 'floorB', floorTint: 0xbcbcbc, ceil: 0xa8b0b8, light: 0xdce6ff, intensity: 15 },
  office: { wall: 'wallA2', floor: 'floorA', floorTint: 0xc8c0b0, ceil: 0xe0dccf, light: 0xfff0d8, intensity: 15 },
  concrete: { wall: 'wallOut', wallTint: 0x9a9a9a, floor: 'floorB', floorTint: 0x8a8a8a, ceil: 0x9a9a9a, light: 0xe8eeff, intensity: 14 },
  manor: { wall: 'wallManor', floor: 'floorManor', ceil: 0xffffff, ceilTex: 'ceilManor', door: 'doorWood', trim: 'wallStone', rail: 0x3a2416, light: 0xffc98a, intensity: 14 },
  stone: { wall: 'wallStone', floor: 'floorStone', ceil: 0xffffff, ceilTex: 'ceilManor', door: 'doorWood', trim: 'wallStone', rail: 0x3a2416, light: 0xffd2a0, intensity: 15 },
};

/**
 * Builds a map's level under `scene` (a group the game can drop wholesale when another map is played):
 * rooms, walls with their windows and doors, floors, ceilings, lights, props, the mystery box and the decor outside.
 * Perks, wall buys, the Overclock machine and traps are added by the game from the same map.
 */
export function buildWorld(scene: THREE.Object3D, map: MapData): World {
  const W = { colliders: [], solids: [], windows: [], doors: [], wallBuys: [], perks: [], rooms: [], lights: [], blood: [], stairs: [], stairBlocks: [], voidBlocks: [] } as unknown as World;
  const H = WALL_H, T = WALL_T;
  for (const r of map.rooms) W.rooms.push({ id: r.id, name: r.name, minX: r.rect[0], minZ: r.rect[1], maxX: r.rect[2], maxZ: r.rect[3], open: !!r.start, floor: floorOf(r), y: floorY(floorOf(r)) });
  W.room = id => W.rooms.find(r => r.id === id)!;
  const inRoom = (r: Room, x: number, z: number) => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ;
  W.roomAt = (x, z, y = 0) => {
    let best: Room | null = null;
    for (const r of W.rooms) if (r.y <= y + 1 && inRoom(r, x, z) && (!best || r.y > best.y)) best = r;
    return best;
  };
  const voids = mapVoids(map);
  const holeAt = W.holeAt = (x, z, f) => W.stairs.some(s => s.floor + 1 === f && insideRect(s.rect, x, z)) || voids.some(v => v.floor === f && insideRect(v.rect, x, z));
  W.groundAt = (x, z, y) => {
    const lim = y + 0.55; // what is no higher than a step up
    let g = 0;
    for (const r of W.rooms) if (r.y > g && r.y <= lim && inRoom(r, x, z) && !holeAt(x, z, r.floor)) g = r.y;
    for (const s of W.stairs) if (insideRect(s.rect, x, z)) { const h = s.heightAt(x, z); if (h > g && h <= lim) g = h; }
    return g;
  };
  W.stairsAt = (x, z, y) => W.stairs.find(s => insideRect(s.rect, x, z) && y > s.base - 0.3 && y < s.base + FLOOR_H - 0.05) ?? null;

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
  /** Door leaf between two rooms: the first themed one wins (a manor door on the hall side of a bunker door looks wrong). */
  const doorTex = (a: string, b: string): TexKey => THEME_LOOK[theme.get(a)!]?.door ?? THEME_LOOK[theme.get(b)!]?.door ?? 'door';
  /** Floor everything built next stands on (walls, props, machines). */
  let base = 0;
  const col = (x1: number, z1: number, x2: number, z2: number, type = 'wall', ref: unknown = null, y0 = base, y1 = base + H): Collider => {
    const c = { minX: Math.min(x1, x2), maxX: Math.max(x1, x2), minZ: Math.min(z1, z2), maxZ: Math.max(z1, z2), y0, y1, type, ref, active: true };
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
    base = floorY(p.floor);
    // upstairs, a hair above the ceiling below, so their undersides do not flicker into it where they stand over a room
    const y0 = p.floor ? base + 0.01 : base;
    let cur = p.a;
    for (const g of p.gaps) {
      if (g.a > cur) { const r = rect(cur, g.a); wallBox(...r, y0, base + H, mats); col(...r); }
      gap(g); cur = g.b;
    }
    if (p.b > cur) { const r = rect(cur, p.b); wallBox(...r, y0, base + H, mats); col(...r); }

    function gap(g: WallGap) {
      const r = rect(g.a, g.b), mid = (g.a + g.b) / 2, w = g.b - g.a;
      const center = alongX ? new THREE.Vector3(mid, base, c) : new THREE.Vector3(c, base, mid);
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
        wallBox(...r, base + 2.6, base + H, mats);
        const mesh = new THREE.Group();
        const dm = new THREE.MeshLambertMaterial({ map: repeatTex(doorTex(g.minus!, g.plus!), 2, 1) });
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
  base = 0;

  // floors, ceilings & lights
  const plane = (w: number, d: number, mat: THREE.Material, x: number, y: number, z: number, down?: boolean) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
    m.rotation.x = down ? Math.PI / 2 : -Math.PI / 2; m.position.set(x, y, z); scene.add(m); return m;
  };
  const bx = map.rooms.map(r => r.rect);
  const cx = bx.length ? (Math.min(...bx.map(r => r[0])) + Math.max(...bx.map(r => r[2]))) / 2 : 0;
  const cz = bx.length ? (Math.min(...bx.map(r => r[1])) + Math.max(...bx.map(r => r[3]))) / 2 : 0;
  const ground = groundTexture(); ground.repeat.set(260 / 7, 260 / 7);
  plane(260, 260, new THREE.MeshLambertMaterial({ map: ground, color: map.exterior === 'grounds' ? 0x8a9a74 : 0xffffff }), map.exterior === 'street' ? 4 : cx, -0.02, map.exterior === 'street' ? 0 : cz);
  const panelMat = new THREE.MeshBasicMaterial({ map: A.tex.ceilLight });
  const panelOff = new THREE.MeshLambertMaterial({ map: A.tex.ceilLight, color: 0x555555 });
  const ceilLight = (x: number, z: number, y: number, color: number, intensity: number) => {
    const p = plane(1.6, 1.6, panelMat, x, y + H - 0.01, z, true);
    const l = new THREE.PointLight(color, intensity, 16, 1.4); l.position.set(x, y + H - 0.4, z); scene.add(l);
    W.lights.push({ l, p, base: intensity, flicker: Math.random() < 0.35, t: Math.random() * 10 });
  };
  const flights = map.objects.flatMap(o => o.kind === 'stairs' ? [stairsGeom(o)] : []);
  type R4 = [number, number, number, number];
  /**
   * A floor (facing up) or ceiling (facing down) over `rect`, open over the holes (stairwells, voids): the rectangle is
   * cut into a grid on the holes' edges and the cells outside every hole are kept. Texture coordinates are in metres.
   */
  const slab = (rect: R4, holes: R4[], y: number, mat: THREE.Material, down: boolean) => {
    const cut = holes.map(h => [Math.max(h[0], rect[0]), Math.max(h[1], rect[1]), Math.min(h[2], rect[2]), Math.min(h[3], rect[3])] as R4).filter(h => h[0] < h[2] && h[1] < h[3]);
    const xs = [...new Set([rect[0], rect[2], ...cut.flatMap(h => [h[0], h[2]])])].sort((a, b) => a - b);
    const zs = [...new Set([rect[1], rect[3], ...cut.flatMap(h => [h[1], h[3]])])].sort((a, b) => a - b);
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < zs.length - 1; j++) {
      const ax = xs[i], bx = xs[i + 1], az = zs[j], bz = zs[j + 1], mx = (ax + bx) / 2, mz = (az + bz) / 2;
      if (cut.some(h => insideRect(h, mx, mz))) continue;
      const n = pos.length / 3;
      for (const [x, z] of [[ax, az], [bx, az], [bx, bz], [ax, bz]]) { pos.push(x, 0, z); uv.push(x, z); }
      if (down) idx.push(n, n + 1, n + 2, n, n + 2, n + 3); else idx.push(n, n + 2, n + 1, n, n + 3, n + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx); geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat); m.position.y = y; scene.add(m); return m;
  };
  for (const r of map.rooms) {
    const [x1, z1, x2, z2] = r.rect, f = floorOf(r), y = floorY(f), L = THEME_LOOK[r.theme];
    // floor `from` + 1 is open over the stairs that start on floor `from`, and over the voids of floor `from` + 1
    const holesIn = (from: number) => [
      ...flights.filter(g => g.floor === from && overlapRect(r.rect, g.rect)).map(g => g.rect),
      ...voids.filter(v => v.floor === from + 1 && overlapRect(r.rect, v.rect)).map(v => v.rect),
    ];
    const floorMat = new THREE.MeshLambertMaterial({ map: repeatTex(L.floor, 1 / 1.6, 1 / 1.6), color: L.floorTint ?? 0xffffff });
    // upstairs, a hair above the tops of the walls below (same height: the two would flicker into each other)
    const fl = slab(r.rect, holesIn(f - 1), f ? y + 0.01 : y, floorMat, false);
    if (f) {
      // bullets from below stop at an invisible two-sided copy (the floor itself only shows its top)
      const stop = new THREE.Mesh(fl.geometry, new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide }));
      stop.position.y = y; scene.add(stop); W.solids.push(stop);
      // the underside shows only where no room below has its own ceiling (an overhang): never both at the same height
      const below = map.rooms.filter(b => floorOf(b) === f - 1).map(b => [b.rect[0] - T / 2, b.rect[1] - T / 2, b.rect[2] + T / 2, b.rect[3] + T / 2] as R4);
      slab(r.rect, [...holesIn(f - 1), ...below], y, new THREE.MeshLambertMaterial({ map: repeatTex(L.ceilTex ?? 'ceil', 1 / 1.6, 1 / 1.6), color: L.ceil }), true);
    }
    slab([x1 - T / 2, z1 - T / 2, x2 + T / 2, z2 + T / 2], holesIn(f), y + H, new THREE.MeshLambertMaterial({ map: repeatTex(L.ceilTex ?? 'ceil', 1 / 1.6, 1 / 1.6), color: L.ceil }), true);
    for (const [x, z] of roomLights(r)) {
      // no lamp over a stairwell or a void (there is no ceiling there)
      if (flights.some(g => g.floor === f && insideRect(g.rect, x, z, 0.8)) || voids.some(v => v.floor === f + 1 && insideRect(v.rect, x, z, 0.8))) continue;
      ceilLight(x, z, y, L.light, L.intensity);
    }
  }
  W.panelOn = panelMat; W.panelOff = panelOff;

  // props
  const prop = (key: ModelKey, x: number, z: number, ry = 0, size: number | null = null, collide = true, y = 0) => {
    let o = instance(key);
    if (RECENTER.has(key)) {
      const c = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3()), g = new THREE.Group();
      o.position.set(-c.x, 0, -c.z); g.add(o); o = g;
    }
    if (size) { const b = new THREE.Box3().setFromObject(o), s = new THREE.Vector3(); b.getSize(s); o.scale.multiplyScalar(size / Math.max(s.x, s.z)); }
    o.rotation.y = ry; o.position.set(x, y, z); scene.add(o);
    if (collide) {
      o.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(o), f = Math.max(0, Math.floor((y + 0.01) / FLOOR_H)) * FLOOR_H;
      col(b.min.x + 0.05, b.min.z + 0.05, b.max.x - 0.05, b.max.z - 0.05, 'wall', null, f, f + H);
      const hb = new THREE.Mesh(new THREE.BoxGeometry(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z), new THREE.MeshBasicMaterial({ visible: false }));
      b.getCenter(hb.position); scene.add(hb); W.solids.push(hb);
    }
    return o;
  };
  W.prop = prop;
  for (const o of map.objects) if (o.kind === 'prop') prop(o.model as ModelKey, o.at[0], o.at[1], o.rot ?? 0, o.size ?? null, o.collide ?? true, floorY(floorOf(o)) + (o.y ?? 0));

  // night street around the compound (decor only)
  const exterior = map.exterior === 'street' ? buildExterior(scene, prop) : map.exterior === 'grounds' ? buildGrounds(scene, map, W.windows, prop) : { update() {} };

  // mystery box spot (a map always has one: the validator makes sure of it)
  const bo = map.objects.find(o => o.kind === 'box') ?? { kind: 'box' as const, at: [0, 0] as Vec2, facing: 'S' as const };
  const [bxp, bzp] = bo.at, fv = FACING_VEC[bo.facing], by = floorY(floorOf(bo));
  const chest = prop('chest', bxp, bzp, facingYaw(bo.facing), 1.4, true, by);
  const boxLight = new THREE.PointLight(0x6fd0ff, 4, 5, 1.5); boxLight.position.set(bxp + fv[0] * 0.25, by + 1.2, bzp + fv[1] * 0.25); scene.add(boxLight);
  // the beam rises out of the roof, unless a room upstairs is over the box
  const roofed = map.rooms.some(r => floorOf(r) === floorOf(bo) + 1 && bxp >= r.rect[0] && bxp <= r.rect[2] && bzp >= r.rect[1] && bzp <= r.rect[3]);
  const beamH = roofed ? H - 0.05 : 9;
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.6, beamH, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0x6fd0ff, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  beam.position.set(bxp, by + beamH / 2, bzp); scene.add(beam);
  W.box = { pos: new THREE.Vector3(bxp, by, bzp), chest, light: boxLight, beam, cost: 950 };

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

  W.addPerk = (p, x, z, y = 0) => {
    const g = new THREE.Group(); g.position.set(x, y, z);
    // back against the nearest wall, front (the model's +Z) toward the room
    scene.updateMatrixWorld(); // nothing has been rendered yet: the walls' world matrices are still unset
    const ray = new THREE.Raycaster(), from = new THREE.Vector3(x, y + 1, z), walls = W.solids.filter(o => !W.perks.some(pk => pk.body === o));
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
    const collider = col(x - hw, z - hd, x + hw, z + hd, 'wall', null, y, y + H);
    const pk = { ...p, pos: new THREE.Vector3(x, y, z), group: g, light: l, body, collider };
    W.perks.push(pk); return pk;
  };

  W.removePerks = () => {
    for (const p of W.perks) {
      scene.remove(p.group); p.collider.active = false;
      const i = W.solids.indexOf(p.body); if (i >= 0) W.solids.splice(i, 1);
    }
    W.perks.length = 0;
  };

  W.addBlood = (x, z, y = 0) => {
    const o = instance(('blood' + (1 + Math.floor(Math.random() * 3))) as ModelKey);
    o.scale.setScalar(0.25 + Math.random() * 0.2); o.rotation.y = Math.random() * 6.28; o.position.set(x, W.groundAt(x, z, y) + 0.012 + W.blood.length * 0.0002, z);
    scene.add(o); W.blood.push(o);
    if (W.blood.length > 30) scene.remove(W.blood.shift()!);
  };

  /** Rooms linked by open doors and stairs open together. */
  const spreadOpen = () => {
    for (let grew = true; grew;) {
      grew = false;
      for (const d of W.doors) if (d.open && W.room(d.a).open !== W.room(d.b).open) { W.room(d.a).open = W.room(d.b).open = true; grew = true; }
    }
  };
  W.openDoor = door => {
    door.open = true; door.collider.active = false;
    const i = W.solids.indexOf(door.panel); if (i >= 0) W.solids.splice(i, 1);
    W.room(door.a).open = true; W.room(door.b).open = true;
    spreadOpen();
  };
  for (const o of map.objects) if (o.kind === 'stairs') buildStairs(o);
  spreadOpen();
  for (const v of voids) buildVoid(v);

  /** The edge of a void: a slab edge under the floor, and a railing on the sides away from the room's walls (unless players may drop). */
  function buildVoid(v: ReturnType<typeof mapVoids>[number]) {
    const y = floorY(v.floor), [x1, z1, x2, z2] = v.rect, rr = v.room.rect, t = 0.08;
    const look = THEME_LOOK[v.room.theme];
    const edgeMat = new THREE.MeshLambertMaterial({ color: 0x5a544c });
    const railMat = new THREE.MeshLambertMaterial({ color: look.rail ?? 0x2b2b2b });
    const add = (ax: number, az: number, bx: number, bz: number, ya: number, yb: number, mat: THREE.Material) => {
      const m = outlined(new THREE.BoxGeometry(Math.max(t, bx - ax), yb - ya, Math.max(t, bz - az)), mat);
      m.position.set((ax + bx) / 2, (ya + yb) / 2, (az + bz) / 2); scene.add(m); return m;
    };
    const edges: [number, number, number, number, boolean][] = [ // ax, az, bx, bz, against a wall
      [x1, z1, x2, z1, Math.abs(z1 - rr[1]) < 1e-3], [x1, z2, x2, z2, Math.abs(z2 - rr[3]) < 1e-3],
      [x1, z1, x1, z2, Math.abs(x1 - rr[0]) < 1e-3], [x2, z1, x2, z2, Math.abs(x2 - rr[2]) < 1e-3],
    ];
    for (const [ax, az, bx, bz, wall] of edges) {
      if (wall) continue;
      add(ax - t / 2, az - t / 2, bx + t / 2, bz + t / 2, y - 0.3, y, edgeMat); // thickness of the floor
      if (v.drop) continue;
      // railing: posts every metre or so and a handrail, one solid collider for the floor it stands on
      const len = Math.hypot(bx - ax, bz - az), posts = Math.max(1, Math.round(len / 1.2));
      for (let i = 0; i <= posts; i++) { const k = i / posts, px = ax + (bx - ax) * k, pz = az + (bz - az) * k; add(px - 0.05, pz - 0.05, px + 0.05, pz + 0.05, y, y + 1.0, railMat); }
      W.solids.push(add(ax - 0.06, az - 0.06, bx + 0.06, bz + 0.06, y + 0.95, y + 1.05, railMat));
      add(ax - 0.03, az - 0.03, bx + 0.03, bz + 0.03, y + 0.45, y + 0.5, railMat);
      col(ax - t, az - t, bx + t, bz + t, 'wall', null, y - 0.2, y + 1.1);
    }
    W.voidBlocks.push({ minX: x1, minZ: z1, maxX: x2, maxZ: z2, y0: y - 0.3, y1: y + FLOOR_H, type: 'void', active: true });
  }

  /** A flight of stairs: steps on a solid block, side walls with a handrail, a railing round the hole upstairs, and a gate when it has a price. */
  function buildStairs(o: Extract<MapData['objects'][number], { kind: 'stairs' }>) {
    const g = stairsGeom(o), { lower, upper } = stairsRooms(map, o);
    if (!lower || !upper) return; // the validator rules this out
    const y0 = floorY(g.floor), [dx, dz] = g.dir, L = STAIRS.length, Wd = STAIRS.width, steps = 16;
    const look = THEME_LOOK[lower.theme];
    const stepMat = new THREE.MeshLambertMaterial({ map: repeatTex(look.floor, 0.6, 0.6), color: look.floorTint ?? 0xffffff });
    const sideMat2 = new THREE.MeshLambertMaterial({ map: A.tex[look.trim ?? 'wallOut'], color: look.trim ? 0xc0c0c0 : 0x9a9a9a });
    const railMat = new THREE.MeshLambertMaterial({ color: look.rail ?? 0x2b2b2b });
    const at = (k: number, side: number, y: number) => new THREE.Vector3(o.at[0] + dx * k - dz * side, y, o.at[1] + dz * k + dx * side);
    const blockAt = (k0: number, k1: number, s0: number, s1: number, ya: number, yb: number, mat: THREE.Material, solid = true) => {
      const a = at(k0, s0, ya), b = at(k1, s1, yb);
      const geo = new THREE.BoxGeometry(Math.abs(b.x - a.x), yb - ya, Math.abs(b.z - a.z));
      const m = outlined(geo, mat); m.position.set((a.x + b.x) / 2, (ya + yb) / 2, (a.z + b.z) / 2); scene.add(m);
      if (solid) W.solids.push(m);
      return m;
    };
    // steps, each a block down to the floor
    for (let i = 0; i < steps; i++) blockAt(-L / 2 + i * L / steps, -L / 2 + (i + 1) * L / steps, -Wd / 2, Wd / 2, y0, y0 + (i + 1) * FLOOR_H / steps, stepMat);
    // low walls along both sides (from the floor below to a handrail above the floor upstairs), seen as one piece
    const top = y0 + FLOOR_H + 1.0, t = 0.1;
    for (const sd of [-1, 1]) {
      blockAt(-L / 2, L / 2, sd * (Wd / 2), sd * (Wd / 2 + t), y0, y0 + FLOOR_H, sideMat2);
      blockAt(-L / 2, L / 2, sd * (Wd / 2), sd * (Wd / 2 + t), y0 + FLOOR_H, top, railMat, false);
      const a = at(-L / 2, sd * (Wd / 2 + t / 2), 0), b = at(L / 2, sd * (Wd / 2 + t / 2), 0);
      col(a.x - t, a.z - t, b.x + t, b.z + t, 'wall', null, y0, top);
    }
    // railing across the low end upstairs; downstairs, the back of the top steps blocks the way
    blockAt(-L / 2 - t, -L / 2, -Wd / 2 - t, Wd / 2 + t, y0 + FLOOR_H, top, railMat, false);
    { const a = at(-L / 2 - t / 2, -Wd / 2 - t, 0), b = at(-L / 2 - t / 2, Wd / 2 + t, 0); col(a.x - t, a.z - t, b.x + t, b.z + t, 'wall', null, y0 + FLOOR_H - 0.3, top); }
    { const a = at(L / 2 - 0.05, -Wd / 2, 0), b = at(L / 2, Wd / 2, 0); col(a.x, a.z, b.x, b.z, 'wall', null, y0, y0 + FLOOR_H - 0.6); }

    const foot = new THREE.Vector3(g.foot[0], y0, g.foot[1]), head = new THREE.Vector3(g.head[0], y0 + FLOOR_H, g.head[1]);
    const s: Stairs = {
      rect: g.rect, floor: g.floor, base: y0, dir: g.dir, low: g.low, foot, head, lower: lower.id, upper: upper.id, door: null as unknown as Door,
      heightAt: (x, z) => y0 + Math.max(0, Math.min(1, ((x - g.low[0]) * dx + (z - g.low[1]) * dz) / L)) * FLOOR_H,
    };
    // gate at the foot: a door (bought like the others) linking the two rooms; free stairs are an open one
    const cost = o.cost ?? 0, center = new THREE.Vector3(g.low[0], y0, g.low[1]);
    const mesh = new THREE.Group(); mesh.position.copy(center); scene.add(mesh);
    const panel = outlined(new THREE.BoxGeometry(dx ? 0.2 : Wd, 2.6, dx ? Wd : 0.2), new THREE.MeshLambertMaterial({ map: repeatTex(doorTex(lower.id, upper.id), 2, 1) }));
    panel.position.y = 1.3; mesh.add(panel);
    const a = at(-L / 2 - 0.15, -Wd / 2, 0), b = at(-L / 2 + 0.05, Wd / 2, 0);
    const door: Door = { mesh, panel, center, cost, open: false, a: lower.id, b: upper.id, side: { [lower.id]: foot, [upper.id]: head }, stairs: s,
      collider: col(a.x, a.z, b.x, b.z, 'door', null, y0, y0 + 2.6) };
    door.collider.ref = door;
    if (cost > 0) W.solids.push(panel);
    else { door.open = true; door.collider.active = false; mesh.visible = false; }
    s.door = door; W.doors.push(door); W.stairs.push(s);
    W.stairBlocks.push({ minX: g.rect[0], minZ: g.rect[1], maxX: g.rect[2], maxZ: g.rect[3], y0: y0 - 0.5, y1: y0 + FLOOR_H, type: 'stairs', active: true });
  }

  W.update = (dt, t) => {
    for (const d of W.doors) if (d.open && d.mesh.visible) {
      d.mesh.position.y -= dt * 2.2;
      if (d.mesh.position.y < d.center.y - 2.7) d.mesh.visible = false;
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
