// Geometry derived from a map: the walls (with their windows and doors) follow the edges of the rooms.
// Pure data, shared by the game (which builds meshes and colliders from it) and the editor (which draws it).
import { FACING_VEC, floorOf, STAIRS, type Facing, type MapData, type MapObject, type MapRoom, type Rect, type Vec2, type WallMount } from './format';

export const WALL_T = 0.4;
export const WALL_H = 3.2;
/** Height of a floor: the ceiling of one is the floor of the next. */
export const FLOOR_H = WALL_H;
export const floorY = (f: number) => f * FLOOR_H;
const EPS = 1e-6;
/** Openings keep this far from the ends of their wall piece. */
const END_MARGIN = WALL_T / 2 + 0.1;

/** One side of a room: a segment of the line z = c (alongX) or x = c, with the room on the +axis side (inward 1) or the -axis side. */
interface Edge { alongX: boolean; c: number; a: number; b: number; room: string; inward: 1 | -1; floor: number }

export interface WallGap {
  type: 'window' | 'door'; a: number; b: number; opening: number; cost: number;
  /** Window: the room it lets zombies into, and the side of the wall that room is on. */
  room?: string; inward?: 1 | -1;
  /** Door: the rooms on the -axis and +axis sides. */
  minus?: string; plus?: string;
}
/** A straight run of wall between [a, b] on the line z = c (alongX) or x = c, with the rooms on each side (null = outside). */
export interface WallPiece { alongX: boolean; c: number; a: number; b: number; plus: string | null; minus: string | null; gaps: WallGap[]; floor: number }

export function roomEdges(r: MapRoom): Edge[] {
  const [x1, z1, x2, z2] = r.rect, floor = floorOf(r);
  return [
    { alongX: true, c: z1, a: x1, b: x2, room: r.id, inward: 1, floor },
    { alongX: true, c: z2, a: x1, b: x2, room: r.id, inward: -1, floor },
    { alongX: false, c: x1, a: z1, b: z2, room: r.id, inward: 1, floor },
    { alongX: false, c: x2, a: z1, b: z2, room: r.id, inward: -1, floor },
  ];
}

const near = (a: number, b: number, e = 1e-3) => Math.abs(a - b) < e;

/**
 * Walls of the map. Where two rooms share an edge there is a single wall with each room's side facing it.
 * Corners: horizontal walls run past their ends by half a wall's thickness and vertical walls stop short by as
 * much, so every corner and T-junction is filled exactly once.
 */
export function computeWalls(map: MapData): { pieces: WallPiece[]; errors: string[] } {
  const edges = map.rooms.flatMap(roomEdges);
  const lines = new Map<string, Edge[]>();
  for (const e of edges) {
    const k = e.floor + (e.alongX ? 'h' : 'v') + e.c.toFixed(3);
    (lines.get(k) ?? lines.set(k, []).get(k)!).push(e);
  }
  const pieces: WallPiece[] = [];
  for (const line of lines.values()) {
    const { alongX, c, floor } = line[0];
    const pts = [...new Set(line.flatMap(e => [e.a, e.b]))].sort((p, q) => p - q);
    let cur: WallPiece | null = null;
    for (let i = 0; i < pts.length - 1; i++) {
      const p = pts[i], q = pts[i + 1], mid = (p + q) / 2;
      if (q - p < EPS) continue;
      const plus = line.find(e => e.inward === 1 && e.a - EPS <= mid && mid <= e.b + EPS)?.room ?? null;
      const minus = line.find(e => e.inward === -1 && e.a - EPS <= mid && mid <= e.b + EPS)?.room ?? null;
      if (!plus && !minus) { cur = null; continue; }
      if (cur && cur.plus === plus && cur.minus === minus && near(cur.b, p)) cur.b = q;
      else { cur = { alongX, c, a: p, b: q, plus, minus, gaps: [], floor }; pieces.push(cur); }
    }
  }
  // corners
  for (const w of pieces) {
    const cross = edges.filter(e => e.alongX !== w.alongX && e.floor === w.floor);
    const hits = (end: number) => cross.some(e => near(e.c, end) && e.a - 1e-3 <= w.c && w.c <= e.b + 1e-3);
    if (w.alongX) { if (hits(w.a)) w.a -= WALL_T / 2; if (hits(w.b)) w.b += WALL_T / 2; }
    else { if (hits(w.a)) w.a += WALL_T / 2; if (hits(w.b)) w.b -= WALL_T / 2; }
  }
  // openings
  const errors: string[] = [];
  map.openings.forEach((o, i) => {
    const label = `${o.type === 'door' ? 'Door' : 'Window'} at (${o.at[0]}, ${o.at[1]})`;
    const w = pieceAt(pieces, o.at, floorOf(o));
    if (!w) { errors.push(`${label} is not on a wall`); return; }
    const m = w.alongX ? o.at[0] : o.at[1], a = m - o.width / 2, b = m + o.width / 2;
    if (a < w.a + END_MARGIN || b > w.b - END_MARGIN) { errors.push(`${label} runs into a corner or past the end of its wall`); return; }
    if (w.gaps.some(g => a < g.b && b > g.a)) { errors.push(`${label} overlaps another opening`); return; }
    if (o.type === 'window') {
      if (w.floor > 0) { errors.push(`${label} is upstairs: windows go on the ground floor (zombies take the stairs)`); return; }
      if (w.plus && w.minus) { errors.push(`${label} is between two rooms: windows go in outside walls`); return; }
      w.gaps.push({ type: 'window', a, b, opening: i, cost: 0, room: (w.plus ?? w.minus)!, inward: w.plus ? 1 : -1 });
    } else {
      if (!w.plus || !w.minus) { errors.push(`${label} is in an outside wall: doors go between two rooms`); return; }
      w.gaps.push({ type: 'door', a, b, opening: i, cost: o.cost ?? 750, minus: w.minus, plus: w.plus });
    }
  });
  for (const w of pieces) w.gaps.sort((g, h) => g.a - h.a);
  return { pieces, errors };
}

