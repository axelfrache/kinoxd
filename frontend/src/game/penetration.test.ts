import { describe, expect, it } from 'vitest';
import { pierce, PEN_FALLOFF, type RayHit } from './penetration';
import { WEAPONS, papDef } from './weapons';

// Hits along a ray, nearest first. `point` is the distance, to keep assertions readable.
const body = (zombie: string, point: number): RayHit<number> => ({ object: { userData: { zombie, part: 'body' } }, point });
const head = (zombie: string, point: number): RayHit<number> => ({ object: { userData: { zombie, part: 'head' } }, point });
const wall = (point: number): RayHit<number> => ({ object: { userData: {} }, point });

describe('pierce', () => {
  it('hits only the first zombie without penetration', () => {
    const r = pierce<string, number>([body('a', 1), body('b', 2), wall(5)], 0);
    expect(r.targets.map(t => t.zombie)).toEqual(['a']);
    expect(r.targets[0].mult).toBe(1);
    expect(r.wall).toBeNull();
  });

  it('goes through as many extra zombies as the penetration value, with damage falloff', () => {
    const r = pierce<string, number>([body('a', 1), body('b', 2), body('c', 3), body('d', 4)], 2);
    expect(r.targets.map(t => [t.zombie, t.mult])).toEqual([['a', 1], ['b', PEN_FALLOFF], ['c', PEN_FALLOFF ** 2]]);
  });

  it('stops at the first wall and reports where it hit', () => {
    const r = pierce<string, number>([body('a', 1), wall(2), body('b', 3)], 3);
    expect(r.targets.map(t => t.zombie)).toEqual(['a']);
    expect(r.wall).toBe(2);
  });

  it('does not report a wall when the bullet stopped inside a zombie', () => {
    expect(pierce<string, number>([body('a', 1), wall(2)], 0).wall).toBeNull();
    expect(pierce<string, number>([wall(2)], 0).wall).toBe(2);
  });

  it('hits each zombie once and counts a headshot when the head box is on the ray', () => {
    const r = pierce<string, number>([body('a', 1), head('a', 1.1), body('b', 2), head('b', 2.2)], 1);
    expect(r.targets).toEqual([
      { zombie: 'a', head: true, point: 1, mult: 1 },
      { zombie: 'b', head: true, point: 2, mult: PEN_FALLOFF },
    ]);
  });

  it('still counts the head of the last zombie once penetration is spent', () => {
    const r = pierce<string, number>([body('a', 1), head('a', 1.1), body('b', 2)], 0);
    expect(r.targets).toEqual([{ zombie: 'a', head: true, point: 1, mult: 1 }]);
  });

  it('returns nothing when the ray hits nothing', () => {
    expect(pierce<string, number>([], 3)).toEqual({ targets: [], wall: null });
  });
});

describe('weapon penetration values', () => {
  it('matches the tuning from the issue and survives Pack-a-Punch', () => {
    const pen = (id: string) => WEAPONS[id].penetration;
    expect([pen('pistol'), pen('smg'), pen('ar'), pen('lmg'), pen('magnum'), pen('shotgun'), pen('breacher')]).toEqual([1, 1, 2, 3, 3, 0, 1]);
    expect(papDef(WEAPONS.ar, 3).penetration).toBe(2);
  });
});
