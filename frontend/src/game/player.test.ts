import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Player } from './player';

const run = (setup: (p: Player) => void, secs = 1) => {
  const p = new Player(new THREE.PerspectiveCamera());
  p.pos.set(0, 0, 0); setup(p);
  for (let i = 0; i < secs * 60; i++) p.update(1 / 60, [], []);
  return p;
};

describe('touch joystick', () => {
  it('moves forward like W when pushed all the way', () => {
    const key = run(p => { p.keys.KeyW = true; }), stick = run(p => { p.stick.y = 1; });
    expect(stick.pos.z).toBeCloseTo(key.pos.z, 5);
    expect(stick.pos.z).toBeLessThan(-4);
  });

  it('walks slower when pushed halfway, in the pushed direction', () => {
    const half = run(p => { p.stick.x = 0.5; });
    expect(half.pos.x).toBeGreaterThan(1);
    expect(half.pos.x).toBeLessThan(4.6 * 0.7);
    expect(Math.abs(half.pos.z)).toBeLessThan(1e-6);
  });

  it('leaves the keys in charge when untouched', () => {
    expect(run(p => { p.keys.KeyD = true; }).pos.x).toBeCloseTo(4.6, 1);
  });
});
