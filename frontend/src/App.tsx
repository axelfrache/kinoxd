import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NetClient, type LobbyState } from './net/client';
import type { MapsConfig } from './net/protocol';
import { createGame, type GameApi } from './game/game';
import type { GameMode } from './game/modes';
import { createHudStore } from './game/hudStore';
import { Hud } from './ui/Hud';
import { StartScreen, PauseMenu, GameOver, type LobbyActions, type MapPicker } from './ui/Overlays';
import { MapEditor } from './ui/MapEditor';
import { TouchControls } from './ui/TouchControls';
import { useHud } from './game/hudStore';
import { defaultOption, fetchMapsConfig, loadOption, mapOptions, OPEN_CONFIG, refFor, resolveRef } from './maps/catalog';
import type { MapData } from './maps/format';
import { enterFullscreen } from './game/fullscreen';

const MAP_KEY = 'kinoxd.map';

export default function App() {
  const [hud] = useState(createHudStore);
  const containerRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<GameApi | null>(null);
  const game = useCallback(() => gameRef.current, []);
  const [net] = useState(() => new NetClient());
  const [lobby, setLobby] = useState<LobbyState>(net.state);

  // ---------- maps ----------
  const [mapsCfg, setMapsCfg] = useState<MapsConfig>(OPEN_CONFIG);
  const [libRev, setLibRev] = useState(0); // the player's map library changed
  const [mapKey, setMapKey] = useState(() => localStorage.getItem(MAP_KEY));
  const [mapError, setMapError] = useState('');
  const [editor, setEditor] = useState(false);
  useEffect(() => { fetchMapsConfig().then(setMapsCfg); }, []);
  const options = useMemo(() => mapOptions(mapsCfg), [mapsCfg, libRev]);
  const selected = defaultOption(options, mapsCfg, mapKey);
  const live = useRef({ selected, mapsCfg });
  live.current = { selected, mapsCfg };
  const picker: MapPicker = {
    options, selected: selected?.key ?? null, error: mapError, canEdit: true, allowCustom: mapsCfg.allowCustom, config: mapsCfg,
    pick: key => { setMapKey(key); localStorage.setItem(MAP_KEY, key); setMapError(''); },
    openEditor: () => setEditor(true),
  };
  const fail = (e: unknown) => setMapError(e instanceof Error ? e.message : String(e));
  // phones: fullscreen has to be asked for inside the tap itself, before loading a map or waiting for the server
  const phoneFullscreen = useCallback(() => { if (hud.get().touch) enterFullscreen(); }, [hud]);

  useEffect(() => {
    net.onChange = setLobby;
    net.onStarted = (mode, ref) => {
      resolveRef(ref, live.current.mapsCfg)
        .then(m => gameRef.current?.start(mode, net, m))
        .catch(e => { net.leave(); fail(e); });
    };
    return () => { net.onChange = undefined; net.onStarted = undefined; };
  }, [net]);
  const actions = useMemo<LobbyActions>(() => ({
    create: (name, mode) => {
      phoneFullscreen();
      const o = live.current.selected;
      (o ? refFor(o) : Promise.resolve(undefined)).then(ref => net.create(name, mode, ref)).catch(fail);
    },
    join: (code, name) => { phoneFullscreen(); net.join(code, name).catch(() => {}); },
    start: () => { phoneFullscreen(); net.start(); },
    leave: () => net.leave(),
  }), [net, phoneFullscreen]);
  const playSolo = useCallback((mode: GameMode) => {
    const o = live.current.selected;
    if (!o) return;
    phoneFullscreen();
    loadOption(o).then(m => gameRef.current?.start(mode, undefined, m)).catch(fail);
  }, [phoneFullscreen]);
  const testPlay = useCallback((m: MapData) => { setEditor(false); gameRef.current?.start('classic', undefined, m); }, []);

  // touch layout: the HUD makes room for the on-screen controls
  const touch = useHud(hud, s => s.touch);
  useEffect(() => { document.documentElement.classList.toggle('touch', touch); }, [touch]);

  useEffect(() => {
    let cancelled = false;
    createGame(containerRef.current!, hud).then(g => {
      if (cancelled) g.dispose(); else gameRef.current = g;
    });
    return () => { cancelled = true; gameRef.current?.dispose(); gameRef.current = null; };
  }, [hud]);

  return (
    <>
      <div id="game" ref={containerRef} />
      <Hud hud={hud} />
      <TouchControls hud={hud} game={game} />
      <StartScreen hud={hud} game={game} lobby={lobby} actions={actions} maps={picker} play={playSolo} />
      <PauseMenu hud={hud} game={game} />
      <GameOver hud={hud} game={game} />
      {editor && <MapEditor allowPlay={mapsCfg.allowCustom} onClose={() => { setEditor(false); setLibRev(r => r + 1); }}
        onPlay={testPlay} onLibrary={() => setLibRev(r => r + 1)} />}
    </>
  );
}
