// Validation of a map from anywhere (built-in, server catalog, imported file, co-op host): structure, then whether
// the game can play it. Returns a clean copy (unknown fields dropped) when there is no error.
import {
  FACINGS, FLOOR_LABELS, FLOORS, floorOf, LIMITS, MAP_FORMAT, MAP_VERSION, PERK_IDS, PROP_MODELS, THEMES, TRAP_KINDS, WALLBUY_WEAPONS,
  type Facing, type MapData, type MapObject, type MapOpening, type MapRoom, type Rect, type Vec2, type WallMount,
} from './format';
import { computeWalls, insideRect, mapVoids, mountRoom, overlapRect, pieceAt, reachableRooms, roomAt, stairsGeom, stairsRooms } from './layout';

export interface MapCheck { map: MapData | null; errors: string[]; warnings: string[] }

export const MAP_ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;

class Bad extends Error {}
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, what: string, min = -LIMITS.coord, max = LIMITS.coord) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) throw new Bad(`${what}: expected a number between ${min} and ${max}`);
  return Math.round(v * 1000) / 1000;
};
const vec = (v: unknown, what: string): Vec2 => {
  if (!Array.isArray(v) || v.length !== 2) throw new Bad(`${what}: expected [x, z]`);
  return [num(v[0], what), num(v[1], what)];
};
const str = (v: unknown, what: string, max: number, def?: string) => {
  if (v === undefined && def !== undefined) return def;
  if (typeof v !== 'string' || v.length > max) throw new Bad(`${what}: expected text (${max} characters at most)`);
  return v;
};
const oneOf = <T extends string>(v: unknown, list: readonly T[], what: string): T => {
  if (!list.includes(v as T)) throw new Bad(`${what}: expected one of ${list.join(', ')}`);
  return v as T;
};
const facing = (v: unknown, what: string): Facing => oneOf(v, FACINGS, what);
const mount = (v: unknown, what: string): WallMount => {
  if (!isObj(v)) throw new Bad(`${what}: expected { at, facing }`);
  return { at: vec(v.at, what), facing: facing(v.facing, what) };
};
/** Copies a floor number onto `out` (left out on the ground floor). */
const withFloor = <T extends { floor?: number }>(out: T, v: Record<string, unknown>, what: string): T => {
  if (v.floor === undefined || v.floor === 0) return out;
  const f = num(v.floor, `${what} floor`, 0, FLOORS - 1);
  if (!Number.isInteger(f)) throw new Bad(`${what} floor: expected a whole number`);
  if (f) out.floor = f;
  return out;
};
const arr = (v: unknown, what: string, max: number) => {
  if (!Array.isArray(v)) throw new Bad(`${what}: expected a list`);
  if (v.length > max) throw new Bad(`${what}: ${max} at most`);
  return v as unknown[];
};

function room(v: unknown, i: number): MapRoom {
  const w = `Room ${i + 1}`;
  if (!isObj(v)) throw new Bad(`${w}: expected an object`);
  const id = str(v.id, `${w} id`, 8);
  if (!id) throw new Bad(`${w}: empty id`);
  const r = v.rect;
  if (!Array.isArray(r) || r.length !== 4) throw new Bad(`${w} rect: expected [minX, minZ, maxX, maxZ]`);
  const rect = r.map(x => num(x, `${w} rect`)) as MapRoom['rect'];
  const out: MapRoom = { id, name: str(v.name, `${w} name`, LIMITS.nameLen, id), rect, theme: oneOf(v.theme ?? 'bunker', Object.keys(THEMES) as (keyof typeof THEMES)[], `${w} theme`) };
  if (v.start) out.start = true;
  if (v.lights !== undefined) out.lights = arr(v.lights, `${w} lights`, 32).map(p => vec(p, `${w} light`));
  if (v.voids !== undefined) out.voids = arr(v.voids, `${w} voids`, 8).map((h, j) => {
    const what = `${w} void ${j + 1}`;
    if (!isObj(h) || !Array.isArray(h.rect) || h.rect.length !== 4) throw new Bad(`${what}: expected { rect: [minX, minZ, maxX, maxZ] }`);
    return { rect: h.rect.map(x => num(x, what)) as Rect, ...(h.drop ? { drop: true } : {}) };
  });
  return withFloor(out, v, w);
}

