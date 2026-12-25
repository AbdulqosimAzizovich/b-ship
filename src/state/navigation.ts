import { useOnline } from '@/online/onlineStore';
import { cleanCode } from '@/online/protocol';
import { seats } from '@/online/seats';
import { useGame, type Screen } from './gameStore';

const OPEN_SCREENS: readonly Screen[] = ['menu', 'modes', 'join', 'how-to-play', 'settings'];
const MATCH_SCREENS: readonly Screen[] = ['lobby', 'deploy', 'handoff', 'battle'];

/** An invitation carries its room code: #/join/K7PQM. */
const hashOf = (screen: Screen) => {
  const { invitation } = useGame.getState();
  if (screen === 'join' && invitation) return `#/join/${invitation}`;
  return screen === 'menu' ? '#/' : `#/${screen}`;
};

function readAddress(): { screen: Screen; invitation: string } {
  const [name, code = ''] = window.location.hash.replace(/^#\/?/, '').split('/');
  const screen = OPEN_SCREENS.find((open) => open === name) ?? 'menu';
  return { screen, invitation: screen === 'join' ? cleanCode(code) : '' };
}

/**
 * Keeps the address bar and the browser Back button in step with the current screen.
 * Match screens cannot be deep-linked, and leaving one asks for confirmation first.
 */
export function connectNavigation(): () => void {
  const initial = readAddress();
  useGame.setState(initial);
  const held = seats.ofTab();
  // A reload returns to the online match, unless the address now invites to another room.
  if (held && (!initial.invitation || initial.invitation === held.code)) useOnline.getState().resume(held);
  window.history.replaceState(null, '', hashOf(useGame.getState().screen));

  /** True while the browser's own Back or Forward is being followed, when the address already leads. */
  let following = false;
  const unsubscribe = useGame.subscribe((state, previous) => {
    if (following || state.screen === previous.screen || window.location.hash === hashOf(state.screen)) return;
    // Screens inside a match replace each other, so Back never lands on a stale board.
    const method = MATCH_SCREENS.includes(previous.screen) || previous.screen === 'result' ? 'replaceState' : 'pushState';
    window.history[method](null, '', hashOf(state.screen));
  });

  const onPopState = () => {
    const { screen, promptQuit, quitToMenu } = useGame.getState();
    // Waiting alone in a lobby is no loss, so only a running match asks first.
    if (MATCH_SCREENS.includes(screen) && screen !== 'lobby') {
      window.history.pushState(null, '', hashOf(screen));
      promptQuit(true);
      return;
    }
    const next = readAddress();
    following = true;
    if (screen === 'result' || screen === 'lobby') quitToMenu();
    useGame.setState(next);
    following = false;
    window.history.replaceState(null, '', hashOf(next.screen));
  };
  window.addEventListener('popstate', onPopState);
  return () => {
    unsubscribe();
    window.removeEventListener('popstate', onPopState);
  };
}
