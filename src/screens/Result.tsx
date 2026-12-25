import { motion } from 'framer-motion';
import { Button } from '@/components/ui/Button';
import { FLEET_SIZE, opponentOf, playerStats, toPublicView, type PlayerStats } from '@/engine';
import { useOnline } from '@/online/onlineStore';
import { playerName, useGame } from '@/state/gameStore';

const ROWS: readonly [string, (stats: PlayerStats) => string | number][] = [
  ['Accuracy', (stats) => `${stats.accuracy}%`],
  ['Successful hits', (stats) => stats.hits],
  ['Shots fired', (stats) => stats.shots],
  ['Total turns', (stats) => stats.turns],
  ['Ships destroyed', (stats) => `${stats.shipsDestroyed}/${FLEET_SIZE}`],
  ['Ships afloat', (stats) => `${stats.shipsAfloat}/${FLEET_SIZE}`],
];

export function Result() {
  const view = useGame((state) => state.view);
  const mode = useGame((state) => state.mode);
  const names = useGame((state) => state.names);
  const replay = useGame((state) => state.playAgain);
  const quit = useGame((state) => state.quitToMenu);
  if (!view || view.winner === null) return null;

  // The table leads with the player at this screen. On a shared device that is the winner, who fired last.
  const { viewer, winner, enemy } = view;
  const other = opponentOf(viewer);
  const own = toPublicView(view.own);
  const won = winner === viewer;
  const walkover = won && enemy.remaining.length > 0;
  const sides = [
    { name: playerName({ mode, names }, viewer), stats: playerStats(enemy, own) },
    { name: playerName({ mode, names }, other), stats: playerStats(own, enemy) },
  ];
  const summary = (() => {
    if (!won) return 'Your fleet is lost.';
    if (walkover) return `${names[other]} left the battle. You win.`;
    if (mode === 'single') return 'The enemy fleet is destroyed.';
    return `${mode === 'local' ? `${names[viewer]} wins. ` : ''}${names[other]}'s fleet is destroyed.`;
  })();

  return (
    <motion.main
      className="relative flex min-h-dvh flex-col justify-end gap-5 p-5 sm:gap-6 sm:p-8 lg:flex-row lg:items-end lg:justify-between lg:p-12 portrait:max-lg:pt-[39dvh] short:flex-row short:items-start short:justify-between short:p-5 short:pt-[49dvh]"
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0, transition: { duration: 0.8, delay: 0.9, ease: [0.16, 1, 0.3, 1] } }}
      exit={{ opacity: 0, transition: { duration: 0.2 } }}
    >
      <div className="grid w-full max-w-sm gap-5">
        <p role="status" className="text-2xl leading-snug font-semibold text-balance">{summary}</p>
        {mode === 'online' ? (
          <Rematch rivalName={names[other]} walkover={walkover} />
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <Button variant="primary" className="min-h-13 text-base" onClick={replay}>{won ? 'Play again' : 'Retry'}</Button>
            <Button className="min-h-13 text-base" onClick={quit}>Main menu</Button>
          </div>
        )}
      </div>

      <table className="w-full max-w-lg table-fixed border-separate border-spacing-0 rounded-panel border border-line-strong bg-abyss/80">
        <caption className="sr-only">Match statistics</caption>
        <thead>
          <tr className="text-right text-sm text-mute">
            <th scope="col" className="w-[44%] py-3 pl-5 text-left font-normal">Match statistics</th>
            {sides.map(({ name }, side) => (
              <th key={side} scope="col" className="truncate py-3 pr-5 pl-2 font-normal">{name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ROWS.map(([label, read]) => (
            <tr key={label}>
              <th scope="row" className="border-t border-line py-2.5 pl-5 text-left font-normal">{label}</th>
              {sides.map(({ stats }, side) => (
                <td key={side} className={`data border-t border-line py-2.5 pr-5 pl-2 text-right ${side === 0 ? 'font-semibold text-ink' : 'text-mute'}`}>
                  {read(stats)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </motion.main>
  );
}

/** Another match in the same room starts once both players ask for it. */
function Rematch({ rivalName, walkover }: { rivalName: string; walkover: boolean }) {
  const replay = useGame((state) => state.playAgain);
  const quit = useGame((state) => state.quitToMenu);
  const navigate = useGame((state) => state.navigate);
  const room = useOnline((state) => state.room);
  const link = useOnline((state) => state.link);

  const over = link === 'off' || room?.rival?.state === 'gone';
  const asked = room?.ready ?? false;
  const wanted = room?.rival?.ready ?? false;
  const news = over
    // After a walkover the line above has said so already.
    ? walkover ? '' : `${rivalName} has left.`
    : asked ? `Waiting for ${rivalName} to accept.` : wanted ? `${rivalName} wants a rematch.` : '';
  return (
    <div className="-mt-2 grid gap-3">
      <p role="status" className="min-h-6 truncate text-ink/85">{news}</p>
      <div className="grid grid-cols-2 gap-3">
        {over ? (
          <Button
            variant="primary"
            className="min-h-13 text-base"
            onClick={() => {
              quit();
              navigate('modes');
            }}
          >
            New room
          </Button>
        ) : (
          <Button variant="primary" className="min-h-13 text-base" disabled={asked || link !== 'open'} onClick={replay}>
            {asked ? 'Rematch asked' : 'Rematch'}
          </Button>
        )}
        <Button className="min-h-13 text-base" onClick={quit}>Main menu</Button>
      </div>
    </div>
  );
}
