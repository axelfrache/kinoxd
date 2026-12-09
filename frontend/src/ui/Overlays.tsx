import { useHud, type HudStore } from '../game/hudStore';
import type { GameApi } from '../game/game';
import { MODES, type GameMode } from '../game/modes';
import type { LobbyState } from '../net/client';
import type { MapsConfig } from '../net/protocol';
import { refName, type MapOption } from '../maps/catalog';
import { showLabels } from '../game/touch';
import { isIPhone, isStandalone } from '../game/fullscreen';
import { useState } from 'react';

type P = { hud: HudStore; game: () => GameApi | null };

export interface LobbyActions {
  create(name: string, mode: GameMode): void; join(code: string, name: string): void; start(): void; leave(): void;
}

/** Map choice shared by the solo and co-op menus. */
export interface MapPicker {
  options: MapOption[]; selected: string | null; error: string; canEdit: boolean; allowCustom: boolean; config: MapsConfig;
  pick(key: string): void; openEditor(): void;
}

const NAME_KEY = 'kinoxd.name';
const IPHONE_HINT_KEY = 'kinoxd.iphoneHint';
const SOURCE_TAG: Record<MapOption['source'], string> = { builtin: '', server: 'SERVER', custom: 'MINE' };

function MapSelect({ maps }: { maps: MapPicker }) {
  return (
    <div className="mapSelect">
      <div className="mapSelectHead">
        <h3>Map</h3>
        {maps.canEdit && <button className="linkBtn" onClick={maps.openEditor}>Map editor</button>}
      </div>
      <div className="mapList" role="radiogroup" aria-label="Map">
        {maps.options.map(o => (
          <button key={o.key} role="radio" aria-checked={maps.selected === o.key} className={maps.selected === o.key ? 'on' : ''} onClick={() => maps.pick(o.key)}>
            <b>{o.name}</b>
            <small>{[SOURCE_TAG[o.source], o.author && 'by ' + o.author].filter(Boolean).join(' · ') || 'Built-in'}</small>
          </button>
        ))}
        {!maps.options.length && <div className="status">No map is available</div>}
      </div>
      {!maps.allowCustom && <p className="hint">This server only plays its own maps.</p>}
      {maps.error && <div className="status error">{maps.error}</div>}
    </div>
  );
}
const MAX_PLAYERS = 4;

const CONTROLS: [string, string][] = [
  ['WASD / ZQSD', 'Move'], ['Shift', 'Sprint'], ['Space', 'Jump'], ['C', 'Crouch · slide while sprinting'],
  ['Left click', 'Shoot'], ['Right click', 'Aim'], ['R', 'Reload'], ['1 / 2 · Wheel', 'Switch weapon'],
  ['V', 'Knife'], ['G', 'Grenade'], ['F', 'Buy · hold to barricade · revive'], ['Esc', 'Pause'],
];

const TOUCH_CONTROLS: [string, string][] = [
  ['Left thumb', 'Move · push past the ring to sprint'], ['Right thumb', 'Look around'], ['Fire button', 'Shoot · drag it to aim while shooting'],
  ['Aim', 'Aim down sights (tap again to stop)'], ['Crouch', 'Crouch · slide while sprinting'], ['USE', 'Buy · hold to rebuild or revive'],
  ['Auto-fire', 'On by default: shoots when the crosshair is on a zombie (pause menu)'],
];

function ModeCard({ mode, onPlay }: { mode: GameMode; onPlay: () => void }) {
  const m = MODES[mode];
  const facts = mode === 'hell'
    ? [`Start at round ${m.startRound}`, `Up to ${m.maxAlive} zombies`, 'No perks']
    : ['Start at round 1', 'Perks & Overclock', 'Classic difficulty curve'];
  return (
    <button className={'modeCard ' + mode} onClick={onPlay}>
      <span className="modeName">{m.label}</span>
      <ul>{facts.map(f => <li key={f}>{f}</li>)}</ul>
      <span className="modeGo">PLAY</span>
    </button>
  );
}

/** Co-op: create a room or join one with its code. */
function CoopSetup({ lobby, actions, maps }: { lobby: LobbyState; actions: LobbyActions; maps: MapPicker }) {
  const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) ?? '');
  const [code, setCode] = useState('');
  const [mode, setMode] = useState<GameMode>('classic');
  const keep = (v: string) => { setName(v); localStorage.setItem(NAME_KEY, v); };
  const busy = lobby.status === 'connecting';
  const join = () => { if (code.length === 4 && !busy) actions.join(code, name); };
  return (
    <div className="coop">
      <label className="field">
        <span>Your name</span>
        <input placeholder="Survivor" maxLength={16} value={name} onChange={e => keep(e.target.value)} />
      </label>
      <div className="coopCols">
        <section>
          <h3>Host a game</h3>
          <MapSelect maps={maps} />
          <div className="modePick" role="radiogroup" aria-label="Mode">
            {(['classic', 'hell'] as const).map(m => (
              <button key={m} role="radio" aria-checked={mode === m} className={m + (mode === m ? ' on' : '')} onClick={() => setMode(m)}>
                {MODES[m].label}<small>{m === 'hell' ? `Round ${MODES.hell.startRound} · no perks` : 'Round 1 · perks'}</small>
              </button>
            ))}
          </div>
          <button className="btn solid" disabled={busy} onClick={() => actions.create(name, mode)}>CREATE ROOM</button>
        </section>
        <section>
          <h3>Join a game</h3>
          <form className="joinRow" onSubmit={e => { e.preventDefault(); join(); }}>
            <input className="codeInput" placeholder="CODE" maxLength={4} value={code} aria-label="Room code"
              onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))} />
            <button className="btn solid" type="submit" disabled={busy || code.length !== 4}>JOIN</button>
          </form>
          <p className="hint">Ask the host for the 4-letter room code. Everyone needs to be in the room before the game starts.</p>
        </section>
      </div>
      {busy && <div className="status">Connecting…</div>}
      {lobby.error && <div className="status error">{lobby.error}</div>}
    </div>
  );
}

