// On-screen controls for phones and tablets: a floating joystick on the left, swipe to look on the right, and a fire
// button you can keep dragging to aim, with the other actions in an arc around it.
import { useEffect, useRef, type CSSProperties, type PointerEvent as RPointerEvent, type ReactNode } from 'react';
import { useHud, type HudStore } from '../game/hudStore';
import type { GameApi } from '../game/game';
import { showLabels } from '../game/touch';

type P = { hud: HudStore; game: () => GameApi | null };

const STICK_R = 56;        // joystick travel at size 100%, px
const SPRINT_PAST = 1.25;  // pushing the knob this far past the ring (upward) sprints

const Icon = {
  fire: <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7" /><path d="M12 2v6M12 16v6M2 12h6M16 12h6" /></svg>,
  aim: <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="2.5" /></svg>,
  jump: <svg viewBox="0 0 24 24"><path d="M5 15l7-7 7 7" /></svg>,
  crouch: <svg viewBox="0 0 24 24"><path d="M5 9l7 7 7-7" /></svg>,
  reload: <svg viewBox="0 0 24 24"><path d="M19 12a7 7 0 1 1-2-4.9M19 4v4h-4" /></svg>,
  knife: <svg viewBox="0 0 24 24"><path d="M4 20l9-9M13 11l6-7 1 1-5 8z" /></svg>,
  nade: <svg viewBox="0 0 24 24"><circle cx="12" cy="14" r="6" /><path d="M10 8V5h4v3M14 5l3-2" /></svg>,
  swap: <svg viewBox="0 0 24 24"><path d="M4 8h14l-3-3M20 16H6l3 3" /></svg>,
  pause: <svg viewBox="0 0 24 24"><path d="M9 5v14M15 5v14" /></svg>,
  fullscreen: <svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>,
};

/** A button that acts on press (and release), without starting a swipe under it. */
function Btn({ cls, on, label, children, onDown, onUp, onDrag }: {
  cls: string; on?: boolean; label: string; children: ReactNode;
  onDown(): void; onUp?(): void; onDrag?(dx: number, dy: number): void;
}) {
  const last = useRef<{ id: number; x: number; y: number } | null>(null);
  const down = (e: RPointerEvent<HTMLButtonElement>) => {
    e.stopPropagation(); e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    last.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
    navigator.vibrate?.(8);
    onDown();
  };
  const move = (e: RPointerEvent<HTMLButtonElement>) => {
    const l = last.current;
    if (!l || l.id !== e.pointerId || !onDrag) return;
    onDrag(e.clientX - l.x, e.clientY - l.y); l.x = e.clientX; l.y = e.clientY;
  };
  const up = (e: RPointerEvent<HTMLButtonElement>) => {
    if (last.current?.id !== e.pointerId) return;
    last.current = null; onUp?.();
  };
  return (
    <button className={'tBtn ' + cls + (on ? ' on' : '')} aria-label={label}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onContextMenu={e => e.preventDefault()}>
      {children}<span>{label}</span>
    </button>
  );
}

