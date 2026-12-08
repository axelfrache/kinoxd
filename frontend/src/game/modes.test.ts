import { describe, expect, it } from 'vitest';
import { MODES, HELL_HP_CAP, zHp, zCount, dogHp, isDogRound } from './modes';

describe('game modes', () => {
  it('leaves classic mode as it was', () => {
    expect(MODES.classic).toMatchObject({ startRound: 1, maxAlive: 24, perks: true, hpCap: Infinity });
    expect(zHp(1, MODES.classic.hpCap)).toBe(150);
    expect(zHp(30, MODES.classic.hpCap)).toBe(Math.round(950 * Math.pow(1.1, 21)));
  });

  it('starts hell mode at round 100 with 300 zombies and no perks', () => {
    expect(MODES.hell).toMatchObject({ startRound: 100, maxAlive: 300, perks: false });
  });

  it('never opens a game on a dog round', () => {
    expect(isDogRound(MODES.hell.startRound, MODES.hell.startRound)).toBe(false);
    expect(isDogRound(105, MODES.hell.startRound)).toBe(true);
    for (const r of [5, 10, 15]) expect(isDogRound(r, MODES.classic.startRound)).toBe(true);
    expect(isDogRound(4, MODES.classic.startRound)).toBe(false);
  });

  it('can fill the 300-zombie cap at round 100', () => {
    expect(zCount(MODES.hell.startRound)).toBeGreaterThanOrEqual(MODES.hell.maxAlive);
  });

  it('caps zombie and dog health in hell mode', () => {
    expect(zHp(100)).toBeGreaterThan(5e6);
    expect(zHp(100, MODES.hell.hpCap)).toBe(HELL_HP_CAP);
    expect(dogHp(100, MODES.hell.hpCap)).toBeLessThanOrEqual(HELL_HP_CAP);
    expect(zHp(3, HELL_HP_CAP)).toBe(350);
  });
});