/** Waiting room: code to share, player slots, start (host) or wait. */
function Lobby({ lobby, actions, config }: { lobby: LobbyState; actions: LobbyActions; config: MapsConfig }) {
  const [copied, setCopied] = useState(false);
  const host = lobby.you === lobby.host;
  const copy = () => { navigator.clipboard?.writeText(lobby.code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }, () => {}); };
  const slots = Array.from({ length: MAX_PLAYERS }, (_, i) => lobby.players[i]);
  return (
    <div className="lobby">
      <div className={'lobbyMode ' + lobby.mode}>{MODES[lobby.mode].label}{lobby.map && <> · {refName(lobby.map, config)}</>}</div>
      <button className="roomCode" onClick={copy} title="Copy the code">
        <small>ROOM CODE</small>
        <b>{lobby.code}</b>
        <small>{copied ? 'Copied!' : 'Click to copy · share it with your friends'}</small>
      </button>
      <ul className="slots">
        {slots.map((p, i) => p
          ? <li key={p.id} className={p.id === lobby.you ? 'me' : ''}>
              <span className="slotNum">{i + 1}</span><span className="slotName">{p.name}</span>
              <span className="tags">{p.id === lobby.host && <em>HOST</em>}{p.id === lobby.you && <em className="you">YOU</em>}</span>
            </li>
          : <li key={'empty' + i} className="empty"><span className="slotNum">{i + 1}</span><span className="slotName">Waiting for a player…</span></li>)}
      </ul>
      <div className="lobbyActions">
        <button className="btn ghost" onClick={actions.leave}>LEAVE</button>
        {host
          ? <button className="btn solid" onClick={actions.start}>START · {lobby.players.length}/{MAX_PLAYERS}</button>
          : <div className="status">Waiting for the host to start…</div>}
      </div>
    </div>
  );
}

export function StartScreen({ hud, game, lobby, actions, maps, play: playMap }: P & { lobby: LobbyState; actions: LobbyActions; maps: MapPicker; play(mode: GameMode): void }) {
  const hidden = useHud(hud, s => s.startHidden), cta = useHud(hud, s => s.cta), ready = useHud(hud, s => s.ready);
  const [tab, setTab] = useState<'solo' | 'coop'>('solo');
  const [showKeys, setShowKeys] = useState(false);
  const touch = useHud(hud, s => s.touch);
  const play = (mode: GameMode) => { if (ready && maps.selected) playMap(mode); };
  const inLobby = lobby.status === 'lobby' || lobby.status === 'started';
  return (
    <div id="start" className={'overlay' + (hidden ? ' hidden' : '')}>
      <div className="menu">
        <header className="brand">
          <h1>KINOXD</h1>
          <p>Hold the line. Barricade the windows, buy weapons off the walls, and survive as many rounds as you can.</p>
        </header>

        {!ready ? <div className="loading"><i />{cta}</div> : inLobby ? <Lobby lobby={lobby} actions={actions} config={maps.config} /> : <>
          <nav className="tabs" role="tablist">
            <button role="tab" aria-selected={tab === 'solo'} className={tab === 'solo' ? 'on' : ''} onClick={() => setTab('solo')}>SOLO</button>
            <button role="tab" aria-selected={tab === 'coop'} className={tab === 'coop' ? 'on' : ''} onClick={() => setTab('coop')}>CO-OP<small>2–4 players</small></button>
          </nav>
          {tab === 'solo'
            ? <div className="solo">
                <MapSelect maps={maps} />
                <div className="soloModes">
                  <ModeCard mode="classic" onPlay={() => play('classic')} />
                  <ModeCard mode="hell" onPlay={() => play('hell')} />
                </div>
              </div>
            : <CoopSetup lobby={lobby} actions={actions} maps={maps} />}
        </>}

        {touch && <IPhoneHint />}
        <footer className="menuFoot">
          <div className="footLinks">
            <button className="linkBtn" onClick={() => setShowKeys(v => !v)}>{showKeys ? 'Hide controls' : 'Show controls'}</button>
            <button className="linkBtn" onClick={() => game()?.touch.setSettings({ enabled: !touch })}>{touch ? 'Touch controls: on' : 'Touch controls: off'}</button>
          </div>
          {showKeys && (touch
            ? <div className="controls">{TOUCH_CONTROLS.map(([k, v]) => <div key={k}><kbd>{k}</kbd><span>{v}</span></div>)}</div>
            : <div className="controls">{CONTROLS.map(([k, v]) => <div key={k}><kbd>{k}</kbd><span>{v}</span></div>)}</div>)}
        </footer>
      </div>
    </div>
  );
}