function opening(v: unknown, i: number): MapOpening {
  const w = `Opening ${i + 1}`;
  if (!isObj(v)) throw new Bad(`${w}: expected an object`);
  const type = oneOf(v.type, ['window', 'door'] as const, `${w} type`);
  const o: MapOpening = { type, at: vec(v.at, w), width: num(v.width, `${w} width`, type === 'door' ? 1.5 : 1.2, type === 'door' ? 5 : 4) };
  if (type === 'door' && v.cost !== undefined) o.cost = Math.round(num(v.cost, `${w} cost`, 0, 100000));
  return withFloor(o, v, w);
}

function object(v: unknown, i: number): MapObject {
  const w = `Object ${i + 1}`;
  if (!isObj(v)) throw new Bad(`${w}: expected an object`);
  return withFloor(objectKind(v, w), v, w);
}
function objectKind(v: Record<string, unknown>, w: string): MapObject {
  const at = () => vec(v.at, w);
  switch (v.kind) {
    case 'spawn': return { kind: 'spawn', at: at() };
    case 'perk': return { kind: 'perk', perk: oneOf(v.perk, PERK_IDS, `${w} perk`), at: at() };
    case 'wallbuy': return { kind: 'wallbuy', weapon: oneOf(v.weapon, WALLBUY_WEAPONS, `${w} weapon`), at: at(), facing: facing(v.facing, w) };
    case 'box': return { kind: 'box', at: at(), facing: facing(v.facing, w) };
    case 'overclock': return { kind: 'overclock', at: at(), facing: facing(v.facing, w) };
    case 'prop': {
      const o: MapObject = { kind: 'prop', model: oneOf(v.model, PROP_MODELS, `${w} model`), at: at() };
      if (v.rot !== undefined) o.rot = num(v.rot, `${w} rot`, -10, 10);
      if (v.size !== undefined) o.size = num(v.size, `${w} size`, 0.1, 20);
      if (v.y !== undefined) o.y = num(v.y, `${w} y`, 0, 10);
      if (v.collide === false) o.collide = false;
      return o;
    }
    case 'trap': {
      const trap = oneOf(v.trap, TRAP_KINDS, `${w} trap`), sw = mount(v.switch, `${w} switch`);
      if (trap === 'shutters') return { kind: 'trap', trap, switch: sw };
      if (trap === 'electric') return { kind: 'trap', trap, at: at(), switch: sw };
      return { kind: 'trap', trap, at: at(), rot: v.rot ? 1 : 0, switch: sw };
    }
    case 'stairs': {
      const o: MapObject = { kind: 'stairs', at: at(), facing: facing(v.facing, w) };
      if (v.cost !== undefined && v.cost !== 0) o.cost = Math.round(num(v.cost, `${w} cost`, 0, 100000));
      return o;
    }
    default: throw new Bad(`${w}: unknown kind ${JSON.stringify(v.kind)}`);
  }
}

/** Structure only: throws on the first malformed field. */
function parse(v: unknown): MapData {
  if (!isObj(v) || v.format !== MAP_FORMAT) throw new Bad('Not a Kinoxd map (format must be "kinoxd-map")');
  if (v.version !== 1 && v.version !== MAP_VERSION) throw new Bad(`Unsupported map version ${JSON.stringify(v.version)} (this game reads versions 1 to ${MAP_VERSION})`);
  const id = str(v.id, 'id', 40);
  if (!MAP_ID_RE.test(id)) throw new Bad('id: lowercase letters, digits and dashes only');
  const m: MapData = {
    format: MAP_FORMAT, version: MAP_VERSION, id, name: str(v.name, 'name', LIMITS.nameLen).trim() || id,
    exterior: oneOf(v.exterior ?? 'none', ['street', 'grounds', 'none'] as const, 'exterior'),
    rooms: arr(v.rooms, 'rooms', LIMITS.rooms).map(room),
    openings: arr(v.openings ?? [], 'openings', LIMITS.openings).map(opening),
    objects: arr(v.objects ?? [], 'objects', LIMITS.objects).map(object),
  };
  if (v.author !== undefined) m.author = str(v.author, 'author', LIMITS.nameLen);
  return m;
}

