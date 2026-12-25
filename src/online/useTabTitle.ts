import { useEffect } from 'react';
import { useGame } from '@/state/gameStore';
import { useOnline } from './onlineStore';

/** An opponent on another computer may take a while, so the browser tab says when this player has something to do. */
export function useTabTitle(): void {
  const waiting = useOnline((state) => state.link !== 'open' || state.room?.ready === true);
  const call = useGame(({ mode, screen, view, phase }) => {
    if (mode !== 'online' || waiting) return null;
    if (screen === 'deploy') return 'Deploy your fleet!';
    return screen === 'battle' && phase === 'aim' && view?.turn === view?.viewer ? 'Your turn!' : null;
  });
  useEffect(() => {
    if (!call) return;
    const { title } = document;
    document.title = `${call} Battleship`;
    return () => {
      document.title = title;
    };
  }, [call]);
}
