import { useSyncExternalStore } from 'react';
import type { GameMode } from './modes';
import { loadTouchSettings, type TouchSettings } from './touch';

export interface Pop { id: number; n: number; dx: number }
export interface Stats { rounds: number; kills: number; heads: number; points: number }

export interface HudState {
  // overlays
  phase: 'menu' | 'play' | 'over';
  mode: GameMode;
  ready: boolean;
  cta: string;
  startHidden: boolean;
  paused: boolean;
  pauseStats: string;
  overVisible: boolean;
  stats: Stats | null;
  fsLabel: string;
  sens: number;
  // HUD
  points: number;
  pops: Pop[];
  round: string;
  roundFlash: boolean;
  perks: { letter: string; color: string }[];
  nades: number;
  wname: string;
  wcolor: string;
  mag: string;
  res: string;
  magLow: boolean;
  reloadHint: string;
  vignette: number;
  crossOpacity: number;
  crossGap: number;
  prompt: string;
  bossPct: number | null;
  powers: { color: string; t: number }[];
  edgeL: boolean;
  edgeR: boolean;
  banner: { html: string; on: boolean };
  hit: { id: number; kill: boolean };
  nukeId: number;
  // co-op
  overTitle: string;
  team: { name: string; pts: number; st: number }[];
  life: string;
  // touch controls
  touch: boolean;
  touchCfg: TouchSettings;
  /** The browser can go fullscreen (not iPhone Safari), and whether it is. */
  canFs: boolean;
  fullscreen: boolean;
  /** State the touch buttons show. */
  pad: { ads: boolean; crouch: boolean; sprint: boolean; swap: boolean; nade: boolean };
}

const initial: HudState = {
  phase: 'menu', mode: 'classic', ready: false, cta: 'LOADING…', startHidden: false, paused: false, pauseStats: '',
  overVisible: false, stats: null, fsLabel: 'FULLSCREEN', sens: 1,
  points: 500, pops: [], round: '', roundFlash: false, perks: [], nades: 0,
  wname: '', wcolor: '', mag: '', res: '', magLow: false, reloadHint: '',
  vignette: 0, crossOpacity: 1, crossGap: 8, prompt: '', bossPct: null, powers: [],
  edgeL: false, edgeR: false, banner: { html: '', on: false }, hit: { id: 0, kill: false }, nukeId: 0,
  overTitle: 'YOU DIED', team: [], life: '',
  touch: false, touchCfg: loadTouchSettings(), canFs: false, fullscreen: false, pad: { ads: false, crouch: false, sprint: false, swap: false, nade: false },
};

const same = (a: unknown, b: unknown) =>
  a === b || (typeof a === 'object' && typeof b === 'object' && a !== null && b !== null && JSON.stringify(a) === JSON.stringify(b));

export function createHudStore() {
  let state = initial;
  const subs = new Set<() => void>();
  return {
    get: () => state,
    /** Shallow merge; only notifies React when a value actually changed. */
    set(patch: Partial<HudState>) {
      let changed = false;
      for (const k in patch) {
        const key = k as keyof HudState;
        if (!same(state[key], patch[key])) { changed = true; break; }
      }
      if (!changed) return;
      state = { ...state, ...patch };
      subs.forEach(f => f());
    },
    subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f); }; },
  };
}
export type HudStore = ReturnType<typeof createHudStore>;

export function useHud<T>(store: HudStore, sel: (s: HudState) => T): T {
  return useSyncExternalStore(store.subscribe, () => sel(store.get()));
}