/** Whether the game can play the (well-formed) map. */
function playable(m: MapData, errors: string[], warnings: string[]) {
  const ids = new Set<string>();
  for (const r of m.rooms) {
    const [x1, z1, x2, z2] = r.rect, w = x2 - x1, d = z2 - z1;
    if (ids.has(r.id)) errors.push(`Two rooms are called "${r.id}"`);
    ids.add(r.id);
    if (w < LIMITS.roomMin || d < LIMITS.roomMin) errors.push(`Room "${r.name}" is too small (${LIMITS.roomMin} m at least each way)`);
    if (w > LIMITS.roomMax || d > LIMITS.roomMax) errors.push(`Room "${r.name}" is too large (${LIMITS.roomMax} m at most each way)`);
    for (const p of r.lights ?? []) if (p[0] < x1 || p[0] > x2 || p[1] < z1 || p[1] > z2) errors.push(`A light of room "${r.name}" is outside it`);
  }
  for (let i = 0; i < m.rooms.length; i++) for (let j = i + 1; j < m.rooms.length; j++) {
    if (floorOf(m.rooms[i]) !== floorOf(m.rooms[j])) continue;
    const a = m.rooms[i].rect, b = m.rooms[j].rect;
    if (a[0] < b[2] - 1e-3 && b[0] < a[2] - 1e-3 && a[1] < b[3] - 1e-3 && b[1] < a[3] - 1e-3) errors.push(`Rooms "${m.rooms[i].name}" and "${m.rooms[j].name}" overlap`);
  }
  if (!m.rooms.length) { errors.push('The map has no room'); return; }
  if (!m.rooms.some(r => r.start)) errors.push('No start room: mark the room players begin in');
  for (const r of m.rooms) if (r.start && floorOf(r)) errors.push(`Start room "${r.name}" is upstairs: start rooms are on the ground floor`);
  if (errors.length) return;

  const { pieces, errors: wallErrors } = computeWalls(m);
  errors.push(...wallErrors);
  const reach = reachableRooms(m, pieces);
  for (const r of m.rooms) if (!reach.has(r.id)) errors.push(`Room "${r.name}" cannot be reached: link it to a start room with a door${floorOf(r) ? ' or stairs' : ''}`);
  const windowsIn = (id: string) => pieces.some(p => p.gaps.some(g => g.type === 'window' && g.room === id));
  if (!m.rooms.some(r => r.start && windowsIn(r.id))) errors.push('Zombies come in through windows: a start room needs at least one');

  const inRoom = (p: Vec2, floor = 0) => roomAt(m, p[0], p[1], floor);
  const onWall = (o: WallMount, what: string, floor = 0) => {
    const piece = pieceAt(pieces, o.at, floor);
    if (!piece) { errors.push(`${what} at (${o.at[0]}, ${o.at[1]}) is not on a wall`); return false; }
    const alongX = o.facing === 'N' || o.facing === 'S', side = o.facing === 'S' || o.facing === 'E' ? piece.plus : piece.minus;
    if (piece.alongX !== alongX || !side || mountRoom(m, o, floor)?.id !== side) { errors.push(`${what} at (${o.at[0]}, ${o.at[1]}) must face into a room`); return false; }
    if (piece.gaps.some(g => { const v = piece.alongX ? o.at[0] : o.at[1]; return v > g.a - 0.4 && v < g.b + 0.4; })) { errors.push(`${what} at (${o.at[0]}, ${o.at[1]}) is in front of a window or door`); return false; }
    return true;
  };
  const count = (k: MapObject['kind']) => m.objects.filter(o => o.kind === k).length;
  if (!count('spawn')) errors.push('No player spawn');
  if (count('box') !== 1) errors.push(count('box') ? 'Only one mystery box per map' : 'No mystery box');
  if (count('overclock') !== 1) errors.push(count('overclock') ? 'Only one Overclock machine per map' : 'No Overclock machine');
  const seenPerks = new Set<string>();
  const flights = m.objects.flatMap(o => o.kind === 'stairs' ? [stairsGeom(o)] : []);
  /** Over a stairwell (on the stairs, or in the hole they climb through). */
  const inWell = (p: Vec2, f: number) => flights.some(g => (g.floor === f || g.floor + 1 === f) && insideRect(g.rect, p[0], p[1], 0.3));
  const overlaps = (a: Rect, b: Rect) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
  const voids = mapVoids(m);
  /** Over a void (where the floor is open onto the room below). */
  const inVoid = (p: Vec2, f: number) => voids.some(v => v.floor === f && insideRect(v.rect, p[0], p[1], 0.3));
  for (const v of voids) {
    const [x1, z1, x2, z2] = v.rect, r = v.room.rect, label = `A void of room "${v.room.name}"`;
    if (!v.floor) { errors.push(`${label} is on the ground floor: voids open an upstairs floor onto the room below`); continue; }
    if (x2 - x1 < 1 || z2 - z1 < 1) { errors.push(`${label} is too small (1 m at least each way)`); continue; }
    if (x1 < r[0] - 1e-3 || z1 < r[1] - 1e-3 || x2 > r[2] + 1e-3 || z2 > r[3] + 1e-3) { errors.push(`${label} goes past the room`); continue; }
    const below = m.rooms.find(b => floorOf(b) === v.floor - 1 && b.rect[0] <= x1 + 1e-3 && b.rect[1] <= z1 + 1e-3 && b.rect[2] >= x2 - 1e-3 && b.rect[3] >= z2 - 1e-3);
    if (!below) errors.push(`${label} must be over a room of the ${FLOOR_LABELS[v.floor - 1].toLowerCase()} (all of it over the same room)`);
    if (flights.some(g => (g.floor === v.floor || g.floor === v.floor - 1) && overlapRect(g.rect, v.rect))) errors.push(`${label} runs into stairs`);
  }
  for (const o of m.objects) {
    const f = floorOf(o), where = 'at' in o ? `at (${o.at[0]}, ${o.at[1]})` : '';
    if (f && o.kind !== 'stairs' && o.kind !== 'prop' && o.kind !== 'perk' && o.kind !== 'wallbuy' && o.kind !== 'box' && o.kind !== 'overclock') {
      errors.push(`${o.kind === 'spawn' ? 'Spawn' : 'Trap'} ${where} is upstairs: ${o.kind === 'spawn' ? 'spawns' : 'traps'} go on the ground floor`.replace('  ', ' '));
      continue;
    }
    if ('at' in o && o.kind !== 'wallbuy' && (o.kind === 'stairs' ? voids.some(v => v.floor === f && overlapRect(v.rect, stairsGeom(o).rect)) : inVoid(o.at, f)))
      errors.push(`${o.kind === 'stairs' ? 'Stairs' : o.kind === 'prop' ? `Prop ${o.model}` : o.kind === 'box' ? 'Mystery box' : o.kind === 'perk' ? 'Perk machine' : o.kind === 'overclock' ? 'Overclock machine' : 'Object'} ${where} stands over a void`);
    else if ('at' in o && o.kind !== 'stairs' && o.kind !== 'prop' && o.kind !== 'wallbuy' && inWell(o.at, f)) errors.push(`${o.kind === 'box' ? 'Mystery box' : o.kind === 'perk' ? 'Perk machine' : o.kind === 'overclock' ? 'Overclock machine' : o.kind === 'spawn' ? 'Spawn' : 'Trap'} ${where} is in a stairwell`);
    switch (o.kind) {
      case 'spawn': if (!m.rooms.find(r => r.id === inRoom(o.at)?.id)?.start) errors.push(`Spawn at (${o.at[0]}, ${o.at[1]}) must be in a start room`); break;
      case 'stairs': {
        const g = stairsGeom(o), label = `Stairs at (${o.at[0]}, ${o.at[1]})`, { lower, upper } = stairsRooms(m, o);
        if (f + 1 >= FLOORS) { errors.push(`${label} climb past the top floor (${FLOOR_LABELS[FLOORS - 1]})`); break; }
        const fits = (r: MapRoom | null) => !!r && r.rect[0] <= g.rect[0] - 0.2 && r.rect[1] <= g.rect[1] - 0.2 && r.rect[2] >= g.rect[2] + 0.2 && r.rect[3] >= g.rect[3] + 0.2;
        if (!lower || !fits(lower) || !insideRect(lower.rect, g.foot[0], g.foot[1], -0.3)) errors.push(`${label} must stand inside a room, with room to step on at the bottom`);
        else if (!upper || !fits(upper) || !insideRect(upper.rect, g.head[0], g.head[1], -0.3))
          errors.push(`${label} must climb into a room on the ${FLOOR_LABELS[f + 1].toLowerCase()}: draw one over the whole flight, with room to step off at the top`);
        if (flights.some(h => h !== g && (h.floor === f || Math.abs(h.floor - f) === 1) && overlaps(h.rect, g.rect) && flights.indexOf(h) < flights.indexOf(g)))
          errors.push(`${label} run into other stairs`);
        break;
      }
      case 'perk':
        if (!inRoom(o.at, f)) errors.push(`Perk machine at (${o.at[0]}, ${o.at[1]}) is outside the rooms`);
        if (seenPerks.has(o.perk)) warnings.push(`${o.perk} is sold by more than one machine`);
        seenPerks.add(o.perk); break;
      case 'box': case 'overclock': {
        const r = inRoom(o.at, f);
        if (!r) errors.push(`${o.kind === 'box' ? 'Mystery box' : 'Overclock machine'} at (${o.at[0]}, ${o.at[1]}) is outside the rooms`);
        break;
      }
      case 'wallbuy': onWall(o, 'Wall weapon', f); break;
      case 'trap':
        onWall(o.switch, 'Trap switch');
        if (o.trap === 'electric' && !pieces.some(p => p.gaps.some(g => {
          const mid = (g.a + g.b) / 2, [cx, cz] = p.alongX ? [mid, p.c] : [p.c, mid];
          return g.type === 'door' && Math.hypot(cx - o.at[0], cz - o.at[1]) < 0.05;
        }))) errors.push(`Electric trap at (${o.at[0]}, ${o.at[1]}) must sit in a doorway`);
        if (o.trap === 'fire' && !inRoom(o.at)) errors.push(`Fire trap at (${o.at[0]}, ${o.at[1]}) is outside the rooms`);
        if (o.trap === 'shutters' && !windowsIn(mountRoom(m, o.switch)?.id ?? '')) warnings.push('A shutters switch is in a room without windows');
        break;
      case 'prop': break;
    }
  }
}

