import { AnimatePresence, MotionConfig } from 'framer-motion';
import { useEffect, type ComponentType } from 'react';
import { audio } from '@/audio/audioEngine';
import { useAudio } from '@/audio/useAudio';
import { OnlineNotice } from '@/components/online/OnlineNotice';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { opponentOf } from '@/engine';
import { Backdrop, type HorizonTitle } from '@/scene/Backdrop';
import { useTabTitle } from '@/online/useTabTitle';
import { Battle } from '@/screens/Battle';
import { Deployment } from '@/screens/deployment/Deployment';
import { Handoff } from '@/screens/Handoff';
import { HowToPlay } from '@/screens/HowToPlay';
import { Join } from '@/screens/Join';
import { Lobby } from '@/screens/Lobby';
import { MainMenu } from '@/screens/MainMenu';
import { ModeSelect } from '@/screens/ModeSelect';
import { Result } from '@/screens/Result';
import { SettingsScreen } from '@/screens/SettingsScreen';
import { useGame, type Screen } from '@/state/gameStore';
import { useSettings } from '@/state/settingsStore';
import type { Mood } from '@/weather/weather';
import { weatherClock } from '@/weather/weatherClock';

const SCREENS: Record<Screen, ComponentType> = {
  menu: MainMenu,
  modes: ModeSelect,
  join: Join,
  lobby: Lobby,
  'how-to-play': HowToPlay,
  settings: SettingsScreen,
  deploy: Deployment,
  handoff: Handoff,
  battle: Battle,
  result: Result,
};

/** Screens with the sea behind them. During play it rests, so the boards get the whole GPU. */
const SCENE_SCREENS: readonly Screen[] = ['menu', 'modes', 'join', 'lobby', 'how-to-play', 'settings', 'result'];

const TITLES: Record<Mood, HorizonTitle> = {
  cycle: { text: 'BATTLESHIP', stacked: ['BATTLE', 'SHIP'] },
  victory: { text: 'VICTORY', stacked: ['VICTORY'] },
  defeat: { text: 'MISSION FAILED', stacked: ['MISSION', 'FAILED'] },
};

function useMood(): Mood {
  return useGame(({ screen, view }) => {
    if (screen !== 'result' || !view) return 'cycle';
    return view.winner === view.viewer ? 'victory' : 'defeat';
  });
}

function QuitDialog() {
  const open = useGame((state) => state.quitPrompt);
  const promptQuit = useGame((state) => state.promptQuit);
  const quitToMenu = useGame((state) => state.quitToMenu);
  const forfeit = useGame((state) => state.mode === 'online' && state.screen === 'battle' && state.names[opponentOf(state.viewer)]);
  return (
    <Dialog open={open} title="Leave this match?" onClose={() => promptQuit(false)}>
      <p className="text-ink/85">
        {forfeit ? `${forfeit} wins if you leave now.` : 'The match ends now and its progress is lost.'}
      </p>
      <div className="mt-6 flex flex-wrap justify-end gap-3">
        <Button onClick={() => promptQuit(false)}>Keep playing</Button>
        <Button variant="danger" onClick={quitToMenu}>Leave match</Button>
      </div>
    </Dialog>
  );
}

export function App() {
  const screen = useGame((state) => state.screen);
  const deploying = useGame((state) => state.deploying);
  const effects = useSettings((state) => state.effects);
  const mood = useMood();
  useAudio();
  useTabTitle();

  useEffect(() => {
    document.documentElement.dataset.effects = effects;
  }, [effects]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [screen]);
  // Sky, sea and sound all follow the clock, so the outcome of a match changes the weather for all three.
  useEffect(() => {
    weatherClock.mood = mood;
  }, [mood]);

  const atSea = SCENE_SCREENS.includes(screen);
  useEffect(() => audio.setInside(!atSea), [atSea]);

  const Current = SCREENS[screen];
  const titled = screen === 'menu' || screen === 'result';
  return (
    <MotionConfig reducedMotion={effects === 'reduced' ? 'always' : 'never'}>
      <Backdrop mood={mood} title={titled ? TITLES[mood] : null} dimmed={!titled} hidden={!atSea} />
      <AnimatePresence mode="wait">
        <Current key={screen === 'deploy' ? `deploy-${deploying}` : screen} />
      </AnimatePresence>
      <QuitDialog />
      <OnlineNotice />
    </MotionConfig>
  );
}
