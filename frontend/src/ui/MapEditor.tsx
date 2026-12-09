// Top-down map editor: draw rooms, cut windows and doors into their walls, place the machines, traps and props.
// The draft is checked live by the same validator the game uses, autosaved in this browser, and can be exported
// as a `.kinoxd-map.json` file, imported back, saved in "My maps" or played right away.
import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from 'react';
import {
  blankMap, FACING_VEC, FACINGS, FLOOR_LABELS, FLOORS, floorOf, LIMITS, STAIRS, mapFileName, PERK_COLORS, PERK_IDS, PERK_LABELS, PROP_MODELS, THEMES, TRAP_KINDS, TRAP_LABELS,
  WALLBUY_WEAPONS, WEAPON_LABELS, type Facing, type MapData, type MapObject, type MapOpening, type MapRoom, type Rect, type Theme,
  type TrapKind, type Vec2, type WallMount,
} from '../maps/format';
import { computeWalls, insideRect, mountPoint, roomAt, stairsGeom, WALL_T, type WallPiece } from '../maps/layout';
import { checkDraft, checkMap } from '../maps/validate';
import { builtinMap } from '../maps/builtin';
import { customMaps, deleteCustomMap, saveCustomMap } from '../maps/catalog';

const DRAFT_KEY = 'kinoxd.editor';
const HISTORY = 100;

type Tool = 'select' | 'room' | 'void' | 'window' | 'door' | 'stairs' | 'spawn' | 'perk' | 'wallbuy' | 'box' | 'overclock' | 'trap' | 'prop' | 'erase';
const TOOLS: { id: Tool; label: string; key: string; hint: string }[] = [
  { id: 'select', label: 'Select', key: 'V', hint: 'Click to select, drag to move. Drag a room corner to resize it. Right-drag or middle-drag to pan, wheel to zoom.' },
  { id: 'room', label: 'Room', key: 'B', hint: 'Drag a rectangle. Rooms that share an edge share a wall: cut a door in it.' },
  { id: 'void', label: 'Void', key: 'H', hint: 'Upstairs: drag a rectangle in a room to open its floor onto the room below (a mezzanine, a double-height hall). It gets a railing unless players may drop through.' },
  { id: 'window', label: 'Window', key: 'W', hint: 'Click an outside wall of the ground floor. Zombies climb in through windows, then take the stairs.' },
  { id: 'door', label: 'Door', key: 'D', hint: 'Click a wall between two rooms. Players buy doors to open the rooms behind.' },
  { id: 'stairs', label: 'Stairs', key: 'S', hint: 'Click in a room: the flight climbs (arrow) to a room drawn over it on the floor above. Q turns it. Give it a price to close it until bought.' },
  { id: 'spawn', label: 'Spawn', key: 'P', hint: 'Click in a start room. One per player, or one for everybody.' },
  { id: 'perk', label: 'Perk', key: 'K', hint: 'Click in a room: the machine stands with its back to the nearest wall.' },
  { id: 'wallbuy', label: 'Wall gun', key: 'G', hint: 'Click a wall, on the side players will see it from.' },
  { id: 'box', label: 'Mystery box', key: 'X', hint: 'Click in a room (one per map). It faces away from the nearest wall.' },
  { id: 'overclock', label: 'Overclock', key: 'O', hint: 'Click in a room (one per map). It faces away from the nearest wall.' },
  { id: 'trap', label: 'Trap', key: 'T', hint: 'Electric: click a door. Fire: click in a room. Shutters: click a wall of the room to protect. Drag the red switch to move it.' },
  { id: 'prop', label: 'Prop', key: 'R', hint: 'Click to drop a prop. Props outside the rooms are decor.' },
  { id: 'erase', label: 'Erase', key: 'E', hint: 'Click something to delete it.' },
];

/** What is selected: index `i` in its list (for a void, `i` is its room and `j` the void in it). */
type Sel = { t: 'room' | 'opening' | 'object' | 'switch' | 'void'; i: number; j?: number };
interface View { cx: number; cz: number; s: number }
type Drag =
  | { k: 'pan'; x: number; y: number; v: View }
  | { k: 'newRoom'; a: Vec2; b: Vec2; void?: boolean }
  | { k: 'move'; sel: Sel; start: Vec2; base: MapData; moved: boolean }
  | { k: 'corner'; i: number; corner: [0 | 2, 1 | 3]; base: MapData };

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const snap = (v: number, g: number) => r3(Math.round(v / g) * g);
const snapP = (p: Vec2, g: number): Vec2 => [snap(p[0], g), snap(p[1], g)];
const slug = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'map';
const clone = <T,>(v: T): T => structuredClone(v);
const dist = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const deg = (r: number) => Math.round(r * 180 / Math.PI);

function loadDraft(): MapData {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (raw) { const d = checkDraft(JSON.parse(raw)).draft; if (d) return d; }
  } catch { /* fall through */ }
  return blankMap();
}

/** Nearest wall centre line within `max` metres: the piece, the point on it and the side `p` is on. */
function nearestWall(pieces: WallPiece[], p: Vec2, max = 0.9) {
  let best: { w: WallPiece; along: number; facing: Facing; d: number } | null = null;
  for (const w of pieces) {
    const along = w.alongX ? p[0] : p[1], across = w.alongX ? p[1] : p[0];
    if (along < w.a || along > w.b) continue;
    const d = Math.abs(across - w.c);
    if (d <= max && (!best || d < best.d)) best = { w, along, d, facing: w.alongX ? (across >= w.c ? 'S' : 'N') : (across >= w.c ? 'E' : 'W') };
  }
  return best;
}
const onWall = (w: WallPiece, along: number): Vec2 => w.alongX ? [along, w.c] : [w.c, along];

/** Facing away from the nearest wall of the room around `p`. */
function awayFromWall(m: MapData, p: Vec2, floor = 0): Facing {
  const r = roomAt(m, p[0], p[1], floor);
  if (!r) return 'S';
  const [x1, z1, x2, z2] = r.rect;
  const d: [number, Facing][] = [[p[1] - z1, 'S'], [z2 - p[1], 'N'], [p[0] - x1, 'E'], [x2 - p[0], 'W']];
  return d.sort((a, b) => a[0] - b[0])[0][1];
}

/** A wall spot inside the room around `p`, on its nearest wall, facing into the room. */
function wallSpotNear(m: MapData, p: Vec2): WallMount {
  const r = roomAt(m, p[0], p[1]);
  if (!r) return { at: p, facing: 'S' };
  const [x1, z1, x2, z2] = r.rect, f = awayFromWall(m, p, 0);
  const cl = (v: number, a: number, b: number) => snap(Math.max(a + 0.7, Math.min(b - 0.7, v)), 0.25);
  const at: Vec2 = f === 'S' ? [cl(p[0], x1, x2), z1] : f === 'N' ? [cl(p[0], x1, x2), z2] : f === 'E' ? [x1, cl(p[1], z1, z2)] : [x2, cl(p[1], z1, z2)];
  return { at, facing: f };
}