export function TouchControls({ hud, game }: P) {
  const show = useHud(hud, s => s.touch && s.phase === 'play' && !s.paused);
  const pad = useHud(hud, s => s.pad), prompt = useHud(hud, s => s.prompt), nades = useHud(hud, s => s.nades);
  const cfg = useHud(hud, s => s.touchCfg), canFs = useHud(hud, s => s.canFs), fullscreen = useHud(hud, s => s.fullscreen);
  const R = STICK_R * cfg.size;
  const t = () => game()?.touch;

  const rootRef = useRef<HTMLDivElement>(null), baseRef = useRef<HTMLDivElement>(null), knobRef = useRef<HTMLDivElement>(null);
  const stick = useRef<{ id: number; x: number; y: number; sprint: boolean } | null>(null);
  const looks = useRef(new Map<number, { x: number; y: number }>());

  // let go of everything when the controls go away (pause, game over, death screen)
  useEffect(() => { if (!show) t()?.release(); }, [show]);
  useEffect(() => () => t()?.release(), []);
  // the USE button goes away with the prompt: a finger still on it must not keep F held
  useEffect(() => { if (!prompt) t()?.use(false); }, [prompt]);

  const placeStick = (bx: number | null, by = 0, kx = 0, ky = 0, sprint = false) => {
    const b = baseRef.current, k = knobRef.current;
    if (!b || !k) return;
    b.classList.toggle('active', bx !== null); b.classList.toggle('sprint', sprint);
    if (bx === null) { b.style.left = b.style.top = ''; k.style.transform = ''; return; }
    b.style.left = bx + 'px'; b.style.top = by + 'px'; k.style.transform = `translate(${kx}px, ${ky}px)`;
  };

  function down(e: RPointerEvent<HTMLDivElement>) {
    if (e.target !== rootRef.current) return;
    e.preventDefault();
    rootRef.current!.setPointerCapture(e.pointerId);
    if (e.clientX < innerWidth * 0.42 && !stick.current) {
      // the joystick appears under the thumb (kept away from the screen edges)
      const x = Math.max(R + 12, e.clientX), y = Math.min(innerHeight - R - 12, Math.max(R + 12, e.clientY));
      stick.current = { id: e.pointerId, x, y, sprint: false };
      placeStick(x, y);
      drive(e.clientX, e.clientY);
    } else looks.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }
  function drive(cx: number, cy: number) {
    const s = stick.current!;
    const dx = cx - s.x, dy = cy - s.y, d = Math.hypot(dx, dy), k = d > R ? R / d : 1;
    const sprint = -dy > R * SPRINT_PAST && Math.abs(dx) < R * 0.9;
    if (sprint !== s.sprint) { s.sprint = sprint; t()?.sprint(sprint); if (sprint) navigator.vibrate?.(12); }
    placeStick(s.x, s.y, dx * k, dy * k, sprint);
    t()?.move((dx * k) / R, (-dy * k) / R);
  }
  function move(e: RPointerEvent<HTMLDivElement>) {
    if (stick.current?.id === e.pointerId) { drive(e.clientX, e.clientY); return; }
    const l = looks.current.get(e.pointerId);
    if (!l) return;
    t()?.look(e.clientX - l.x, e.clientY - l.y);
    l.x = e.clientX; l.y = e.clientY;
  }
  function up(e: RPointerEvent<HTMLDivElement>) {
    if (stick.current?.id === e.pointerId) {
      stick.current = null; placeStick(null);
      t()?.move(0, 0); t()?.sprint(false);
    }
    looks.current.delete(e.pointerId);
  }

  if (!show) return null;
  const look = (dx: number, dy: number) => t()?.look(dx, dy);
  const labels = showLabels(cfg);
  const vars = { '--top': cfg.opacity, '--ts': cfg.size, '--R': R + 'px' } as CSSProperties;
  return (
    <div id="touch" ref={rootRef} className={labels ? 'labels' : ''} style={vars}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onContextMenu={e => e.preventDefault()}>
      <div className="tStick" ref={baseRef}>
        <div className="tSprintZone"><b>SPRINT</b></div>
        <div className="tKnob" ref={knobRef} />
        {labels && <i className="tStickHint">Move · push up past the ring to sprint</i>}
      </div>
      {labels && <div className="tLookHint">Swipe here to look around</div>}

      <Btn cls="tPause" label="Pause" onDown={() => t()?.pause()}>{Icon.pause}</Btn>
      {canFs && !fullscreen && <Btn cls="tFs" label="Full screen" onDown={() => {}} onUp={() => t()?.fullscreen()}>{Icon.fullscreen}</Btn>}
      {pad.swap && <Btn cls="tSwap" label="Swap" onDown={() => t()?.swap()}>{Icon.swap}</Btn>}
      {prompt && <Btn cls="tUse" label="Use" onDown={() => t()?.use(true)} onUp={() => t()?.use(false)}><b>USE</b></Btn>}

      <Btn cls="tFireL" label="Fire" onDown={() => t()?.fire(true)} onUp={() => t()?.fire(false)}>{Icon.fire}</Btn>
      <Btn cls="tFire" label="Fire" onDown={() => t()?.fire(true)} onUp={() => t()?.fire(false)} onDrag={look}>{Icon.fire}</Btn>
      <Btn cls="tAim" label="Aim" on={pad.ads} onDown={() => t()?.aim()}>{Icon.aim}</Btn>
      <Btn cls="tJump" label="Jump" onDown={() => t()?.jump(true)} onUp={() => t()?.jump(false)}>{Icon.jump}</Btn>
      <Btn cls="tCrouch" label={pad.sprint ? 'Slide' : 'Crouch'} on={pad.crouch} onDown={() => t()?.crouch()}>{Icon.crouch}</Btn>
      <Btn cls="tReload" label="Reload" onDown={() => t()?.reload()}>{Icon.reload}</Btn>
      <Btn cls="tKnife" label="Knife" onDown={() => t()?.knife()} onDrag={look}>{Icon.knife}</Btn>
      <Btn cls={'tNade' + (nades ? '' : ' empty')} label={`Grenade ${nades}`} onDown={() => t()?.nade()}>{Icon.nade}</Btn>

      <div id="rotate"><b>Turn your phone sideways</b><small>Kinoxd plays in landscape</small></div>
    </div>
  );
}