/** Wall piece of floor `floor` whose centre line goes through `p` (within its length). */
export function pieceAt(pieces: WallPiece[], p: Vec2, floor = 0, tol = 1e-3): WallPiece | null {
  return pieces.find(w => w.floor === floor && (w.alongX
    ? near(w.c, p[1], tol) && p[0] >= w.a - tol && p[0] <= w.b + tol
    : near(w.c, p[0], tol) && p[1] >= w.a - tol && p[1] <= w.b + tol)) ?? null;
}

export function roomAt(map: MapData, x: number, z: number, floor = 0): MapRoom | null {
  return map.rooms.find(r => floorOf(r) === floor && x >= r.rect[0] && x <= r.rect[2] && z >= r.rect[1] && z <= r.rect[3]) ?? null;
}

/** Room a wall-mounted item is seen from (just in front of it). */
export const mountRoom = (map: MapData, m: WallMount, floor = 0) =>
  roomAt(map, m.at[0] + FACING_VEC[m.facing][0] * 0.5, m.at[1] + FACING_VEC[m.facing][1] * 0.5, floor);

export type StairsObject = Extract<MapObject, { kind: 'stairs' }>;
/** Where a flight of stairs is: its footprint, its two ends, and the spots just off them where you step on and off. */
export function stairsGeom(o: { at: Vec2; facing: Facing; floor?: number }) {
  const [dx, dz] = FACING_VEC[o.facing], [ax, az] = o.at, hl = STAIRS.length / 2, hw = STAIRS.width / 2;
  const rect: Rect = dx ? [ax - hl, az - hw, ax + hl, az + hw] : [ax - hw, az - hl, ax + hw, az + hl];
  const at = (k: number): Vec2 => [ax + dx * k, az + dz * k];
  return {
    rect, dir: [dx, dz] as Vec2, floor: floorOf(o),
    /** Bottom and top edges (centre). */
    low: at(-hl), high: at(hl),
    /** Spot in front of the first step (lower floor) and past the last one (upper floor). */
    foot: at(-hl - 0.9), head: at(hl + 0.9),
  };
}
/** Rooms a flight links: the one its foot is in and the one above its head. */
export function stairsRooms(map: MapData, o: StairsObject) {
  const g = stairsGeom(o);
  return { lower: roomAt(map, g.foot[0], g.foot[1], g.floor), upper: roomAt(map, g.head[0], g.head[1], g.floor + 1) };
}
/** Every void of the map, with the floor it opens (the floor of its room). */
export const mapVoids = (map: MapData) => map.rooms.flatMap(r => (r.voids ?? []).map(v => ({ ...v, floor: floorOf(r), room: r })));
export const overlapRect = (a: Rect, b: Rect, e = 1e-3) => a[0] < b[2] - e && b[0] < a[2] - e && a[1] < b[3] - e && b[1] < a[3] - e;
export const insideRect = (r: Rect, x: number, z: number, m = 0) => x >= r[0] - m && x <= r[2] + m && z >= r[1] - m && z <= r[3] + m;

/** Where a wall-mounted item sits: on the face of the wall, `gap` in front of it. */
export const mountPoint = (m: WallMount, gap = 0.02): Vec2 =>
  [m.at[0] + FACING_VEC[m.facing][0] * (WALL_T / 2 + gap), m.at[1] + FACING_VEC[m.facing][1] * (WALL_T / 2 + gap)];

/** Ceiling lights of a room: its own list, or one per ~10 m spread evenly. */
export function roomLights(r: MapRoom): Vec2[] {
  if (r.lights) return r.lights;
  const [x1, z1, x2, z2] = r.rect, nx = Math.max(1, Math.round((x2 - x1) / 10)), nz = Math.max(1, Math.round((z2 - z1) / 10));
  const out: Vec2[] = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) out.push([x1 + (i + 0.5) * (x2 - x1) / nx, z1 + (j + 0.5) * (z2 - z1) / nz]);
  return out;
}

/** Room ids reachable from the start rooms through doors and stairs. */
export function reachableRooms(map: MapData, pieces: WallPiece[]) {
  const seen = new Set(map.rooms.filter(r => r.start).map(r => r.id));
  const links = pieces.flatMap(w => w.gaps.filter(g => g.type === 'door').map(g => [g.minus!, g.plus!] as const));
  for (const o of map.objects) if (o.kind === 'stairs') {
    const { lower, upper } = stairsRooms(map, o);
    if (lower && upper) links.push([lower.id, upper.id]);
  }
  for (let grew = true; grew;) {
    grew = false;
    for (const [a, b] of links) {
      if (seen.has(a) && !seen.has(b)) { seen.add(b); grew = true; }
      if (seen.has(b) && !seen.has(a)) { seen.add(a); grew = true; }
    }
  }
  return seen;
}