function nextRoomId(m: MapData) {
  const used = new Set(m.rooms.map(r => r.id));
  for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') if (!used.has(c)) return c;
  for (let i = 1; ; i++) if (!used.has('R' + i)) return 'R' + i;
}

function fitView(m: MapData, w: number, h: number): View {
  if (!m.rooms.length) return { cx: 0, cz: 0, s: 24 };
  const x1 = Math.min(...m.rooms.map(r => r.rect[0])), z1 = Math.min(...m.rooms.map(r => r.rect[1]));
  const x2 = Math.max(...m.rooms.map(r => r.rect[2])), z2 = Math.max(...m.rooms.map(r => r.rect[3]));
  return { cx: (x1 + x2) / 2, cz: (z1 + z2) / 2, s: Math.max(4, Math.min(80, Math.min(w / (x2 - x1 + 8), h / (z2 - z1 + 8)))) };
}

export function MapEditor({ allowPlay, onClose, onPlay, onLibrary }: {
  allowPlay: boolean; onClose(): void; onPlay(m: MapData): void; onLibrary(): void;
}) {
  const [map, setMapRaw] = useState<MapData>(loadDraft);
  const [past, setPast] = useState<MapData[]>([]);
  const [future, setFuture] = useState<MapData[]>([]);
  const [sel, setSel] = useState<Sel | null>(null);
  const [tool, setTool] = useState<Tool>('select');
  const [perk, setPerk] = useState<string>(PERK_IDS[0]);
  const [weapon, setWeapon] = useState<string>(WALLBUY_WEAPONS[0]);
  const [model, setModel] = useState<string>('barrel');
  const [trap, setTrap] = useState<TrapKind>('electric');
  /** Floor being edited: only its rooms, walls and objects can be picked; the floor below shows through. */
  const [floor, setFloor] = useState(0);
  const [view, setView] = useState<View>({ cx: 0, cz: 0, s: 24 });
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [drag, setDragState] = useState<Drag | null>(null);
  // pointer events can come faster than renders: handlers read the live values from refs
  const dragRef = useRef<Drag | null>(null);
  const setDrag = (d: Drag | null) => { dragRef.current = d; setDragState(d); };
  const [cursor, setCursor] = useState<Vec2 | null>(null);
  const [notice, setNotice] = useState('');
  const [libOpen, setLibOpen] = useState(false);
  const [libRev, setLibRev] = useState(0);
  const svgRef = useRef<SVGSVGElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const mapRef = useRef(map);
  mapRef.current = map;
  /** Shows a change while dragging (committed as one undo step on release). */
  const preview = (n: MapData) => { mapRef.current = n; setMapRaw(n); };
  const check = useMemo(() => checkMap(map), [map]);
  const allPieces = useMemo(() => computeWalls(map).pieces, [map]);
  const pieces = useMemo(() => allPieces.filter(w => w.floor === floor), [allPieces, floor]);
  const onFloor = (x: { floor?: number }) => floorOf(x) === floor;
  /** Copies the current floor onto something new (left out on the ground floor). */
  const fl = <T extends object>(o: T): T => floor ? { ...o, floor } : o;
  const library = useMemo(() => customMaps(), [libRev]);

  useEffect(() => { localStorage.setItem(DRAFT_KEY, JSON.stringify(map)); }, [map]);
  useEffect(() => { if (notice) { const t = setTimeout(() => setNotice(''), 2500); return () => clearTimeout(t); } }, [notice]);
  useEffect(() => {
    const el = svgRef.current!;
    const ro = new ResizeObserver(() => { const r = el.getBoundingClientRect(); setSize({ w: r.width, h: r.height }); });
    ro.observe(el);
    const r = el.getBoundingClientRect();
    setSize({ w: r.width, h: r.height }); setView(fitView(map, r.width, r.height));
    rootRef.current?.focus();
    return () => ro.disconnect();
  }, []);

  /** Every change goes through here (one undo step). */
  const commit = (next: MapData, base: MapData = map) => {
    setPast(p => [...p.slice(-HISTORY + 1), base]); setFuture([]); setMapRaw(next);
  };
  const edit = (fn: (m: MapData) => void) => { const n = clone(map); fn(n); commit(n); };
  const undo = () => { if (!past.length) return; setFuture(f => [map, ...f]); setMapRaw(past[past.length - 1]); setPast(p => p.slice(0, -1)); setSel(null); };
  const redo = () => { if (!future.length) return; setPast(p => [...p, map]); setMapRaw(future[0]); setFuture(f => f.slice(1)); setSel(null); };
  const replaceAll = (m: MapData) => { commit(m); setSel(null); setView(fitView(m, size.w, size.h)); };

  // ---------- coordinates ----------
  const toWorld = (cx: number, cy: number): Vec2 => {
    const r = svgRef.current!.getBoundingClientRect();
    return [(cx - r.left - size.w / 2) / view.s + view.cx, (cy - r.top - size.h / 2) / view.s + view.cz];
  };

  // ---------- hit testing ----------
  const objRadius = (o: MapObject) => o.kind === 'prop' ? Math.max(0.35, (o.size ?? 0.8) / 2) : o.kind === 'box' ? 0.75 : o.kind === 'trap' && o.trap === 'fire' ? 1 : 0.6;
  const objPoint = (o: MapObject): Vec2 | null => o.kind === 'trap' && o.trap === 'shutters' ? null : o.kind === 'wallbuy' ? mountPoint(o, 0.25) : o.at;
  function hit(p: Vec2): Sel | null {
    for (let i = map.objects.length - 1; i >= 0; i--) {
      const o = map.objects[i];
      if (onFloor(o) && o.kind === 'trap' && dist(mountPoint(o.switch, 0.2), p) < 0.4) return { t: 'switch', i };
    }
    for (let i = map.objects.length - 1; i >= 0; i--) {
      const o = map.objects[i], q = objPoint(o);
      if (!onFloor(o)) continue;
      if (o.kind === 'stairs' ? insideRect(stairsGeom(o).rect, p[0], p[1]) : q && dist(q, p) < objRadius(o)) return { t: 'object', i };
    }
    for (let i = map.openings.length - 1; i >= 0; i--) {
      const o = map.openings[i];
      if (!onFloor(o)) continue;
      const w = nearestWall(pieces, o.at, 0.01);
      if (!w) { if (dist(o.at, p) < 0.6) return { t: 'opening', i }; continue; }
      const along = w.w.alongX ? p[0] - o.at[0] : p[1] - o.at[1], across = w.w.alongX ? p[1] - o.at[1] : p[0] - o.at[0];
      if (Math.abs(along) <= o.width / 2 && Math.abs(across) < 0.5) return { t: 'opening', i };
    }
    for (let i = map.rooms.length - 1; i >= 0; i--) {
      const r = map.rooms[i];
      if (!onFloor(r)) continue;
      const j = (r.voids ?? []).findIndex(v => insideRect(v.rect, p[0], p[1]));
      if (j >= 0) return { t: 'void', i, j };
    }
    let best: Sel | null = null, area = Infinity;
    map.rooms.forEach((r, i) => {
      if (!onFloor(r)) return;
      const [x1, z1, x2, z2] = r.rect, a = (x2 - x1) * (z2 - z1);
      if (p[0] >= x1 && p[0] <= x2 && p[1] >= z1 && p[1] <= z2 && a < area) { best = { t: 'room', i }; area = a; }
    });
    return best;
  }
  const cornerHit = (p: Vec2): Drag | null => {
    if (sel?.t !== 'room') return null;
    const r = map.rooms[sel.i].rect, tol = Math.max(0.35, 8 / view.s);
    for (const cx of [0, 2] as const) for (const cz of [1, 3] as const) if (dist([r[cx], r[cz]], p) < tol) return { k: 'corner', i: sel.i, corner: [cx, cz], base: map };
    return null;
  };

  // ---------- placing ----------
  function place(p: Vec2) {
    const n = clone(map);
    const add = (o: MapObject) => { n.objects.push(fl(o)); commit(n); setSel({ t: 'object', i: n.objects.length - 1 }); };
    const fail = (msg: string) => setNotice(msg);
    if (floor && (tool === 'window' || tool === 'spawn' || tool === 'trap')) return fail(`${tool === 'window' ? 'Windows' : tool === 'spawn' ? 'Spawns' : 'Traps'} go on the ground floor`);
    if (floor === FLOORS - 1 && tool === 'stairs') return fail(`Stairs cannot climb past the ${FLOOR_LABELS[FLOORS - 1].toLowerCase()}`);
    switch (tool) {
      case 'stairs': {
        const at = snapP(p, 0.25), r = roomAt(n, at[0], at[1], floor);
        if (!r) return fail('Click in a room: the stairs stand in it and climb to a room drawn over them upstairs');
        // climb along the longer side of the room, away from the wall it is nearest
        const [x1, z1, x2, z2] = r.rect, alongX = x2 - x1 >= z2 - z1;
        const facing: Facing = alongX ? (at[0] < (x1 + x2) / 2 ? 'E' : 'W') : (at[1] < (z1 + z2) / 2 ? 'S' : 'N');
        return add({ kind: 'stairs', at, facing });
      }
      case 'window': case 'door': {
        const w = nearestWall(pieces, p);
        if (!w) return fail('Click on a wall');
        n.openings.push(fl({ type: tool, at: onWall(w.w, snap(w.along, 0.25)), width: tool === 'door' ? 2.5 : 2, ...(tool === 'door' ? { cost: 750 } : {}) }));
        commit(n); setSel({ t: 'opening', i: n.openings.length - 1 }); return;
      }
      case 'spawn': return add({ kind: 'spawn', at: snapP(p, 0.25) });
      case 'perk': return add({ kind: 'perk', perk, at: snapP(p, 0.25) });
      case 'box': case 'overclock': {
        if (n.objects.some(o => o.kind === tool)) return fail(`Only one ${tool === 'box' ? 'mystery box' : 'Overclock machine'} per map: move the one there is`);
        const at = snapP(p, 0.25);
        return add({ kind: tool, at, facing: awayFromWall(n, at, floor) });
      }
      case 'prop': return add({ kind: 'prop', model, at: snapP(p, 0.25) });
      case 'wallbuy': {
        const w = nearestWall(pieces, p);
        if (!w) return fail('Click on a wall, on the side players will see the gun from');
        return add({ kind: 'wallbuy', weapon, at: onWall(w.w, snap(w.along, 0.25)), facing: w.facing });
      }
      case 'trap': {
        if (trap === 'fire') { const at = snapP(p, 0.25); return add({ kind: 'trap', trap, at, rot: 0, switch: wallSpotNear(n, at) }); }
        if (trap === 'shutters') {
          const w = nearestWall(pieces, p);
          if (!w) return fail('Click on a wall of the room whose windows the shutters protect');
          return add({ kind: 'trap', trap, switch: { at: onWall(w.w, snap(w.along, 0.25)), facing: w.facing } });
        }
        // electric: in a doorway
        let best: { at: Vec2; w: WallPiece; along: number; hw: number } | null = null;
        for (const w of pieces) for (const g of w.gaps) if (g.type === 'door') {
          const along = (g.a + g.b) / 2, at = onWall(w, along);
          if (dist(at, p) < 2.5 && (!best || dist(at, p) < dist(best.at, p))) best = { at, w, along, hw: (g.b - g.a) / 2 };
        }
        if (!best) return fail('Click on a door: the electric trap fills a doorway');
        const across = best.w.alongX ? p[1] - best.w.c : p[0] - best.w.c, facing: Facing = best.w.alongX ? (across >= 0 ? 'S' : 'N') : (across >= 0 ? 'E' : 'W');
        let swAlong = best.along + best.hw + 0.8;
        if (swAlong > best.w.b - 0.5) swAlong = best.along - best.hw - 0.8;
        return add({ kind: 'trap', trap: 'electric', at: [r3(best.at[0]), r3(best.at[1])], switch: { at: onWall(best.w, snap(swAlong, 0.25)), facing } });
      }
    }
  }

  function erase(s: Sel) {
    edit(m => {
      if (s.t === 'void') { const r = m.rooms[s.i]; r.voids!.splice(s.j!, 1); if (!r.voids!.length) delete r.voids; }
      else if (s.t === 'room') m.rooms.splice(s.i, 1);
      else if (s.t === 'opening') m.openings.splice(s.i, 1);
      else m.objects.splice(s.i, 1);
    });
    setSel(null);
  }

  // ---------- dragging ----------
  /** What the selected thing becomes when dragged to `p` (from `d.start`), applied to a copy of `d.base`. */
  function moved(d: Extract<Drag, { k: 'move' }>, p: Vec2): MapData {
    const n = clone(d.base), { sel: s } = d;
    if (s.t === 'room') {
      const dx = snap(p[0] - d.start[0], 0.5), dz = snap(p[1] - d.start[1], 0.5);
      const r = n.rooms[s.i], [x1, z1, x2, z2] = d.base.rooms[s.i].rect;
      const inside = (q: Vec2) => q[0] >= x1 - 1e-3 && q[0] <= x2 + 1e-3 && q[1] >= z1 - 1e-3 && q[1] <= z2 + 1e-3;
      const shift = (q: Vec2): Vec2 => [r3(q[0] + dx), r3(q[1] + dz)];
      r.rect = [r3(x1 + dx), r3(z1 + dz), r3(x2 + dx), r3(z2 + dz)];
      if (r.lights) r.lights = r.lights.map(shift);
      if (r.voids) r.voids = r.voids.map((v, j) => { const b = d.base.rooms[s.i].voids![j].rect; return { ...v, rect: [r3(b[0] + dx), r3(b[1] + dz), r3(b[2] + dx), r3(b[3] + dz)] }; });
      // what is in the room or on its walls moves with it
      const f = floorOf(r);
      n.openings.forEach((o, i) => { if (floorOf(o) === f && inside(d.base.openings[i].at)) o.at = shift(d.base.openings[i].at); });
      n.objects.forEach((o, i) => {
        const b = d.base.objects[i];
        if (floorOf(o) !== f) return;
        if ('at' in o && 'at' in b && inside(b.at)) o.at = shift(b.at);
        if (o.kind === 'trap' && b.kind === 'trap' && inside(b.switch.at)) o.switch.at = shift(b.switch.at);
      });
    } else if (s.t === 'void') {
      const v = n.rooms[s.i].voids![s.j!], b = d.base.rooms[s.i].voids![s.j!].rect;
      const dx = snap(p[0] - d.start[0], 0.5), dz = snap(p[1] - d.start[1], 0.5);
      v.rect = [r3(b[0] + dx), r3(b[1] + dz), r3(b[2] + dx), r3(b[3] + dz)];
    } else if (s.t === 'opening') {
      const w = nearestWall(pieces, p, 1.5);
      if (w) n.openings[s.i].at = onWall(w.w, snap(w.along, 0.25));
    } else if (s.t === 'switch') {
      const o = n.objects[s.i], w = nearestWall(pieces, p, 1.5);
      if (o.kind === 'trap' && w) o.switch = { at: onWall(w.w, snap(w.along, 0.25)), facing: w.facing };
    } else {
      const o = n.objects[s.i];
      if (o.kind === 'wallbuy') {
        const w = nearestWall(pieces, p, 1.5);
        if (w) { o.at = onWall(w.w, snap(w.along, 0.25)); o.facing = w.facing; }
      } else if (o.kind === 'trap' && o.trap === 'electric') {
        for (const w of pieces) for (const g of w.gaps) if (g.type === 'door') { const at = onWall(w, (g.a + g.b) / 2); if (dist(at, p) < 1.5) o.at = [r3(at[0]), r3(at[1])]; }
      } else if ('at' in o) {
        const b = d.base.objects[s.i] as { at: Vec2 };
        o.at = snapP([b.at[0] + p[0] - d.start[0], b.at[1] + p[1] - d.start[1]], 0.25);
      }
    }
    return n;
  }

  function onPointerDown(e: RPointerEvent<SVGSVGElement>) {
    rootRef.current?.focus();
    const p = toWorld(e.clientX, e.clientY);
    (e.target as Element).setPointerCapture?.(e.pointerId);
    if (e.button === 1 || e.button === 2) { setDrag({ k: 'pan', x: e.clientX, y: e.clientY, v: view }); return; }
    if (e.button !== 0) return;
    if (tool === 'room') { const a = snapP(p, 0.5); setDrag({ k: 'newRoom', a, b: a }); return; }
    if (tool === 'void') {
      if (!floor) { setNotice('Voids open an upstairs floor onto the room below: switch to the 1st floor'); return; }
      const a = snapP(p, 0.5); setDrag({ k: 'newRoom', a, b: a, void: true }); return;
    }
    if (tool === 'erase') { const h = hit(p); if (h) erase(h.t === 'switch' ? { t: 'object', i: h.i } : h); return; }
    if (tool !== 'select') { place(p); return; }
    const c = cornerHit(p);
    if (c) { setDrag(c); return; }
    const h = hit(p);
    setSel(h);
    setDrag(h ? { k: 'move', sel: h, start: p, base: map, moved: false } : { k: 'pan', x: e.clientX, y: e.clientY, v: view });
  }
  function onPointerMove(e: RPointerEvent<SVGSVGElement>) {
    const p = toWorld(e.clientX, e.clientY);
    setCursor(p);
    const drag = dragRef.current;
    if (!drag) return;
    if (drag.k === 'pan') setView({ ...drag.v, cx: drag.v.cx - (e.clientX - drag.x) / view.s, cz: drag.v.cz - (e.clientY - drag.y) / view.s });
    else if (drag.k === 'newRoom') setDrag({ ...drag, b: snapP(p, 0.5) });
    else if (drag.k === 'corner') {
      const n = clone(drag.base), r = n.rooms[drag.i], q = snapP(p, 0.5);
      r.rect[drag.corner[0]] = q[0]; r.rect[drag.corner[1]] = q[1];
      const [x1, z1, x2, z2] = r.rect;
      r.rect = [Math.min(x1, x2), Math.min(z1, z2), Math.max(x1, x2), Math.max(z1, z2)] as Rect;
      delete r.lights;
      preview(n);
    } else if (drag.k === 'move') {
      if (!drag.moved && dist(p, drag.start) * view.s < 4) return;
      preview(moved(drag, p)); if (!drag.moved) setDrag({ ...drag, moved: true });
    }
  }
  function onPointerUp(e: RPointerEvent<SVGSVGElement>) {
    const drag = dragRef.current, map = mapRef.current;
    if (drag?.k === 'newRoom' && drag.void) {
      const a = drag.a, b = snapP(toWorld(e.clientX, e.clientY), 0.5), rect: Rect = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
      const i = map.rooms.findIndex(r => floorOf(r) === floor && insideRect(r.rect, (rect[0] + rect[2]) / 2, (rect[1] + rect[3]) / 2));
      if (rect[2] - rect[0] < 1 || rect[3] - rect[1] < 1) { if (rect[2] > rect[0] || rect[3] > rect[1]) setNotice('Voids are 1 m wide at least'); }
      else if (i < 0) setNotice('Draw the void inside a room of this floor');
      else {
        const n = clone(map), r = n.rooms[i];
        const c: Rect = [Math.max(rect[0], r.rect[0]), Math.max(rect[1], r.rect[1]), Math.min(rect[2], r.rect[2]), Math.min(rect[3], r.rect[3])]; // kept inside the room
        r.voids = [...(r.voids ?? []), { rect: c }];
        commit(n, map); setSel({ t: 'void', i, j: r.voids.length - 1 });
      }
    } else if (drag?.k === 'newRoom') {
      const a = drag.a, b = snapP(toWorld(e.clientX, e.clientY), 0.5), rect: Rect = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
      if (rect[2] - rect[0] >= LIMITS.roomMin && rect[3] - rect[1] >= LIMITS.roomMin) {
        const id = nextRoomId(map);
        const room: MapRoom = { id, name: 'Room ' + id, rect, theme: map.rooms[map.rooms.length - 1]?.theme ?? 'bunker', ...(map.rooms.length || floor ? {} : { start: true }), ...(floor ? { floor } : {}) };
        commit({ ...map, rooms: [...map.rooms, room] }); setSel({ t: 'room', i: map.rooms.length });
      } else if (rect[2] > rect[0] || rect[3] > rect[1]) setNotice(`Rooms are ${LIMITS.roomMin} m wide at least`);
    } else if ((drag?.k === 'move' && drag.moved) || drag?.k === 'corner') {
      if (JSON.stringify(drag.base) !== JSON.stringify(map)) commit(map, drag.base);
    }
    setDrag(null);
  }
  function onWheel(e: React.WheelEvent) {
    const p = toWorld(e.clientX, e.clientY), s = Math.max(4, Math.min(120, view.s * Math.pow(1.0015, -e.deltaY)));
    // keep the point under the cursor in place
    setView({ s, cx: p[0] - (p[0] - view.cx) * view.s / s, cz: p[1] - (p[1] - view.cz) * view.s / s });
  }

  // ---------- keyboard ----------
  function onKeyDown(e: React.KeyboardEvent) {
    e.stopPropagation(); // the game listens on window
    if ((e.target as HTMLElement).closest('input, select, textarea')) return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); redo(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if ((k === 'delete' || k === 'backspace') && sel) { e.preventDefault(); erase(sel.t === 'switch' ? { t: 'object', i: sel.i } : sel); return; }
    if (k === 'escape') { if (sel) setSel(null); else setTool('select'); return; }
    if (k === 'q' && sel && sel.t !== 'room') { rotate(sel); return; }
    if (k === 'pageup' || k === 'pagedown') { e.preventDefault(); changeFloor(floor + (k === 'pageup' ? 1 : -1)); return; }
    const t = TOOLS.find(x => x.key.toLowerCase() === k);
    if (t) setTool(t.id);
  }
  /** Q: turn the selection a step (props 45°, machines and stairs a quarter, fire grates across). */
  function rotate(s: Sel) {
    const o = map.objects[s.i];
    if (s.t !== 'object' || !o) return;
    edit(m => {
      const x = m.objects[s.i];
      if (x.kind === 'prop') x.rot = r3(((x.rot ?? 0) + Math.PI / 4) % (Math.PI * 2));
      else if (x.kind === 'box' || x.kind === 'overclock' || x.kind === 'stairs') x.facing = FACINGS[(FACINGS.indexOf(x.facing) + 1) % 4];
      else if (x.kind === 'trap' && x.trap === 'fire') x.rot = x.rot ? 0 : 1;
    });
  }

  function changeFloor(f: number) {
    if (f < 0 || f >= FLOORS || f === floor) return;
    setFloor(f); setSel(null);
  }

  // ---------- files ----------
  function exportMap() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(map, null, 1) + '\n'], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = mapFileName(map); a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNotice(check.map ? 'Exported ' + mapFileName(map) : 'Exported — the map is not playable yet');
  }
  async function importFile(f: File) {
    const text = await f.text();
    let v: unknown;
    try { v = JSON.parse(text); } catch { setNotice('This file is not valid JSON'); return; }
    const c = checkDraft(v);
    if (!c.draft) { setNotice(c.errors[0] ?? 'Not a Kinoxd map'); return; }
    replaceAll(c.draft);
    setNotice(c.map ? `Imported ${c.draft.name}` : `Imported ${c.draft.name} — fix the problems listed to play it`);
  }
  function saveToLibrary() {
    if (!check.map) { setNotice('Fix the problems listed first'); return; }
    const replaced = saveCustomMap(check.map);
    setLibRev(r => r + 1); onLibrary();
    setNotice(replaced ? `Updated "${map.name}" in My maps` : `Saved "${map.name}" in My maps`);
  }

  // ---------- drawing ----------
  const px = 1 / view.s; // one screen pixel, in metres
  const selRoom = sel?.t === 'room' ? map.rooms[sel.i] : null;
  const selOpening = sel?.t === 'opening' ? map.openings[sel.i] : null;
  const selVoid = sel?.t === 'void' ? map.rooms[sel.i]?.voids?.[sel.j!] ?? null : null;
  const selObject = sel && (sel.t === 'object' || sel.t === 'switch') ? map.objects[sel.i] : null;
  const isSel = (t: Sel['t'], i: number) => sel?.t === t && sel.i === i;
  const gridLines = useMemo(() => {
    const out: ReactNode[] = [];
    const x0 = Math.floor(view.cx - size.w / 2 / view.s), x1 = Math.ceil(view.cx + size.w / 2 / view.s);
    const z0 = Math.floor(view.cz - size.h / 2 / view.s), z1 = Math.ceil(view.cz + size.h / 2 / view.s);
    const step = view.s < 10 ? 5 : 1;
    for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) out.push(<line key={'x' + x} x1={x} y1={z0} x2={x} y2={z1} className={x % 5 === 0 ? 'major' : ''} />);
    for (let z = Math.ceil(z0 / step) * step; z <= z1; z += step) out.push(<line key={'z' + z} x1={x0} y1={z} x2={x1} y2={z} className={z % 5 === 0 ? 'major' : ''} />);
    return out;
  }, [view, size]);

  const arrow = (at: Vec2, f: Facing, len = 0.5) => {
    const [dx, dz] = FACING_VEC[f], [x, z] = at, ex = x + dx * len, ez = z + dz * len;
    return <path className="arrow" d={`M${x} ${z}L${ex} ${ez}M${ex - dx * 0.18 - dz * 0.14} ${ez - dz * 0.18 + dx * 0.14}L${ex} ${ez}L${ex - dx * 0.18 + dz * 0.14} ${ez - dz * 0.18 - dx * 0.14}`} />;
  };
  function drawObject(o: MapObject, i: number) {
    const s = isSel('object', i) ? ' sel' : '';
    switch (o.kind) {
      case 'stairs': {
        const g = stairsGeom(o), [x1, z1, x2, z2] = g.rect, steps: ReactNode[] = [];
        for (let k = 1; k < 8; k++) {
          const t = k / 8 * STAIRS.length, a: Vec2 = [g.low[0] + g.dir[0] * t, g.low[1] + g.dir[1] * t];
          steps.push(g.dir[0] ? <line key={k} x1={a[0]} y1={z1} x2={a[0]} y2={z2} /> : <line key={k} x1={x1} y1={a[1]} x2={x2} y2={a[1]} />);
        }
        return <g key={i} className={'obj stairs' + s}><rect x={x1} y={z1} width={x2 - x1} height={z2 - z1} />{steps}
          {arrow([g.low[0] + g.dir[0] * 0.6, g.low[1] + g.dir[1] * 0.6], o.facing, 3.6)}
          <text className="small" x={g.foot[0]} y={g.foot[1]}>{o.cost ? `UP · ${o.cost}` : 'UP'}</text></g>;
      }
      case 'spawn': return <g key={i} className={'obj spawn' + s}><circle cx={o.at[0]} cy={o.at[1]} r={0.4} /><text x={o.at[0]} y={o.at[1]}>P</text></g>;
      case 'perk': return <g key={i} className={'obj perk' + s}><rect x={o.at[0] - 0.5} y={o.at[1] - 0.5} width={1} height={1} style={{ fill: PERK_COLORS[o.perk] }} /><text x={o.at[0]} y={o.at[1]}>{PERK_LABELS[o.perk]?.[0]}</text></g>;
      case 'box': case 'overclock': {
        const along = o.facing === 'N' || o.facing === 'S', [w, d] = o.kind === 'box' ? [1.4, 0.7] : [1.1, 1.1];
        return <g key={i} className={'obj ' + o.kind + s}><rect x={o.at[0] - (along ? w : d) / 2} y={o.at[1] - (along ? d : w) / 2} width={along ? w : d} height={along ? d : w} />
          <text x={o.at[0]} y={o.at[1]}>{o.kind === 'box' ? '?' : 'OC'}</text>{arrow(o.at, o.facing, 0.8)}</g>;
      }
      case 'wallbuy': {
        const [x, z] = mountPoint(o, 0.12), along = o.facing === 'N' || o.facing === 'S';
        return <g key={i} className={'obj wallbuy' + s}><rect x={x - (along ? 0.75 : 0.12)} y={z - (along ? 0.12 : 0.75)} width={along ? 1.5 : 0.24} height={along ? 0.24 : 1.5} />
          <text className="small" x={x + FACING_VEC[o.facing][0] * 0.5} y={z + FACING_VEC[o.facing][1] * 0.5}>{WEAPON_LABELS[o.weapon]}</text></g>;
      }
      case 'prop': {
        const r = Math.max(0.3, (o.size ?? 0.8) / 2);
        return <g key={i} className={'obj prop' + (o.collide === false ? ' ghost' : '') + s} transform={`rotate(${deg(o.rot ?? 0)} ${o.at[0]} ${o.at[1]})`}>
          <circle cx={o.at[0]} cy={o.at[1]} r={r} /><line x1={o.at[0]} y1={o.at[1]} x2={o.at[0]} y2={o.at[1] + r} />
          <text className="small" x={o.at[0]} y={o.at[1] - r - 0.2}>{o.model}</text></g>;
      }
      case 'trap': {
        const sw = mountPoint(o.switch, 0.2), swSel = isSel('switch', i) ? ' sel' : '';
        let zone: ReactNode = null;
        if (o.trap === 'fire') { const [hx, hz] = o.rot ? [1.8, 1] : [1, 1.8]; zone = <rect className="zone fire" x={o.at[0] - hx} y={o.at[1] - hz} width={hx * 2} height={hz * 2} />; }
        else if (o.trap === 'electric') zone = <circle className="zone elec" cx={o.at[0]} cy={o.at[1]} r={0.6} />;
        return <g key={i} className={'obj trap' + s}>{zone}
          {'at' in o && <line className="link" x1={o.at[0]} y1={o.at[1]} x2={sw[0]} y2={sw[1]} />}
          <rect className={'switch' + swSel} x={sw[0] - 0.2} y={sw[1] - 0.2} width={0.4} height={0.4} />
          <text className="small" x={sw[0] + FACING_VEC[o.switch.facing][0] * 0.55} y={sw[1] + FACING_VEC[o.switch.facing][1] * 0.55}>{TRAP_LABELS[o.trap].split(' ')[0]}</text></g>;
      }
    }
  }

  const tl = view.s >= 14; // labels readable
  const vb = `${view.cx - size.w / 2 / view.s} ${view.cz - size.h / 2 / view.s} ${size.w / view.s} ${size.h / view.s}`;
  const newRoom = drag?.k === 'newRoom' ? drag : null;
  const field = (label: string, el: ReactNode) => <label className="edField"><span>{label}</span>{el}</label>;
  const numIn = (v: number, set: (n: number) => void, step = 0.25, min?: number, max?: number) =>
    <input type="number" value={v} step={step} min={min} max={max} onChange={e => { const n = parseFloat(e.target.value); if (Number.isFinite(n)) set(n); }} />;
  const objEdit = (fn: (o: MapObject) => void) => edit(m => fn(m.objects[sel!.i]));

  return (
    <div className="mapEditor" ref={rootRef} tabIndex={-1} onKeyDown={onKeyDown} onContextMenu={e => e.preventDefault()}>
      <header className="edTop">
        <b className="edTitle">MAP EDITOR</b>
        <div className="edActions">
          <button className="edBtn" onClick={() => { replaceAll(blankMap()); setNotice('New map'); }}>New</button>
          <button className="edBtn" onClick={() => { const b = clone(builtinMap('bunker')!); replaceAll({ ...b, id: 'bunker-copy', name: 'Bunker copy', author: '' }); setNotice('Started from a copy of Bunker'); }}>Copy Bunker</button>
          <button className={'edBtn' + (libOpen ? ' on' : '')} onClick={() => setLibOpen(v => !v)}>My maps ({library.length})</button>
          <button className="edBtn" onClick={() => fileRef.current?.click()}>Import</button>
          <button className="edBtn" onClick={exportMap}>Export</button>
          <button className="edBtn" disabled={!check.map} onClick={saveToLibrary}>Save to My maps</button>
          <button className="edBtn" disabled={!past.length} onClick={undo} title="Ctrl+Z">Undo</button>
          <button className="edBtn" disabled={!future.length} onClick={redo} title="Ctrl+Shift+Z">Redo</button>
          <button className="edBtn play" disabled={!check.map || !allowPlay} title={allowPlay ? '' : 'This server only plays its own maps: export yours to play it locally'}
            onClick={() => check.map && onPlay(check.map)}>Test play</button>
          <button className="edBtn" onClick={onClose}>Close</button>
        </div>
        <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={e => { const f = e.target.files?.[0]; if (f) importFile(f); e.target.value = ''; }} />
      </header>
      {libOpen && <div className="edLib">
        {!library.length && <p className="hint">Maps you save land here, and in the map list of the menu.</p>}
        {library.map(m => <div key={m.id} className="edLibRow">
          <b>{m.name}</b><small>{m.id}</small>
          <button className="edBtn" onClick={() => { replaceAll(clone(m)); setLibOpen(false); setNotice(`Opened ${m.name}`); }}>Open</button>
          <button className="edBtn danger" onClick={() => { deleteCustomMap(m.id); setLibRev(r => r + 1); onLibrary(); setNotice(`Deleted ${m.name}`); }}>Delete</button>
        </div>)}
      </div>}

      <nav className="edTools">
        <div className="edFloors" role="tablist" aria-label="Floor">
          {FLOOR_LABELS.slice(0, FLOORS).map((l, f) => <button key={f} role="tab" aria-selected={floor === f} className={floor === f ? 'on' : ''} onClick={() => changeFloor(f)}
            title="Page Up / Page Down">{l}<small>{map.rooms.filter(r => floorOf(r) === f).length}</small></button>)}
        </div>
        {TOOLS.map(t => <button key={t.id} className={tool === t.id ? 'on' : ''} onClick={() => setTool(t.id)} title={`${t.label} (${t.key})`}>{t.label}<kbd>{t.key}</kbd></button>)}
        <div className="edToolOpts">
          {tool === 'perk' && <select value={perk} onChange={e => setPerk(e.target.value)}>{PERK_IDS.map(p => <option key={p} value={p}>{PERK_LABELS[p]}</option>)}</select>}
          {tool === 'wallbuy' && <select value={weapon} onChange={e => setWeapon(e.target.value)}>{WALLBUY_WEAPONS.map(w => <option key={w} value={w}>{WEAPON_LABELS[w]}</option>)}</select>}
          {tool === 'prop' && <select value={model} onChange={e => setModel(e.target.value)}>{PROP_MODELS.map(p => <option key={p}>{p}</option>)}</select>}
          {tool === 'trap' && <select value={trap} onChange={e => setTrap(e.target.value as TrapKind)}>{TRAP_KINDS.map(t => <option key={t} value={t}>{TRAP_LABELS[t]}</option>)}</select>}
        </div>
      </nav>

      <svg ref={svgRef} className={'edCanvas tool-' + tool} viewBox={vb} preserveAspectRatio="xMidYMid meet"
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerLeave={() => setCursor(null)} onWheel={onWheel}
        style={{ ['--px' as string]: px }}>
        <g className="grid">{gridLines}</g>
        <line className="axis" x1={-LIMITS.coord} y1={0} x2={LIMITS.coord} y2={0} /><line className="axis" x1={0} y1={-LIMITS.coord} x2={0} y2={LIMITS.coord} />
        {floor > 0 && map.rooms.map((r, i) => floorOf(r) !== floor - 1 ? null
          : <rect key={'gr' + i} className="ghostRoom" x={r.rect[0]} y={r.rect[1]} width={r.rect[2] - r.rect[0]} height={r.rect[3] - r.rect[1]} />)}
        {map.rooms.map((r, i) => {
          if (!onFloor(r)) return null;
          const [x1, z1, x2, z2] = r.rect;
          return <g key={'r' + i} className={'room' + (isSel('room', i) ? ' sel' : '') + (r.start ? ' start' : '')}>
            <rect x={x1} y={z1} width={x2 - x1} height={z2 - z1} style={{ fill: THEMES[r.theme].color }} />
            {tl && <text className="roomName" x={(x1 + x2) / 2} y={z1 + 0.9}>{r.name}{r.start ? ' ★' : ''}</text>}
          </g>;
        })}
        {map.rooms.flatMap((r, i) => (r.voids ?? []).map((v, j) => {
          const [x1, z1, x2, z2] = v.rect, f = floorOf(r);
          if (f === floor) return <g key={`v${i}-${j}`} className={'void' + (v.drop ? ' drop' : '') + (isSel('void', i) && sel?.j === j ? ' sel' : '')}>
            <rect x={x1} y={z1} width={x2 - x1} height={z2 - z1} />{tl && <text className="small" x={(x1 + x2) / 2} y={(z1 + z2) / 2}>{v.drop ? 'VOID · DROP' : 'VOID'}</text>}</g>;
          if (f === floor + 1) return <rect key={`v${i}-${j}`} className="openAbove" x={x1} y={z1} width={x2 - x1} height={z2 - z1} />;
          return null;
        }))}
        {pieces.map((w, i) => {
          const segs: ReactNode[] = [], t = WALL_T;
          const box = (a: number, b: number, cls: string, k: string) => segs.push(w.alongX
            ? <rect key={k} className={cls} x={a} y={w.c - t / 2} width={b - a} height={t} />
            : <rect key={k} className={cls} x={w.c - t / 2} y={a} width={t} height={b - a} />);
          let cur = w.a;
          w.gaps.forEach((g, j) => { if (g.a > cur) box(cur, g.a, 'wall', 'w' + j); box(g.a, g.b, g.type + (isSel('opening', g.opening) ? ' sel' : ''), 'g' + j); cur = g.b; });
          if (w.b > cur) box(cur, w.b, 'wall', 'end');
          return <g key={'w' + i}>{segs}</g>;
        })}
        {map.openings.map((o, i) => !onFloor(o) || (nearestWall(pieces, o.at, 0.01) && pieces.some(w => w.gaps.some(g => g.opening === i))) ? null
          : <circle key={'bad' + i} className={'badOpening' + (isSel('opening', i) ? ' sel' : '')} cx={o.at[0]} cy={o.at[1]} r={0.5} />)}
        {map.objects.map((o, i) => {
          if (o.kind === 'stairs' && floorOf(o) === floor - 1) {
            // stairs from the floor below come up through a hole in this one
            const [x1, z1, x2, z2] = stairsGeom(o).rect, h = stairsGeom(o).head;
            return <g key={i} className="well"><rect x={x1} y={z1} width={x2 - x1} height={z2 - z1} /><text className="small" x={h[0]} y={h[1]}>DOWN</text></g>;
          }
          return onFloor(o) ? drawObject(o, i) : null;
        })}
        {selRoom && ([0, 2] as const).flatMap(cx => ([1, 3] as const).map(cz =>
          <rect key={cx + '' + cz} className="handle" x={selRoom.rect[cx] - 5 * px} y={selRoom.rect[cz] - 5 * px} width={10 * px} height={10 * px} />))}
        {newRoom && <rect className={newRoom.void ? 'newRoom void' : 'newRoom'} x={Math.min(newRoom.a[0], newRoom.b[0])} y={Math.min(newRoom.a[1], newRoom.b[1])}
          width={Math.abs(newRoom.b[0] - newRoom.a[0])} height={Math.abs(newRoom.b[1] - newRoom.a[1])} />}
      </svg>

      <aside className="edSide">
        <section>
          <h4>Map</h4>
          {field('Name', <input value={map.name} maxLength={LIMITS.nameLen} onChange={e => {
            const name = e.target.value;
            edit(m => { if (m.id === slug(m.name) || m.id === 'my-map') m.id = slug(name); m.name = name; });
          }} />)}
          {field('File id', <input value={map.id} maxLength={40} onChange={e => edit(m => { m.id = e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''); })} />)}
          {field('Author', <input value={map.author ?? ''} maxLength={LIMITS.nameLen} onChange={e => edit(m => { m.author = e.target.value; })} />)}
          {field('Outside', <select value={map.exterior ?? 'none'} onChange={e => edit(m => { m.exterior = e.target.value as NonNullable<MapData['exterior']>; })}>
            <option value="none">Open ground</option><option value="street">Night street (made for Bunker)</option><option value="grounds">Estate grounds (wall, trees, graves)</option></select>)}
        </section>

        {selRoom && <section>
          <h4>Room</h4>
          {field('Name', <input value={selRoom.name} maxLength={LIMITS.nameLen} onChange={e => edit(m => { m.rooms[sel!.i].name = e.target.value; })} />)}
          {field('Look', <select value={selRoom.theme} onChange={e => edit(m => { m.rooms[sel!.i].theme = e.target.value as Theme; })}>
            {Object.entries(THEMES).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}</select>)}
          {floor === 0 && <label className="edCheck"><input type="checkbox" checked={!!selRoom.start} onChange={e => edit(m => { const r = m.rooms[sel!.i]; if (e.target.checked) r.start = true; else delete r.start; })} />Start room (open from the start)</label>}
          <div className="edRow">
            {(['X min', 'Z min', 'X max', 'Z max'] as const).map((l, k) => <span key={l}>{field(l, numIn(selRoom.rect[k], v => edit(m => { const r = m.rooms[sel!.i]; r.rect[k] = v; delete r.lights; }), 0.5))}</span>)}
          </div>
          <p className="hint">{FLOOR_LABELS[floorOf(selRoom)]} · {r3(selRoom.rect[2] - selRoom.rect[0])} × {r3(selRoom.rect[3] - selRoom.rect[1])} m{selRoom.lights ? ` · ${selRoom.lights.length} placed lights` : ' · lights spread automatically'}</p>
          <button className="edBtn danger" onClick={() => erase(sel!)}>Delete room</button>
        </section>}

        {selVoid && <section>
          <h4>Void</h4>
          <div className="edRow">
            {(['X min', 'Z min', 'X max', 'Z max'] as const).map((l, k) => <span key={l}>{field(l, numIn(selVoid.rect[k], v => edit(m => { m.rooms[sel!.i].voids![sel!.j!].rect[k] = v; }), 0.5))}</span>)}
          </div>
          <label className="edCheck"><input type="checkbox" checked={!!selVoid.drop} onChange={e => edit(m => { const v = m.rooms[sel!.i].voids![sel!.j!]; if (e.target.checked) v.drop = true; else delete v.drop; })} />No railing: players may drop through (zombies still take the stairs)</label>
          <p className="hint">In {map.rooms[sel!.i].name} · {r3(selVoid.rect[2] - selVoid.rect[0])} × {r3(selVoid.rect[3] - selVoid.rect[1])} m. Drag it to move it.</p>
          <button className="edBtn danger" onClick={() => erase(sel!)}>Delete void</button>
        </section>}

        {selOpening && <section>
          <h4>{selOpening.type === 'door' ? 'Door' : 'Window'}</h4>
          {field('Width (m)', numIn(selOpening.width, v => edit(m => { m.openings[sel!.i].width = v; }), 0.25, selOpening.type === 'door' ? 1.5 : 1.2, selOpening.type === 'door' ? 5 : 4))}
          {selOpening.type === 'door' && field('Price', numIn(selOpening.cost ?? 750, v => edit(m => { (m.openings[sel!.i] as MapOpening).cost = Math.round(v); }), 250, 0, 100000))}
          <button className="edBtn danger" onClick={() => erase(sel!)}>Delete</button>
        </section>}

        {selObject && <section>
          <h4>{selObject.kind === 'trap' ? TRAP_LABELS[selObject.trap] : TOOLS.find(t => t.id === selObject.kind)?.label}</h4>
          {selObject.kind === 'perk' && field('Perk', <select value={selObject.perk} onChange={e => objEdit(o => { if (o.kind === 'perk') o.perk = e.target.value; })}>
            {PERK_IDS.map(p => <option key={p} value={p}>{PERK_LABELS[p]}</option>)}</select>)}
          {selObject.kind === 'wallbuy' && field('Weapon', <select value={selObject.weapon} onChange={e => objEdit(o => { if (o.kind === 'wallbuy') o.weapon = e.target.value; })}>
            {WALLBUY_WEAPONS.map(w => <option key={w} value={w}>{WEAPON_LABELS[w]}</option>)}</select>)}
          {(selObject.kind === 'box' || selObject.kind === 'overclock' || selObject.kind === 'stairs') && field(selObject.kind === 'stairs' ? 'Climbs toward' : 'Faces', <select value={selObject.facing} onChange={e => objEdit(o => { if (o.kind === 'box' || o.kind === 'overclock' || o.kind === 'stairs') o.facing = e.target.value as Facing; })}>
            {FACINGS.map(f => <option key={f} value={f}>{({ N: 'North (up)', E: 'East (right)', S: 'South (down)', W: 'West (left)' })[f]}</option>)}</select>)}
          {selObject.kind === 'stairs' && <>
            {field('Price (0 = open from the start)', numIn(selObject.cost ?? 0, v => objEdit(o => { if (o.kind === 'stairs') { if (v > 0) o.cost = Math.round(v); else delete o.cost; } }), 250, 0, 100000))}
            <p className="hint">{STAIRS.length} × {STAIRS.width} m, from the {FLOOR_LABELS[floor].toLowerCase()} to the {FLOOR_LABELS[floor + 1]?.toLowerCase()}. Draw a room over the whole flight up there.</p>
          </>}
          {selObject.kind === 'prop' && <>
            {field('Model', <select value={selObject.model} onChange={e => objEdit(o => { if (o.kind === 'prop') o.model = e.target.value; })}>{PROP_MODELS.map(p => <option key={p}>{p}</option>)}</select>)}
            {field('Rotation (°)', numIn(deg(selObject.rot ?? 0), v => objEdit(o => { if (o.kind === 'prop') o.rot = r3(v * Math.PI / 180); }), 15))}
            {field('Size (m, empty = model size)', <input type="number" step={0.1} min={0.1} max={20} value={selObject.size ?? ''} onChange={e => objEdit(o => {
              if (o.kind !== 'prop') return; const n = parseFloat(e.target.value); if (Number.isFinite(n) && n > 0) o.size = n; else delete o.size;
            })} />)}
            {field('Height (m)', numIn(selObject.y ?? 0, v => objEdit(o => { if (o.kind === 'prop') { if (v > 0) o.y = v; else delete o.y; } }), 0.1, 0, 10))}
            <label className="edCheck"><input type="checkbox" checked={selObject.collide !== false} onChange={e => objEdit(o => { if (o.kind === 'prop') { if (e.target.checked) delete o.collide; else o.collide = false; } })} />Solid (blocks players and bullets)</label>
          </>}
          {selObject.kind === 'trap' && selObject.trap === 'fire' && <label className="edCheck"><input type="checkbox" checked={!!selObject.rot} onChange={e => objEdit(o => { if (o.kind === 'trap' && o.trap === 'fire') o.rot = e.target.checked ? 1 : 0; })} />Turned a quarter</label>}
          {selObject.kind === 'trap' && <p className="hint">Drag the red switch to move it along the walls.</p>}
          {selObject.kind !== 'trap' && selObject.kind !== 'wallbuy' && 'at' in selObject && <p className="hint">At ({selObject.at[0]}, {selObject.at[1]}) · Q rotates</p>}
          <button className="edBtn danger" onClick={() => erase({ t: 'object', i: sel!.i })}>Delete</button>
        </section>}

        <section className="edCheckList">
          <h4>{check.map ? 'Ready to play' : `${check.errors.length} problem${check.errors.length > 1 ? 's' : ''}`}</h4>
          <ul>
            {check.errors.map((e, i) => <li key={'e' + i} className="err">{e}</li>)}
            {check.warnings.map((w, i) => <li key={'w' + i} className="warn">{w}</li>)}
            {check.map && !check.warnings.length && <li className="ok">Everything checks out.</li>}
          </ul>
        </section>
        <p className="hint">{TOOLS.find(t => t.id === tool)!.hint}</p>
        {floor > 0 && !map.rooms.some(onFloor) && <p className="hint">The {FLOOR_LABELS[floor].toLowerCase()} is empty: draw rooms over the floor below (shown dashed), then put stairs downstairs to reach them.</p>}
      </aside>

      <footer className="edStatus">
        <span>{cursor ? `x ${cursor[0].toFixed(1)} · z ${cursor[1].toFixed(1)}` : ''}</span>
        <span>{FLOOR_LABELS[floor]} · {map.rooms.length} rooms · {map.openings.length} openings · {map.objects.length} objects · autosaved in this browser</span>
        {notice && <span className="edNotice">{notice}</span>}
      </footer>
    </div>
  );
}
