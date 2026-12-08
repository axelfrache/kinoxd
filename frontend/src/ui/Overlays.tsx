import { useHud, type HudStore } from '../game/hudStore';
import type { GameApi } from '../game/game';
import { MODES, type GameMode } from '../game/modes';

type P = { hud: HudStore; game: () => GameApi | null };

export function StartScreen({ hud, game }: P) {
  const hidden = useHud(hud, s => s.startHidden), cta = useHud(hud, s => s.cta), ready = useHud(hud, s => s.ready);
  const play = (mode: GameMode) => { if (ready) game()?.start(mode); };
  return (
    <div id="start" className={'overlay' + (hidden ? ' hidden' : '')}>
      <div className="card">
        <h1>KINOXD</h1>
        <p>Survive as many rounds as you can. Barricade the windows, buy weapons off the walls, open the door to the warehouse.</p>
        <div className="keys">
          <b>WASD / ZQSD</b><span>Move · Shift sprint · Space jump</span>
          <b>Left / Right click</b><span>Shoot / Aim</span>
          <b>R</b><span>Reload</span>
          <b>G</b><span>Grenade</span>
          <b>C</b><span>Crouch · slide while sprinting</span>
          <b>V</b><span>Knife</span>
          <b>F</b><span>Buy · hold to barricade</span>
          <b>1 / 2 · Wheel</b><span>Switch weapon</span>
          <b>Arrows</b><span>Turn the camera (fallback)</span>
        </div>
        {ready ? (
          <div className="modes">
            <button className="btn mode" onClick={() => play('classic')}>
              {MODES.classic.label}<small>Start at round 1 · perks available</small>
            </button>
            <button className="btn mode hell" onClick={() => play('hell')}>
              {MODES.hell.label}<small>Start at round {MODES.hell.startRound} · up to {MODES.hell.maxAlive} zombies · no perks</small>
            </button>
          </div>
        ) : <div className="cta" id="cta">{cta}</div>}
      </div>
    </div>
  );
}

export function PauseMenu({ hud, game }: P) {
  const paused = useHud(hud, s => s.paused), stats = useHud(hud, s => s.pauseStats);
  const fsLabel = useHud(hud, s => s.fsLabel), sens = useHud(hud, s => s.sens);
  return (
    <div id="pause" className={'overlay' + (paused ? '' : ' hidden')} onClick={e => e.stopPropagation()}>
      <div className="card">
        <h2>PAUSE</h2>
        <div className="pauseBtns">
          <button className="btn" onClick={() => game()?.resume()}>RESUME</button>
          <button className="btn" onClick={() => game()?.restart()}>RESTART</button>
          <button className="btn" onClick={() => game()?.toggleFullscreen()}>{fsLabel}</button>
        </div>
        <label className="sensLabel">MOUSE SENSITIVITY <span id="sensVal">{sens.toFixed(1)}</span>
          <input id="sens" type="range" min="0.2" max="3" step="0.1" value={sens} onChange={e => game()?.setSens(+e.target.value)} />
        </label>
        <div className="keys">
          <b>WASD / ZQSD</b><span>Move · Shift sprint · Space jump</span>
          <b>Left / Right click</b><span>Shoot / Aim</span>
          <b>R · V · G</b><span>Reload · Knife · Grenade</span>
          <b>C</b><span>Crouch · slide while sprinting</span>
          <b>F</b><span>Buy · traps · Pack-a-Punch</span>
          <b>Esc</b><span>Pause</span>
        </div>
        <p>{stats}</p>
      </div>
    </div>
  );
}

export function GameOver({ hud, game }: P) {
  const visible = useHud(hud, s => s.overVisible), st = useHud(hud, s => s.stats), mode = useHud(hud, s => s.mode);
  return (
    <div id="over" className={'overlay' + (visible ? '' : ' hidden')} onClick={() => game()?.restart()}>
      <div className="card">
        <h1>YOU<br />DIED</h1>
        {mode === 'hell' && <div className="modeTag">{MODES.hell.label}</div>}
        <div className="stats">
          {st && <>
            <div>ROUNDS<b>{st.rounds}</b></div>
            <div>KILLS<b>{st.kills}</b></div>
            <div>HEADSHOTS<b>{st.heads}</b></div>
            <div>POINTS<b>{st.points}</b></div>
          </>}
        </div>
        <div className="cta">CLICK TO PLAY AGAIN</div>
      </div>
    </div>
  );
}
