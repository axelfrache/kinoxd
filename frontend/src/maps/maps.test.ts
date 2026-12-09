import { describe, expect, it } from 'vitest';
import { blankMap, PERK_IDS, PROP_MODELS, WALLBUY_WEAPONS, type MapData } from './format';
import { computeWalls, reachableRooms } from './layout';
import { checkMap, checkMapText } from './validate';
import { BUILTIN_MAPS, builtinMap } from './builtin';
import { PERKS } from '../game/perks';
import { WEAPONS } from '../game/weapons';
import { MODELS } from '../game/assets';

const bunker = () => structuredClone(builtinMap('bunker')!);
const r3 = (n: number) => Math.round(n * 1000) / 1000;

describe('built-in maps', () => {
  it('are all valid', () => {
    for (const m of BUILTIN_MAPS) expect(checkMap(m).errors).toEqual([]);
  });

  it('Bunker has the walls the game was hand-built with', () => {
    const { pieces, errors } = computeWalls(bunker());
    expect(errors).toEqual([]);
    const got = pieces.map(p => ({ alongX: p.alongX, c: p.c, a: r3(p.a), b: r3(p.b), gaps: p.gaps.map(g => [g.type, r3(g.a), r3(g.b)]) }))
      .sort((p, q) => Number(p.alongX) - Number(q.alongX) || p.c - q.c || p.a - q.a);
    expect(got).toEqual([
      { alongX: false, c: -10, a: -9.8, b: 9.8, gaps: [['window', -1, 1]] },
      { alongX: false, c: 10, a: -9.8, b: -8.2, gaps: [] },
      { alongX: false, c: 10, a: -7.8, b: 7.8, gaps: [['door', -1.5, 1.5]] },
      { alongX: false, c: 10, a: 8.2, b: 9.8, gaps: [] },
      { alongX: false, c: 26, a: -7.8, b: 7.8, gaps: [['window', -1, 1]] },
      { alongX: true, c: -10, a: -10.2, b: 10.2, gaps: [['window', -1, 1]] },
      { alongX: true, c: -8, a: 9.8, b: 26.2, gaps: [['window', 17, 19]] },
      { alongX: true, c: 8, a: 9.8, b: 26.2, gaps: [['window', 21, 23]] },
      { alongX: true, c: 10, a: -10.2, b: 10.2, gaps: [['window', -6, -4]] },
    ]);
  });

  it('Bunker windows let zombies into the right room and the door links both rooms', () => {
    const m = bunker(), { pieces } = computeWalls(m);
    const gaps = pieces.flatMap(p => p.gaps);
    expect(gaps.filter(g => g.type === 'window').map(g => g.room).sort()).toEqual(['A', 'A', 'A', 'B', 'B', 'B']);
    const door = gaps.find(g => g.type === 'door')!;
    expect([door.minus, door.plus, door.cost]).toEqual(['A', 'B', 750]);
    expect([...reachableRooms(m, pieces)].sort()).toEqual(['A', 'B']);
  });
});

describe('map content', () => {
  it('only references things the game has', () => {
    expect([...PERK_IDS].sort()).toEqual(Object.keys(PERKS).sort());
    for (const w of WALLBUY_WEAPONS) expect(WEAPONS[w]?.model).toBeTruthy();
    for (const p of PROP_MODELS) expect(MODELS).toHaveProperty(p);
  });
});

