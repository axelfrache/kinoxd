export type GameMode = 'classic' | 'hell';

export interface ModeRules {
  label: string;
  /** Banner subtitle on the first round. */
  intro: string;
  /** Round the game opens on. */
  startRound: number;
  /** Most zombies alive at once during a normal round. */
  maxAlive: number;
  /** Whether perk machines are in the map. */
  perks: boolean;
  /** Ceiling on a zombie's base health. */
  hpCap: number;
  /** Past this distance zombies drop their outline (performance LOD). */
  outlineDist: number;
  /** Past this distance zombie animations run at a reduced rate (performance LOD). */
  animDist: number;
}

/**
 * Hell mode health ceiling: what a round-15 zombie has in classic mode.
 * Uncapped, round 100 would give 950 × 1.1^91 ≈ 5.4M HP.
 */
export const HELL_HP_CAP = 1700;

export const MODES: Record<GameMode, ModeRules> = {
  classic: { label: 'CLASSIC', intro: 'They are coming', startRound: 1, maxAlive: 24, perks: true, hpCap: Infinity, outlineDist: Infinity, animDist: Infinity },
  hell: { label: 'HELL MODE', intro: 'Welcome to hell', startRound: 100, maxAlive: 300, perks: false, hpCap: HELL_HP_CAP, outlineDist: 16, animDist: 14 },
};

export const zCount = (r: number) => r <= 4 ? [6, 8, 13, 18][r - 1] : Math.round(24 + (r - 5) * 3);
export const zHp = (r: number, cap = Infinity) =>
  Math.min(cap, r < 10 ? 150 + 100 * (r - 1) : Math.round(950 * Math.pow(1.1, r - 9)));
/** Every 5th round is a dog round, except the round a game opens on. */
export const isDogRound = (r: number, startRound: number) => r % 5 === 0 && r > startRound;
export const dogHp = (r: number, cap = Infinity) => Math.min(cap, 100 + r * 25);
