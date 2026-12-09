import * as THREE from 'three';

/**
 * Pixel-art textures drawn at load time for the themes the Kenney pack has nothing for (a manor, cut stone).
 * Same scale as the pack: 64 px per 1.6 m tile, walls 64 × 128 px for a whole 3.2 m wall.
 */
export const PROC_TEXTURES = {
  wallManor, floorManor, ceilManor, wallStone, floorStone, doorWood,
} as const;
export type ProcTexKey = keyof typeof PROC_TEXTURES;

export function makeProcTextures() {
  const out = {} as Record<ProcTexKey, THREE.Texture>;
  for (const k of Object.keys(PROC_TEXTURES) as ProcTexKey[]) {
    const c = document.createElement('canvas');
    PROC_TEXTURES[k](c);
    const t = new THREE.CanvasTexture(c);
    t.magFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
    out[k] = t;
  }
  return out;
}

type RGB = [number, number, number];
interface Px { g: CanvasRenderingContext2D; w: number; h: number; rand: () => number }

function canvas(c: HTMLCanvasElement, w: number, h: number, seed: number): Px {
  c.width = w; c.height = h;
  return { g: c.getContext('2d')!, w, h, rand: seeded(seed) };
}
const css = ([r, g, b]: RGB) => `rgb(${r | 0},${g | 0},${b | 0})`;
const shade = ([r, g, b]: RGB, k: number): RGB => [r * k, g * k, b * k];
function rect(p: Px, x: number, y: number, w: number, h: number, c: RGB) { p.g.fillStyle = css(c); p.g.fillRect(x, y, w, h); }
/** Per-pixel brightness jitter over a rectangle, for grain. */
function grain(p: Px, x: number, y: number, w: number, h: number, c: RGB, amt: number) {
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) rect(p, i, j, 1, 1, shade(c, 1 + (p.rand() - 0.5) * amt));
}
/** Wood: horizontal or vertical streaks along the grain. */
function wood(p: Px, x: number, y: number, w: number, h: number, c: RGB, vertical = false) {
  const n = vertical ? w : h, len = vertical ? h : w;
  for (let a = 0; a < n; a++) {
    const row = shade(c, 0.9 + p.rand() * 0.2);
    for (let b = 0; b < len; b++) {
      const k = p.rand() < 0.08 ? 0.82 : 1 + (p.rand() - 0.5) * 0.06;
      if (vertical) rect(p, x + a, y + b, 1, 1, shade(row, k)); else rect(p, x + b, y + a, 1, 1, shade(row, k));
    }
  }
}
/** A raised edge: light on the top and left, dark on the bottom and right. */
function bevel(p: Px, x: number, y: number, w: number, h: number, c: RGB, k = 0.3) {
  rect(p, x, y, w, 1, shade(c, 1 + k)); rect(p, x, y, 1, h, shade(c, 1 + k * 0.7));
  rect(p, x, y + h - 1, w, 1, shade(c, 1 - k)); rect(p, x + w - 1, y, 1, h, shade(c, 1 - k * 0.8));
}
/** A few dark blotches (water stains, grime), kept inside the tile so it repeats. */
function stains(p: Px, n: number, y0: number, y1: number, alpha = 0.18) {
  for (let i = 0; i < n; i++) {
    const x = p.rand() * p.w, y = y0 + p.rand() * (y1 - y0), r = 3 + p.rand() * 8;
    for (const dx of [-p.w, 0, p.w]) {
      const gr = p.g.createRadialGradient(x + dx, y, 0, x + dx, y, r);
      gr.addColorStop(0, `rgba(20,12,8,${alpha})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
      p.g.fillStyle = gr; p.g.fillRect(x + dx - r, y0, r * 2, y1 - y0);
    }
  }
}

/** Dark wood wainscot to 1 m, a chair rail, faded damask wallpaper, a crown moulding. */
function wallManor(c: HTMLCanvasElement) {
  const p = canvas(c, 64, 128, 11);
  const paper: RGB = [92, 34, 38], motif: RGB = [118, 52, 50], gold: RGB = [150, 112, 60], oak: RGB = [74, 46, 28];
  grain(p, 0, 0, 64, 128, paper, 0.08);
  // damask: a diamond with a dot, two per tile width, staggered
  for (let row = 0; row < 7; row++) for (let col = 0; col < 2; col++) {
    const cx = col * 32 + (row % 2 ? 16 : 0) + 0.5, cy = 10 + row * 12;
    if (cy > 82) continue;
    for (let d = 0; d < 5; d++) for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const x = Math.floor(cx + sx * d) & 63, y = Math.floor(cy + sy * (4 - d));
      rect(p, x, y, 1, 1, motif);
    }
    rect(p, Math.floor(cx) & 63, Math.floor(cy), 1, 1, gold);
  }
  // crown moulding
  wood(p, 0, 0, 64, 5, shade(oak, 0.9)); rect(p, 0, 5, 64, 1, shade(oak, 0.5));
  // wainscot: two raised panels per tile under a rail
  const top = 86;
  wood(p, 0, top, 64, 128 - top, oak);
  for (const x of [3, 35]) { wood(p, x, top + 9, 26, 128 - top - 16, shade(oak, 1.12), true); bevel(p, x, top + 9, 26, 128 - top - 16, shade(oak, 1.12)); }
  wood(p, 0, top, 64, 5, shade(oak, 1.2)); rect(p, 0, top, 64, 1, shade(oak, 1.6)); rect(p, 0, top + 5, 64, 1, shade(oak, 0.45));
  rect(p, 0, 124, 64, 4, shade(oak, 0.6)); // skirting
  stains(p, 5, 6, 84);
}

/** Oak floorboards, 0.2 m wide, staggered end joints. */
function floorManor(c: HTMLCanvasElement) {
  const p = canvas(c, 64, 64, 12);
  const oak: RGB = [104, 70, 42];
  for (let r = 0; r < 8; r++) {
    const y = r * 8, tone = shade(oak, 0.85 + p.rand() * 0.3);
    wood(p, 0, y, 64, 8, tone);
    rect(p, 0, y, 64, 1, shade(tone, 0.55));
    const j = (r * 23 + 9) % 64; rect(p, j, y, 1, 8, shade(tone, 0.5));
    if (r % 2) { const k = (j + 32) % 64; rect(p, k, y, 1, 8, shade(tone, 0.5)); }
  }
  stains(p, 3, 0, 64, 0.12);
}

/** Dark wood planks crossed by a beam at each tile edge. */
function ceilManor(c: HTMLCanvasElement) {
  const p = canvas(c, 64, 64, 13);
  const wd: RGB = [70, 48, 32];
  for (let i = 0; i < 8; i++) { const tone = shade(wd, 0.85 + p.rand() * 0.25); wood(p, i * 8, 0, 8, 64, tone, true); rect(p, i * 8, 0, 1, 64, shade(tone, 0.55)); }
  wood(p, 0, 0, 64, 7, shade(wd, 0.7)); rect(p, 0, 7, 64, 1, shade(wd, 0.3)); rect(p, 0, 0, 64, 1, shade(wd, 1.1));
}

/** Coursed ashlar: 0.4 m courses, blocks half a tile long, joints staggered. */
function wallStone(c: HTMLCanvasElement) {
  const p = canvas(c, 64, 128, 14);
  const stone: RGB = [128, 122, 110], mortar: RGB = [58, 54, 48];
  rect(p, 0, 0, 64, 128, mortar);
  for (let r = 0; r < 8; r++) {
    const y = r * 16, off = r % 2 ? 16 : 0;
    for (let b = -1; b < 2; b++) {
      const x = b * 32 + off, tone = shade(stone, 0.8 + p.rand() * 0.3);
      for (const dx of [0, 64]) {
        const x0 = x + dx, xa = Math.max(0, x0 + 1), xb = Math.min(64, x0 + 31);
        if (xb <= xa) continue;
        grain(p, xa, y + 1, xb - xa, 14, tone, 0.14);
        if (x0 + 1 >= 0) rect(p, xa, y + 1, xb - xa, 1, shade(tone, 1.18));
        rect(p, xa, y + 14, xb - xa, 1, shade(tone, 0.72));
      }
    }
  }
  // chips and cracks
  for (let i = 0; i < 26; i++) rect(p, Math.floor(p.rand() * 64), Math.floor(p.rand() * 128), 1 + Math.floor(p.rand() * 2), 1, shade(mortar, 1.1));
  stains(p, 6, 0, 128, 0.14);
}

/** Large worn flagstones in staggered rows. */
function floorStone(c: HTMLCanvasElement) {
  const p = canvas(c, 64, 64, 15);
  const stone: RGB = [112, 106, 96], joint: RGB = [46, 43, 38];
  rect(p, 0, 0, 64, 64, joint);
  for (let r = 0; r < 2; r++) {
    const y = r * 32, off = r ? 16 : 0;
    for (let b = -1; b < 2; b++) {
      const x0 = b * 32 + off, tone = shade(stone, 0.82 + p.rand() * 0.28);
      const xa = Math.max(0, x0 + 1), xb = Math.min(64, x0 + 31);
      if (xb <= xa) continue;
      grain(p, xa, y + 1, xb - xa, 30, tone, 0.12);
      rect(p, xa, y + 30, xb - xa, 1, shade(tone, 0.75));
      if (x0 + 1 >= 0) rect(p, xa, y + 1, 1, 30, shade(tone, 1.1));
    }
  }
  stains(p, 4, 0, 64, 0.15);
}

/** One heavy plank door leaf with iron straps, boarded up across. */
function doorWood(c: HTMLCanvasElement) {
  const p = canvas(c, 64, 128, 16);
  const oak: RGB = [88, 58, 34], iron: RGB = [42, 42, 44];
  for (let i = 0; i < 8; i++) { const tone = shade(oak, 0.85 + p.rand() * 0.25); wood(p, i * 8, 0, 8, 128, tone, true); rect(p, i * 8, 0, 1, 128, shade(tone, 0.5)); }
  bevel(p, 0, 0, 64, 128, oak, 0.35);
  for (const y of [18, 104]) {
    rect(p, 2, y, 52, 5, iron); rect(p, 2, y, 52, 1, shade(iron, 1.6));
    for (let x = 6; x < 54; x += 10) rect(p, x, y + 2, 1, 1, shade(iron, 2.2));
  }
  rect(p, 54, 60, 4, 8, iron); rect(p, 55, 61, 2, 2, shade(iron, 2)); // latch
  // boards nailed across
  const board = (y: number, tilt: number) => {
    for (let x = 0; x < 64; x++) {
      const yy = Math.round(y + (x - 32) * tilt);
      rect(p, x, yy, 1, 7, shade([132, 100, 64], 0.9 + p.rand() * 0.15));
      rect(p, x, yy + 7, 1, 1, [40, 26, 16]);
    }
    rect(p, 4, Math.round(y - 28 * tilt) + 3, 1, 1, [200, 200, 200]); rect(p, 59, Math.round(y + 27 * tilt) + 3, 1, 1, [200, 200, 200]);
  };
  board(48, 0.12); board(80, -0.1);
}

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
