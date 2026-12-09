// Touch play (phones, tablets): whether the on-screen controls are used, and their settings, kept in this browser.

export interface TouchSettings {
  /** On-screen controls instead of mouse and keyboard. */
  enabled: boolean;
  /** Fire on its own while the crosshair is on a zombie. */
  autoFire: boolean;
  /** Look speed of a finger swipe (multiplies the mouse sensitivity). */
  look: number;
  /** Names under the buttons: shown for the first games (`auto`), always, or never. */
  labels: 'auto' | 'on' | 'off';
  /** Touch games played, for `labels: 'auto'`. */
  games: number;
  /** Opacity of the buttons, 0.3-1. */
  opacity: number;
  /** Size of the buttons, 0.8-1.25. */
  size: number;
}

const KEY = 'kinoxd.touch';
/** `labels: 'auto'` shows the names during this many games. */
export const LABEL_GAMES = 3;

/** A phone or tablet: a coarse pointer and no mouse to hover with. */
export const isTouchDevice = () =>
  typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && navigator.maxTouchPoints > 0;

const num = (v: unknown, min: number, max: number, def: number) => typeof v === 'number' && v >= min && v <= max ? v : def;

export function loadTouchSettings(): TouchSettings {
  const def: TouchSettings = { enabled: isTouchDevice(), autoFire: true, look: 1, labels: 'auto', games: 0, opacity: 0.85, size: 1 };
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<TouchSettings>;
    return {
      enabled: typeof v.enabled === 'boolean' ? v.enabled : def.enabled,
      autoFire: typeof v.autoFire === 'boolean' ? v.autoFire : def.autoFire,
      look: num(v.look, 0.2, 3, def.look),
      labels: v.labels === 'on' || v.labels === 'off' ? v.labels : 'auto',
      games: num(v.games, 0, 1e6, 0),
      opacity: num(v.opacity, 0.3, 1, def.opacity),
      size: num(v.size, 0.8, 1.25, def.size),
    };
  } catch { return def; }
}

export const saveTouchSettings = (s: TouchSettings) => localStorage.setItem(KEY, JSON.stringify(s));

/** Whether the button names show. */
export const showLabels = (s: TouchSettings) => s.labels === 'on' || (s.labels === 'auto' && s.games < LABEL_GAMES);

/** Screen pixels of swipe → mouse pixels of movement: a phone screen is small, so a swipe turns more. */
export const TOUCH_LOOK = 1.7;