describe('validation', () => {
  const errs = (m: unknown) => checkMap(m).errors.join(' | ');

  it('accepts the blank map the editor starts from', () => {
    expect(checkMap(blankMap()).errors).toEqual([]);
  });

  it('rejects what is not a map', () => {
    expect(checkMapText('{').errors).toEqual(['This file is not valid JSON']);
    expect(errs({ hello: 1 })).toMatch(/Not a Kinoxd map/);
    expect(errs({ ...blankMap(), version: 3 })).toMatch(/Unsupported map version/);
    expect(errs({ ...blankMap(), id: 'Bad Id' })).toMatch(/id/);
  });

  it('drops unknown fields', () => {
    const m = { ...blankMap(), extra: 'x', rooms: blankMap().rooms.map(r => ({ ...r, junk: true })) };
    const out = checkMap(m).map!;
    expect(out).not.toHaveProperty('extra');
    expect(out.rooms[0]).not.toHaveProperty('junk');
  });

  it('needs a playable layout', () => {
    const m = blankMap();
    expect(errs({ ...m, openings: [] })).toMatch(/needs at least one/);
    expect(errs({ ...m, objects: m.objects.filter(o => o.kind !== 'spawn') })).toMatch(/No player spawn/);
    expect(errs({ ...m, objects: m.objects.filter(o => o.kind !== 'box') })).toMatch(/No mystery box/);
    expect(errs({ ...m, rooms: m.rooms.map(r => ({ ...r, start: false })) })).toMatch(/No start room/);
    expect(errs({ ...m, rooms: [...m.rooms, { id: 'B', name: 'B', rect: [0, 0, 8, 8], theme: 'bunker' }] })).toMatch(/overlap/);
  });

  it('checks openings against the walls', () => {
    const m = blankMap();
    expect(errs({ ...m, openings: [...m.openings, { type: 'window', at: [1, 1], width: 2 }] })).toMatch(/not on a wall/);
    expect(errs({ ...m, openings: [...m.openings, { type: 'window', at: [0.5, -6], width: 2 }] })).toMatch(/overlaps/);
    expect(errs({ ...m, openings: [...m.openings, { type: 'window', at: [5.5, -6], width: 2 }] })).toMatch(/corner/);
    expect(errs({ ...m, openings: [...m.openings, { type: 'door', at: [6, 0], width: 3 }] })).toMatch(/outside wall/);
  });

  it('needs every room to be reachable through a door', () => {
    const m: MapData = blankMap();
    m.rooms.push({ id: 'B', name: 'Annex', rect: [6, -4, 14, 4], theme: 'warehouse' });
    expect(errs(m)).toMatch(/cannot be reached/);
    m.openings.push({ type: 'door', at: [6, 0], width: 2 });
    expect(checkMap(m).errors).toEqual([]);
    m.openings.push({ type: 'window', at: [6, 2.8], width: 1.4 });
    expect(errs(m)).toMatch(/between two rooms/);
  });

  it('checks wall-mounted things face a room', () => {
    const m = blankMap();
    expect(checkMap({ ...m, objects: [...m.objects, { kind: 'wallbuy', weapon: 'smg', at: [-6, 2], facing: 'E' }] }).errors).toEqual([]);
    expect(errs({ ...m, objects: [...m.objects, { kind: 'wallbuy', weapon: 'smg', at: [-6, 2], facing: 'W' }] })).toMatch(/face into a room/);
    expect(errs({ ...m, objects: [...m.objects, { kind: 'wallbuy', weapon: 'smg', at: [0, -6], facing: 'S' }] })).toMatch(/in front of a window/);
  });
});

