// Fullscreen across browsers. Browsers only grant it inside a tap or click handler (not after a network reply or a
// promise), so call `enterFullscreen` synchronously from the handler. iPhone Safari has no fullscreen for pages at all:
// there the game goes full screen when it is opened from the home screen.

type FsElement = HTMLElement & { webkitRequestFullscreen?(): Promise<void> | void };
type FsDocument = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?(): Promise<void> | void };

const root = () => document.documentElement as FsElement;
const doc = () => document as FsDocument;

export const canFullscreen = () => typeof document !== 'undefined' && !!(root().requestFullscreen || root().webkitRequestFullscreen);
export const isFullscreen = () => !!(doc().fullscreenElement || doc().webkitFullscreenElement);

/** Opened from the home screen (no browser bars). */
export const isStandalone = () =>
  typeof matchMedia === 'function' && (matchMedia('(display-mode: fullscreen)').matches || matchMedia('(display-mode: standalone)').matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true);

/** iPhone / iPod (iPads report themselves as Macs with a touch screen, and do have fullscreen). */
export const isIPhone = () => /iPhone|iPod/.test(navigator.userAgent);

/** Fullscreen, then landscape where the browser allows locking it (Android). Resolves to whether fullscreen is on. */
let pending: Promise<boolean> | null = null;
export function enterFullscreen(): Promise<boolean> {
  if (isFullscreen()) return Promise.resolve(true);
  // a second request while the first is on its way makes browsers turn both down
  if (pending) return pending;
  pending = request().finally(() => { pending = null; });
  return pending;
}

function request(): Promise<boolean> {
  const el = root();
  let req: Promise<void> | void | undefined;
  try {
    req = el.requestFullscreen ? el.requestFullscreen({ navigationUI: 'hide' }) : el.webkitRequestFullscreen?.();
  } catch { return Promise.resolve(false); }
  const landscape = () => {
    const o = screen.orientation as ScreenOrientation & { lock?(o: string): Promise<void> };
    o?.lock?.('landscape').catch(() => {});
  };
  return Promise.resolve(req).then(() => { landscape(); return isFullscreen(); }, () => false);
}

export function exitFullscreen() {
  if (!isFullscreen()) return;
  const d = doc();
  if (d.exitFullscreen) d.exitFullscreen().catch(() => {}); else d.webkitExitFullscreen?.();
}

/** Calls `f` when fullscreen turns on or off (prefixed event included). Returns the unsubscribe. */
export function onFullscreenChange(f: () => void) {
  document.addEventListener('fullscreenchange', f);
  document.addEventListener('webkitfullscreenchange', f);
  return () => { document.removeEventListener('fullscreenchange', f); document.removeEventListener('webkitfullscreenchange', f); };
}
