import { useRef, type CSSProperties } from 'react';
import { useHud, type HudStore } from '../game/hudStore';

type P = { hud: HudStore };

function Crosshair({ hud }: P) {
  const opacity = useHud(hud, s => s.crossOpacity), gap = useHud(hud, s => s.crossGap);
  return <div id="cross" style={{ opacity, '--gap': gap + 'px' } as CSSProperties}><i /><i /><i /><i /></div>;
}

function Hitmarker({ hud }: P) {
  const hit = useHud(hud, s => s.hit);
  // remounting on each id restarts the CSS animation (original: remove class, reflow, re-add)
  return <div id="hit" key={hit.id} className={hit.id ? 'show' + (hit.kill ? ' kill' : '') : ''}><i /><i /><i /><i /></div>;
}

function Banner({ hud }: P) {
  const b = useHud(hud, s => s.banner);
  return <div id="banner" className={b.on ? 'on' : ''} dangerouslySetInnerHTML={{ __html: b.html }} />;
}

function Prompt({ hud }: P) {
  const html = useHud(hud, s => s.prompt), touch = useHud(hud, s => s.touch);
  // on a phone the USE button does what the F key does
  return <div id="prompt" dangerouslySetInnerHTML={{ __html: touch ? html.replace('<b>F</b>', '<b>USE</b>') : html }} />;
}

function Edges({ hud }: P) {
  const l = useHud(hud, s => s.edgeL), r = useHud(hud, s => s.edgeR);
  return <>
    <div id="edgeL" className="edge" style={{ opacity: l ? 1 : 0 }} />
    <div id="edgeR" className="edge" style={{ opacity: r ? 1 : 0 }} />
  </>;
}

function Powers({ hud }: P) {
  const powers = useHud(hud, s => s.powers);
  return <div id="powers">{powers.map((p, i) => <div key={i}><span style={{ background: p.color }} />{p.t}s</div>)}</div>;
}

function Boss({ hud }: P) {
  const pct = useHud(hud, s => s.bossPct);
  const last = useRef(100); // original keeps the last width while the bar fades out
  if (pct !== null) last.current = pct;
  return (
    <div id="boss" style={{ opacity: pct !== null ? 1 : 0 }}>
      <div className="bossName">THE BUTCHER</div>
      <div className="bossTrack"><div id="bossBar" style={{ width: last.current + '%' }} /></div>
    </div>
  );
}

function BottomLeft({ hud }: P) {
  const round = useHud(hud, s => s.round), flash = useHud(hud, s => s.roundFlash), perks = useHud(hud, s => s.perks);
  const hell = useHud(hud, s => s.mode === 'hell');
  return (
    <div id="bl">
      {hell && <div className="modeTag">HELL</div>}
      <div id="round" className={flash ? 'flash' : ''}>{round}</div>
      <div id="perks">{perks.map((p, i) => <div key={i} style={{ background: p.color }}>{p.letter}</div>)}</div>
    </div>
  );
}

function BottomRight({ hud }: P) {
  const points = useHud(hud, s => s.points), pops = useHud(hud, s => s.pops), nades = useHud(hud, s => s.nades);
  const wname = useHud(hud, s => s.wname), wcolor = useHud(hud, s => s.wcolor);
  const mag = useHud(hud, s => s.mag), res = useHud(hud, s => s.res), low = useHud(hud, s => s.magLow), hint = useHud(hud, s => s.reloadHint);
  return (
    <div id="br">
      <div id="pointsWrap">
        <div id="pops">
          {pops.map(p => <div key={p.id} className={'pop' + (p.n < 0 ? ' neg' : '')} style={{ '--dx': p.dx + 'px' } as CSSProperties}>{(p.n > 0 ? '+' : '') + p.n}</div>)}
        </div>
        <div id="points">{points}</div>
      </div>
      <div id="nades">{Array.from({ length: nades }, (_, i) => <i key={i} />)}</div>
      <div id="wname" style={{ color: wcolor || undefined }}>{wname}</div>
      <div id="ammo"><span id="mag" className={low ? 'low' : ''}>{mag}</span><span id="res">{res}</span></div>
      <div id="reloadHint">{hint}</div>
    </div>
  );
}

const LIFE_LABEL = ['', 'DOWN', 'DEAD'];
function Team({ hud }: P) {
  const team = useHud(hud, s => s.team);
  if (!team.length) return null;
  return (
    <div id="team">
      {team.map(t => (
        <div key={t.name} className={'mate st' + t.st}><span>{t.name}</span><b>{t.st ? LIFE_LABEL[t.st] : t.pts}</b></div>
      ))}
    </div>
  );
}

function Life({ hud }: P) {
  const msg = useHud(hud, s => s.life);
  return msg ? <div id="life">{msg}</div> : null;
}

export function Hud({ hud }: P) {
  const vignette = useHud(hud, s => s.vignette), nukeId = useHud(hud, s => s.nukeId);
  return (
    <div id="hud">
      <div id="vignette" style={{ opacity: vignette }} />
      <div id="flashOverlay" key={nukeId} className={nukeId ? 'nuke' : ''} />
      <Crosshair hud={hud} />
      <Hitmarker hud={hud} />
      <Prompt hud={hud} />
      <Banner hud={hud} />
      <Edges hud={hud} />
      <Powers hud={hud} />
      <Boss hud={hud} />
      <BottomLeft hud={hud} />
      <BottomRight hud={hud} />
      <Team hud={hud} />
      <Life hud={hud} />
    </div>
  );
}
