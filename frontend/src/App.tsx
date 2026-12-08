import { useCallback, useEffect, useRef, useState } from 'react';
import { createGame, type GameApi } from './game/game';
import { createHudStore } from './game/hudStore';
import { Hud } from './ui/Hud';
import { StartScreen, PauseMenu, GameOver } from './ui/Overlays';

export default function App() {
  const [hud] = useState(createHudStore);
  const containerRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<GameApi | null>(null);
  const game = useCallback(() => gameRef.current, []);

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
      <StartScreen hud={hud} game={game} />
      <PauseMenu hud={hud} game={game} />
      <GameOver hud={hud} game={game} />
    </>
  );
}