export function checkMap(v: unknown): MapCheck {
  let map: MapData;
  try { map = parse(v); } catch (e) {
    if (e instanceof Bad) return { map: null, errors: [e.message], warnings: [] };
    throw e;
  }
  const errors: string[] = [], warnings: string[] = [];
  playable(map, errors, warnings);
  if (new TextEncoder().encode(JSON.stringify(map)).length > LIMITS.bytes) errors.push(`The map is too big (${LIMITS.bytes / 1024} KB at most)`);
  return { map: errors.length ? null : map, errors, warnings };
}

/** Checks a map file's text. */
export function checkMapText(text: string): MapCheck {
  let v: unknown;
  try { v = JSON.parse(text); } catch { return { map: null, errors: ['This file is not valid JSON'], warnings: [] }; }
  return checkMap(v);
}

/** Like checkMap, but for maps that are expected to be good: errors become exceptions. */
export function mustMap(v: unknown): MapData {
  const c = checkMap(v);
  if (!c.map) throw new Error('Invalid map: ' + c.errors.join('; '));
  return c.map;
}

/** For the editor: also hands back the structurally valid map when it is not playable yet. */
export function checkDraft(v: unknown): MapCheck & { draft: MapData | null } {
  let draft: MapData | null = null;
  try { draft = parse(v); } catch (e) { if (!(e instanceof Bad)) throw e; }
  return { ...checkMap(v), draft };
}
