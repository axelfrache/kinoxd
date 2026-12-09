// Touch play (phones, tablets): whether the on-screen controls are used, and their settings, kept in this browser.

export interface TouchSettings {
  /** On-screen controls instead of mouse and keyboard. */
  enabled: boolean;
  /** Fire on its own while the crosshair is on a zombie. */
  autoFire: boolean;
  /** Look speed of a finger swipe (multiplies the mouse sensitivity). */
  look: number;
}

const KEY = 'kinoxd.touch';

/** A phone or tablet: a coarse pointer and no mouse to hover with. */
export const isTouchDevice = () =>
  typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && navigator.maxTouchPoints > 0;

export function loadTouchSettings(): TouchSettings {
  const def: TouchSettings = { enabled: isTouchDevice(), autoFire: true, look: 1 };
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<TouchSettings>;
    return {
      enabled: typeof v.enabled === 'boolean' ? v.enabled : def.enabled,
      autoFire: typeof v.autoFire === 'boolean' ? v.autoFire : def.autoFire,
      look: typeof v.look === 'number' && v.look >= 0.2 && v.look <= 3 ? v.look : def.look,
    };
  } catch { return def; }
}

export const saveTouchSettings = (s: TouchSettings) => localStorage.setItem(KEY, JSON.stringify(s));

/** Screen pixels of swipe → mouse pixels of movement: a phone screen is small, so a swipe turns more. */
export const TOUCH_LOOK = 1.7;
