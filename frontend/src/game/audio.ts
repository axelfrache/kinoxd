let ctx: AudioContext | null = null, master: GainNode, nbuf: AudioBuffer;

export function initAudio() {
  if (ctx) { ctx.resume(); return; }
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  ctx = new AC();
  master = ctx.createGain(); master.gain.value = 0.45; master.connect(ctx.destination);
  nbuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = nbuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}
let vol = 1;
/** Plays the sounds made inside `f` at a reduced volume (sounds made by other players, far away). */
export function withVolume(v: number, f: () => void) {
  if (v <= 0.02) return;
  const prev = vol; vol = Math.min(1, v);
  try { f(); } finally { vol = prev; }
}
function env(g: GainNode, t: number, a: number, dur: number, peak: number) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak * vol), t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
}
function noise(dur: number, f: number, q: number, peak: number, type: BiquadFilterType = 'bandpass', f2?: number | null, delay = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const s = ctx.createBufferSource(); s.buffer = nbuf;
  const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.setValueAtTime(f, t);
  if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + dur);
  fl.Q.value = q;
  const g = ctx.createGain(); env(g, t, 0.003, dur, peak);
  s.connect(fl).connect(g).connect(master);
  s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
}
function tone(f1: number, f2: number, dur: number, type: OscillatorType, peak: number, delay = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f1, t); o.frequency.exponentialRampToValueAtTime(f2, t + dur);
  const g = ctx.createGain(); env(g, t, 0.005, dur, peak);
  o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.05);
}
const SHOT: Record<string, [number, number, number]> = { pistol: [0.12, 1800, 0.5], smg: [0.08, 2200, 0.35], ar: [0.14, 1400, 0.5], shotgun: [0.32, 900, 0.8] };

export const sfx = {
  shot(k: string) {
    const p = SHOT[k];
    if (!p) { const f = (sfx as unknown as Record<string, (() => void) | undefined>)[k]; if (f) f(); return; }
    noise(p[0], p[1], 0.7, p[2], 'lowpass', 200); tone(170, 45, p[0], 'triangle', p[2] * 0.6);
  },
  hit(kill: boolean) { tone(kill ? 1300 : 2600, kill ? 800 : 2400, kill ? 0.08 : 0.04, 'square', 0.06); },
  empty() { tone(900, 800, 0.03, 'square', 0.05); },
  reload() { noise(0.05, 3000, 4, 0.25); noise(0.06, 2000, 4, 0.3, 'bandpass', null, 0.5); },
  knife() { noise(0.12, 900, 1.5, 0.3, 'bandpass', 3200); },
  knifeHit() { noise(0.09, 600, 1, 0.5, 'lowpass'); tone(150, 55, 0.09, 'square', 0.12); },
  hurt() { tone(220, 90, 0.25, 'sawtooth', 0.15); noise(0.2, 400, 1, 0.3, 'lowpass'); },
  groan() { const f = 70 + Math.random() * 40; tone(f, f * 0.7, 0.8 + Math.random() * 0.6, 'sawtooth', 0.03); },
  plank() { noise(0.18, 600, 2, 0.4); tone(120, 60, 0.12, 'square', 0.08); },
  repair() { noise(0.06, 1200, 3, 0.35); tone(300, 280, 0.05, 'square', 0.05); },
  buy() { tone(660, 660, 0.08, 'triangle', 0.15); tone(990, 990, 0.14, 'triangle', 0.15, 0.08); },
  deny() { tone(200, 150, 0.18, 'square', 0.08); },
  door() { noise(0.9, 300, 1, 0.45, 'lowpass', 80); },
  roundStart() { [196, 233, 196, 147].forEach((f, i) => tone(f, f * 0.98, 0.55, 'sawtooth', 0.07, i * 0.35)); },
  roundEnd() { [262, 330, 392, 523].forEach((f, i) => tone(f, f, 0.4, 'triangle', 0.1, i * 0.18)); },
  powerup() { [523, 659, 784, 1046].forEach((f, i) => tone(f, f, 0.15, 'square', 0.06, i * 0.06)); },
  roar(big?: boolean) { const f = big ? 55 : 75; tone(f, f * 0.55, big ? 1.8 : 1.2, 'sawtooth', 0.22); tone(f * 1.5, f * 0.8, big ? 1.6 : 1.0, 'square', 0.08); noise(big ? 1.6 : 1.0, 500, 0.7, 0.4, 'lowpass', 120); },
  boxRoll() { [784, 988, 1175, 988, 784, 659, 784, 988, 1175, 1319, 1175, 988, 1568].forEach((f, i) => tone(f, f, 0.22, 'triangle', 0.07, i * 0.3)); },
  perk() { tone(400, 800, 0.4, 'triangle', 0.15); tone(800, 1200, 0.3, 'triangle', 0.1, 0.3); },
  nuke() { noise(1.5, 800, 0.5, 0.8, 'lowpass', 60); tone(90, 30, 1.2, 'sawtooth', 0.2); },
  explode(big = true) { noise(big ? 1.2 : 0.5, big ? 900 : 1400, 0.6, big ? 0.9 : 0.5, 'lowpass', 50); tone(big ? 110 : 160, 30, big ? 0.9 : 0.4, 'sawtooth', big ? 0.25 : 0.12); },
  ray() { tone(1800, 300, 0.22, 'square', 0.1); tone(900, 120, 0.25, 'sawtooth', 0.08); },
  thunder() { noise(1.4, 500, 0.4, 1.0, 'lowpass', 40); tone(70, 25, 1.2, 'sawtooth', 0.3); noise(0.6, 3000, 0.5, 0.4, 'highpass'); },
  tesla() { for (let i = 0; i < 5; i++) noise(0.08, 2500 + Math.random() * 3000, 2, 0.35, 'bandpass', null, i * 0.05); tone(120, 60, 0.5, 'sawtooth', 0.12); },
  zap(v = 0.3) { noise(0.07, 2200 + Math.random() * 2500, 3, v, 'bandpass'); },
  fire() { noise(0.5, 500, 0.6, 0.18, 'lowpass', 900); },
  slam() { noise(0.4, 300, 1, 0.7, 'lowpass', 60); tone(80, 40, 0.3, 'square', 0.15); },
  lever() { tone(300, 200, 0.06, 'square', 0.08); noise(0.1, 1500, 2, 0.3); },
  pin() { tone(2400, 2200, 0.05, 'square', 0.05); noise(0.15, 2000, 1, 0.15, 'highpass', null, 0.1); },
  bounce() { tone(500, 380, 0.05, 'triangle', 0.08); },
  slide() { noise(0.5, 900, 0.8, 0.25, 'lowpass', 300); },
  papRun() { [330, 392, 494, 659, 587, 494, 659, 880].forEach((f, i) => tone(f, f, 0.25, 'triangle', 0.08, 0.3 + i * 0.32)); noise(0.5, 200, 1, 0.4, 'lowpass', null, 0.1); noise(0.5, 200, 1, 0.4, 'lowpass', null, 3.0); },
};
export type Sfx = typeof sfx;
