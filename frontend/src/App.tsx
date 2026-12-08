import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NetClient, type LobbyState } from './net/client';
import { createGame, type GameApi } from './game/game';
import { createHudStore } from './game/hudStore';
import { Hud } from './ui/Hud';
import { StartScreen, PauseMenu, GameOver, type LobbyActions } from './ui/Overlays';

export default function App() {
  const [hud] = useState(createHudStore);
  const containerRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<GameApi | null>(null);
  const game = useCallback(() => gameRef.current, []);
  const [net] = useState(() => new NetClient());
  const [lobby, setLobby] = useState<LobbyState>(net.state);
  useEffect(() => {
    net.onChange = setLobby;
    net.onStarted = mode => gameRef.current?.start(mode, net);
    return () => { net.onChange = undefined; net.onStarted = undefined; };
  }, [net]);
  const actions = useMemo<LobbyActions>(() => ({
    create: (name, mode) => { net.create(name, mode).catch(() => {}); },
    join: (code, name) => { net.join(code, name).catch(() => {}); },
    start: () => net.start(),
    leave: () => net.leave(),
  }), [net]);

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
      <StartScreen hud={hud} game={game} lobby={lobby} actions={actions} />
      <PauseMenu hud={hud} game={game} />
      <GameOver hud={hud} game={game} />
    </>
  );
}
