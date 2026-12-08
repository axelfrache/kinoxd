import { useHud, type HudStore } from '../game/hudStore';
import type { GameApi } from '../game/game';

type P = { hud: HudStore; game: () => GameApi | null };

export function StartScreen({ hud, game }: P) {
  const hidden = useHud(hud, s => s.startHidden), cta = useHud(hud, s => s.cta), ready = useHud(hud, s => s.ready);
  return (
    <div id="start" className={'overlay' + (hidden ? ' hidden' : '')} onClick={() => { if (ready) game()?.start(); }}>
      <div className="card">
        <h1>LA DERNIÈRE<br />NUIT</h1>
        <p>Tenez le plus de manches possible. Barricadez les fenêtres, achetez des armes au mur, ouvrez la porte vers l'entrepôt.</p>
        <div className="keys">
          <b>ZQSD / WASD</b><span>Se déplacer · Maj sprint · Espace saut</span>
          <b>Clic G / D</b><span>Tirer / Viser</span>
          <b>R</b><span>Recharger</span>
          <b>G</b><span>Grenade</span>
          <b>C</b><span>S'accroupir · glissade pendant le sprint</span>
          <b>V</b><span>Couteau</span>
          <b>F</b><span>Acheter · maintenir pour barricader</span>
          <b>1 / 2 · Molette</b><span>Changer d'arme</span>
          <b>Flèches</b><span>Tourner la caméra (secours)</span>
        </div>
        <div className="cta" id="cta">{cta}</div>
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
          <button className="btn" onClick={() => game()?.resume()}>REPRENDRE</button>
          <button className="btn" onClick={() => game()?.restart()}>RECOMMENCER</button>
          <button className="btn" onClick={() => game()?.toggleFullscreen()}>{fsLabel}</button>
        </div>
        <label className="sensLabel">SENSIBILITÉ SOURIS <span id="sensVal">{sens.toFixed(1)}</span>
          <input id="sens" type="range" min="0.2" max="3" step="0.1" value={sens} onChange={e => game()?.setSens(+e.target.value)} />
        </label>
        <div className="keys">
          <b>ZQSD / WASD</b><span>Se déplacer · Maj sprint · Espace saut</span>
          <b>Clic G / D</b><span>Tirer / Viser</span>
          <b>R · V · G</b><span>Recharger · Couteau · Grenade</span>
          <b>C</b><span>Accroupi · glissade en sprint</span>
          <b>F</b><span>Acheter · pièges · Pack-à-Punch</span>
          <b>Échap</b><span>Pause</span>
        </div>
        <p>{stats}</p>
      </div>
    </div>
  );
}

export function GameOver({ hud, game }: P) {
  const visible = useHud(hud, s => s.overVisible), st = useHud(hud, s => s.stats);
  return (
    <div id="over" className={'overlay' + (visible ? '' : ' hidden')} onClick={() => game()?.restart()}>
      <div className="card">
        <h1>VOUS ÊTES<br />MORT</h1>
        <div className="stats">
          {st && <>
            <div>MANCHES<b>{st.rounds}</b></div>
            <div>ÉLIMINATIONS<b>{st.kills}</b></div>
            <div>TIRS À LA TÊTE<b>{st.heads}</b></div>
            <div>POINTS<b>{st.points}</b></div>
          </>}
        </div>
        <div className="cta">CLIQUER POUR REJOUER</div>
      </div>
    </div>
  );
}