function TouchSettings({ hud, game }: P) {
  const touch = useHud(hud, s => s.touch), cfg = useHud(hud, s => s.touchCfg);
  const set = game()?.touch.setSettings;
  const slider = (label: string, v: number, min: number, max: number, step: number, k: 'look' | 'opacity' | 'size', fmt = (n: number) => n.toFixed(1)) => (
    <label className="sensLabel">{label} <span>{fmt(v)}</span>
      <input type="range" min={min} max={max} step={step} value={v} onChange={e => set?.({ [k]: +e.target.value })} />
    </label>
  );
  return (
    <div className="touchSettings">
      <label className="toggle"><input type="checkbox" checked={touch} onChange={e => set?.({ enabled: e.target.checked })} />TOUCH CONTROLS</label>
      {touch && <>
        <label className="toggle"><input type="checkbox" checked={cfg.autoFire} onChange={e => set?.({ autoFire: e.target.checked })} /><span>AUTO-FIRE<small>shoots when the crosshair is on a zombie</small></span></label>
        <label className="toggle"><input type="checkbox" checked={showLabels(cfg)} onChange={e => set?.({ labels: e.target.checked ? 'on' : 'off' })} /><span>BUTTON NAMES<small>shown during your first games</small></span></label>
        {slider('LOOK SPEED', cfg.look, 0.2, 3, 0.1, 'look')}
        {slider('BUTTON OPACITY', cfg.opacity, 0.3, 1, 0.05, 'opacity', n => Math.round(n * 100) + '%')}
        {slider('BUTTON SIZE', cfg.size, 0.8, 1.25, 0.05, 'size', n => Math.round(n * 100) + '%')}
      </>}
    </div>
  );
}

/** iPhone Safari cannot go fullscreen: the game does when it is opened from the home screen. */
function IPhoneHint() {
  const [hidden, setHidden] = useState(() => localStorage.getItem(IPHONE_HINT_KEY) === '1');
  if (hidden || !isIPhone() || isStandalone()) return null;
  return (
    <div className="iphoneHint">
      <span><b>Full screen on iPhone:</b> tap Share, then <b>Add to Home Screen</b>, and open Kinoxd from there.</span>
      <button className="linkBtn" onClick={() => { localStorage.setItem(IPHONE_HINT_KEY, '1'); setHidden(true); }}>Got it</button>
    </div>
  );
}

export function PauseMenu({ hud, game }: P) {
  const paused = useHud(hud, s => s.paused), stats = useHud(hud, s => s.pauseStats);
  const fsLabel = useHud(hud, s => s.fsLabel), sens = useHud(hud, s => s.sens), touch = useHud(hud, s => s.touch);
  return (
    <div id="pause" className={'overlay' + (paused ? '' : ' hidden')} onClick={e => e.stopPropagation()}>
      <div className="card">
        <h2>PAUSE</h2>
        <div className="pauseBtns">
          <button className="btn" onClick={() => game()?.resume()}>RESUME</button>
          <button className="btn" onClick={() => game()?.restart()}>RESTART</button>
          <button className="btn" onClick={() => game()?.toggleFullscreen()}>{fsLabel}</button>
        </div>
        {!touch && <label className="sensLabel">MOUSE SENSITIVITY <span id="sensVal">{sens.toFixed(1)}</span>
          <input id="sens" type="range" min="0.2" max="3" step="0.1" value={sens} onChange={e => game()?.setSens(+e.target.value)} />
        </label>}
        <TouchSettings hud={hud} game={game} />
        {!touch && <div className="keys">
          <b>WASD / ZQSD</b><span>Move · Shift sprint · Space jump</span>
          <b>Left / Right click</b><span>Shoot / Aim</span>
          <b>R · V · G</b><span>Reload · Knife · Grenade</span>
          <b>C</b><span>Crouch · slide while sprinting</span>
          <b>F</b><span>Buy · traps · Overclock</span>
          <b>Esc</b><span>Pause</span>
        </div>}
        <p>{stats}</p>
      </div>
    </div>
  );
}

export function GameOver({ hud, game }: P) {
  const visible = useHud(hud, s => s.overVisible), st = useHud(hud, s => s.stats), mode = useHud(hud, s => s.mode);
  const title = useHud(hud, s => s.overTitle).split(' ');
  return (
    <div id="over" className={'overlay' + (visible ? '' : ' hidden')} onClick={() => game()?.restart()}>
      <div className="card">
        <h1>{title[0]}<br />{title.slice(1).join(' ')}</h1>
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
