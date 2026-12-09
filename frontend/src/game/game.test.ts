import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { collideCircle, type Collider } from './world';
import { WEAPONS, papDef, PAP_COST, BOX_POOL, adsOffset, ADS_CLEARANCE } from './weapons';
import { createHudStore } from './hudStore';

const wall = (minX: number, minZ: number, maxX: number, maxZ: number, active = true, type = 'wall'): Collider =>
  ({ minX, minZ, maxX, maxZ, active, type });

describe('collideCircle', () => {
  it('only counts walls on the same floor', () => {
    const upstairs: Collider = { ...wall(0.4, -1, 1, 1), y0: 3.2, y1: 6.4 };
    const below = { x: 0.2, z: 0, y: 0 };
    collideCircle(below, 0.35, [upstairs], false);
    expect(below.x).toBe(0.2);
    const above = { x: 0.2, z: 0, y: 3.2 };
    collideCircle(above, 0.35, [upstairs], false);
    expect(above.x).toBeCloseTo(0.05);
  });

  it('pushes a circle out of a wall', () => {
    const p = { x: 0.2, z: 0 };
    collideCircle(p, 0.35, [wall(0.4, -1, 1, 1)], false);
    expect(p.x).toBeCloseTo(0.05);
    expect(p.z).toBe(0);
  });

  it('ignores inactive colliders, and windows when asked', () => {
    const p = { x: 0.2, z: 0 };
    collideCircle(p, 0.35, [wall(0.4, -1, 1, 1, false), wall(0.4, -1, 1, 1, true, 'window')], true);
    expect(p).toEqual({ x: 0.2, z: 0 });
  });

  it('ejects a centre that is inside the box through the nearest face', () => {
    const p = { x: 0.9, z: 0 };
    collideCircle(p, 0.35, [wall(0, -1, 1, 1)], false);
    expect(p.x).toBeCloseTo(1.35);
  });
});

describe('Overclock', () => {
  it('scales damage, magazine and reserve per level', () => {
    const base = WEAPONS.smg;
    const l1 = papDef(base, 1), l3 = papDef(base, 3);
    expect(l1.name).toBe('HORNET I');
    expect(l1.dmg).toBe(base.dmg * 2);
    expect(l1.mag).toBe(Math.round(base.mag * 1.5));
    expect(l1.reserve).toBe(base.reserve * 2);
    expect(l1.aat).toBe(false);
    expect(l3.dmg).toBe(base.dmg * 4.5);
    expect(l3.rpm).toBeCloseTo(base.rpm * 1.15);
    expect(l3.aat).toBe(true);
  });

  it('upgrades wonder weapons with their own rules', () => {
    expect(papDef(WEAPONS.wunder, 2).chain).toBe(22);
    expect(papDef(WEAPONS.thunder, 3).mag).toBe(5);
    expect(papDef(WEAPONS.raygun, 1).splashDmg).toBe(1000);
  });

  it('has a cost for each of the three levels and a valid box pool', () => {
    expect(PAP_COST).toEqual([5000, 7500, 10000]);
    for (const id of BOX_POOL) expect(WEAPONS[id]).toBeDefined();
  });
});

describe('hud store', () => {
  it('notifies only when a value actually changes', () => {
    const hud = createHudStore(), f = vi.fn();
    hud.subscribe(f);
    hud.set({ points: 500 });
    expect(f).not.toHaveBeenCalled();
    hud.set({ points: 510 });
    hud.set({ perks: [{ letter: 'C', color: '#ff7a5a' }] });
    hud.set({ perks: [{ letter: 'C', color: '#ff7a5a' }] });
    expect(f).toHaveBeenCalledTimes(2);
    expect(hud.get().points).toBe(510);
  });
});

describe('adsOffset', () => {
  // vertical angle of a point seen from the eye (camera looks toward -Z); negative = below the crosshair
  const angle = (p: THREE.Vector3) => Math.atan2(p.y, -p.z);
  const corners = (b: THREE.Box3) => [0, 1, 2, 3, 4, 5, 6, 7].map(i => new THREE.Vector3(
    i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z));

  const models = {
    pistol: new THREE.Box3(new THREE.Vector3(-0.02, -0.07, -0.3), new THREE.Vector3(0.02, 0.07, 0)),
    lmg: new THREE.Box3(new THREE.Vector3(-0.05, -0.12, -0.85), new THREE.Vector3(0.05, 0.12, 0)),
    bulkyWonder: new THREE.Box3(new THREE.Vector3(-0.13, -0.17, -0.54), new THREE.Vector3(0.13, 0.17, 0)),
  };

  for (const [name, box] of Object.entries(models)) {
    for (const scale of [1, 0.62]) {
      it(`keeps the ${name} model below the crosshair (scale ${scale})`, () => {
        const pos = adsOffset(box, scale);
        const world = (c: THREE.Vector3) => c.clone().multiplyScalar(scale).add(pos);
        const muzzleTop = world(new THREE.Vector3(0, box.max.y, box.min.z));
        expect(angle(muzzleTop)).toBeCloseTo(-ADS_CLEARANCE, 6);
        for (const c of corners(box)) expect(angle(world(c))).toBeLessThanOrEqual(-ADS_CLEARANCE + 1e-9);
      });
    }
  }

  it('centres the weapon horizontally', () => {
    expect(adsOffset(models.pistol, 1).x).toBe(0);
  });
});