describe('floors and stairs', () => {
  const errs = (m: unknown) => checkMap(m).errors.join(' | ');
  /** The blank map with a room over it upstairs and stairs climbing east to it. */
  const twoFloors = (): MapData => {
    const m = blankMap();
    m.rooms.push({ id: 'B', name: 'Loft', rect: [-6, -6, 6, 6], theme: 'office', floor: 1 });
    m.objects.push({ kind: 'stairs', at: [0, -3], facing: 'E' });
    return m;
  };

  it('reads version 1 maps as ground-floor maps', () => {
    const out = checkMap({ ...blankMap(), version: 1 }).map!;
    expect(out.version).toBe(2);
    expect(out.rooms.every(r => r.floor === undefined)).toBe(true);
  });

  it('accepts a room upstairs reached by stairs, over a room downstairs', () => {
    const m = twoFloors();
    expect(checkMap(m).errors).toEqual([]);
    const { pieces } = computeWalls(m);
    expect(pieces.filter(p => p.floor === 1)).toHaveLength(4);
    expect([...reachableRooms(m, pieces)].sort()).toEqual(['A', 'B']);
    // things upstairs keep their floor
    m.objects.push({ kind: 'perk', perk: 'quick', at: [-4, 4], floor: 1 });
    expect(checkMap(m).map!.objects.at(-1)).toMatchObject({ kind: 'perk', floor: 1 });
  });

  it('needs stairs to reach a room upstairs, and a room above the stairs', () => {
    const m = twoFloors();
    expect(errs({ ...m, objects: m.objects.filter(o => o.kind !== 'stairs') })).toMatch(/Loft" cannot be reached: .* or stairs/);
    expect(errs({ ...m, rooms: m.rooms.filter(r => r.id !== 'B') })).toMatch(/must climb into a room on the 1st floor/);
    const half = twoFloors(); half.rooms[1].rect = [-6, -6, 1, 6];
    expect(errs(half)).toMatch(/must climb into a room/);
    expect(errs({ ...m, objects: m.objects.map(o => o.kind === 'stairs' ? { ...o, floor: 2 } : o) })).toMatch(/past the top floor|stand inside a room/);
  });

  it('keeps windows, spawns and start rooms on the ground floor', () => {
    const m = twoFloors();
    expect(errs({ ...m, openings: [...m.openings, { type: 'window', at: [6, 0], width: 2, floor: 1 }] })).toMatch(/windows go on the ground floor/);
    expect(errs({ ...m, objects: [...m.objects, { kind: 'spawn', at: [0, 3], floor: 1 }] })).toMatch(/spawns go on the ground floor/);
    expect(errs({ ...m, rooms: m.rooms.map(r => r.id === 'B' ? { ...r, start: true } : r) })).toMatch(/upstairs: start rooms/);
  });

  it('keeps machines out of the stairwell', () => {
    const m = twoFloors();
    expect(errs({ ...m, objects: [...m.objects, { kind: 'perk', perk: 'quick', at: [0, -3], floor: 1 }] })).toMatch(/in a stairwell/);
  });

  it('rejects floors that do not exist', () => {
    expect(errs({ ...blankMap(), rooms: blankMap().rooms.map(r => ({ ...r, floor: 5 })) })).toMatch(/floor/);
  });

  it('opens upstairs floors with voids over a room below', () => {
    const m = twoFloors();
    m.rooms[1].voids = [{ rect: [-6, 0, 6, 6] }];
    expect(checkMap(m).errors).toEqual([]);
    const bad = (rect: [number, number, number, number], tweak?: (x: MapData) => void) => {
      const n = twoFloors(); n.rooms[1].voids = [{ rect }]; tweak?.(n); return errs(n);
    };
    expect(bad([-6, 0, 7, 6])).toMatch(/goes past the room/);
    expect(bad([-1, -4, 1, -2])).toMatch(/runs into stairs/);
    expect(bad([0, 0, 0.5, 6])).toMatch(/too small/);
    expect(bad([-6, 0, 6, 6], n => n.objects.push({ kind: 'perk', perk: 'quick', at: [0, 3], floor: 1 }))).toMatch(/stands over a void/);
    expect(bad([-6, 0, 6, 6], n => { n.rooms[0].rect = [-6, -6, 6, 4]; n.objects = n.objects.filter(o => o.kind !== 'box'); n.objects.push({ kind: 'box', at: [-3, 3.25], facing: 'N' }); }))
      .toMatch(/must be over a room/);
    const ground = blankMap(); ground.rooms[0].voids = [{ rect: [-2, -2, 2, 2] }];
    expect(errs(ground)).toMatch(/on the ground floor/);
  });
});
