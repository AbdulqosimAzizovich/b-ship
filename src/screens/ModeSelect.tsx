import { AnimatePresence, motion } from 'framer-motion';
import { Globe, Monitor, Users } from 'lucide-react';
import { FleetPicker } from '@/components/fleet/FleetPicker';
import { OnlineSetup } from '@/components/online/OnlineSetup';
import { TargetingPreview } from '@/components/TargetingPreview';
import { Button } from '@/components/ui/Button';
import { PageShell } from '@/components/ui/ScreenShell';
import { Segmented } from '@/components/ui/Segmented';
import { TextField } from '@/components/ui/TextField';
import { audio } from '@/audio/audioEngine';
import type { Difficulty, PlayerIndex } from '@/engine';
import { cn } from '@/lib/cn';
import { NAME_LIMIT } from '@/online/protocol';
import { useGame, type GameMode } from '@/state/gameStore';
import { useSettings } from '@/state/settingsStore';

const MODES = [
  { id: 'single', title: 'Single Player', text: 'Hunt an AI fleet at three levels of skill.', Icon: Monitor },
  { id: 'local', title: 'Local Multiplayer', text: 'Two commanders share one device and pass it between turns.', Icon: Users },
  { id: 'online', title: 'Online Multiplayer', text: 'Two commanders, each on their own computer.', Icon: Globe },
] as const satisfies readonly { id: GameMode; title: string; text: string; Icon: unknown }[];

const DIFFICULTIES: Record<Difficulty, string> = {
  easy: 'Fires at random and forgets its hits. A calm first patrol.',
  medium: 'Searches at random, then works around any ship it hits.',
  hard: 'Calculates where your surviving ships can still fit and fires at the likeliest cell.',
};

/* Every setup reads the same way: the opponent on the left, the fleet and the way out to sea on the right. */

function SingleSetup() {
  const { difficulty, setDifficulty, startDeployment } = useGame();
  const fleet = useSettings((state) => state.fleet);
  return (
    <div className="setup">
      <div className="grid grid-cols-[1fr_9rem] content-start gap-x-5 gap-y-4 sm:grid-cols-[1fr_minmax(0,13rem)] sm:grid-rows-[auto_1fr] sm:gap-x-7">
        <div className="grid gap-4 max-sm:col-span-2">
          <h2 className="text-lg font-semibold">Enemy skill</h2>
          <Segmented
            label="Difficulty"
            value={difficulty}
            options={[{ value: 'easy', label: 'Easy' }, { value: 'medium', label: 'Medium' }, { value: 'hard', label: 'Hard' }]}
            onChange={setDifficulty}
          />
        </div>
        <p className="text-ink/85">{DIFFICULTIES[difficulty]}</p>
        <div className="sm:col-start-2 sm:row-span-2 sm:row-start-1">
          <TargetingPreview difficulty={difficulty} fleet={fleet} />
        </div>
      </div>
      <div className="grid content-start gap-5">
        <FleetPicker />
        <Button variant="primary" className="min-h-13 text-base" onClick={startDeployment}>Deploy fleet</Button>
      </div>
    </div>
  );
}

function LocalSetup() {
  const { names, setName, startDeployment } = useGame();
  return (
    <form
      className="setup"
      onSubmit={(event) => {
        event.preventDefault();
        startDeployment();
      }}
    >
      <div className="grid content-start gap-5">
        <h2 className="text-lg font-semibold">Commanders</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          {([0, 1] as const satisfies readonly PlayerIndex[]).map((player) => (
            <TextField
              key={player}
              label={player === 0 ? 'First to fire' : 'Second to fire'}
              value={names[player]}
              maxLength={NAME_LIMIT}
              placeholder={`Player ${player + 1}`}
              onChange={(event) => setName(player, event.target.value)}
            />
          ))}
        </div>
        <p className="max-w-[60ch] text-ink/85">
          Each commander places ships in private. Between turns a cover screen hides both boards until the next player is ready.
        </p>
      </div>
      <div className="grid content-start gap-5">
        <FleetPicker />
        <Button type="submit" variant="primary" className="min-h-13 text-base">Deploy fleets</Button>
      </div>
    </form>
  );
}

const SETUPS = { single: SingleSetup, local: LocalSetup, online: OnlineSetup } as const;

export function ModeSelect() {
  const mode = useGame((state) => state.mode);
  const chooseMode = useGame((state) => state.chooseMode);
  const Setup = SETUPS[mode];
  return (
    <PageShell title="Choose your battle" className="grid gap-4">
      <div role="radiogroup" aria-label="Game mode" className="grid gap-3 lg:grid-cols-3 short:grid-cols-3">
        {MODES.map(({ id, title, text, Icon }) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={mode === id}
            onClick={() => {
              audio.play('click');
              chooseMode(id);
            }}
            className={cn(
              'panel flex items-start gap-4 p-5 text-left transition-colors max-sm:px-4 max-sm:py-3.5',
              mode === id ? 'border-cyan bg-tactical' : 'hover:border-line-strong',
            )}
          >
            <Icon aria-hidden className={cn('mt-0.5 size-6 shrink-0 sm:mt-1', mode === id ? 'text-cyan' : 'text-mute')} />
            <span>
              <span className="block text-xl font-semibold">{title}</span>
              <span className={cn('mt-0.5 block leading-snug text-pretty', mode === id ? 'text-ink/85' : 'text-mute max-sm:hidden')}>{text}</span>
            </span>
          </button>
        ))}
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.section
          key={mode}
          aria-label="Match setup"
          className="panel p-5 sm:p-7"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, transition: { duration: 0.1 } }}
          transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
        >
          <Setup />
        </motion.section>
      </AnimatePresence>
    </PageShell>
  );
}
