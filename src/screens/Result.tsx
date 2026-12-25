import { motion } from 'framer-motion';
import { BoardFrame } from '@/components/board/BoardFrame';
import { OpenWaters } from '@/components/board/OpenWaters';
import { Button } from '@/components/ui/Button';
import {
  FLEET_SIZE, SHIPS, anchorOf, cellLabel, opponentOf, playerStats, shipCells, toPublicView, type MatchRules,
  type Placement, type PlayerStats, type PublicBoardView,
} from '@/engine';
import { cn } from '@/lib/cn';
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

/** The two ways on, side by side where there is room. */
const CHOICES = 'grid gap-3 @3xs:grid-cols-2';

export function Result() {
  const view = useGame((state) => state.view);
  const mode = useGame((state) => state.mode);
  const names = useGame((state) => state.names);
  const replay = useGame((state) => state.playAgain);
  const quit = useGame((state) => state.quitToMenu);
  if (!view || view.winner === null) return null;

  // The table leads with the player at this screen. On a shared device that is the winner, who fired last.
  const { viewer, winner, enemy, rules, winningFleet } = view;
  const other = opponentOf(viewer);
  const own = toPublicView(view.own, rules);
  const won = winner === viewer;
  const walkover = won && enemy.remaining.length > 0;
  // Only the loser has something left to learn. On a shared device they look at this screen too.
  const debriefing = !won || mode === 'local';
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
      <div className={cn('@container grid w-full max-w-sm gap-5', debriefing && 'lg:max-xl:max-w-52')}>
        <p role="status" className="text-2xl leading-snug font-semibold text-balance">{summary}</p>
        {mode === 'online' ? (
          <Rematch rivalName={names[other]} walkover={walkover} />
        ) : (
          <div className={CHOICES}>
            <Button variant="primary" className="min-h-13 text-base" onClick={replay}>{won ? 'Play again' : 'Retry'}</Button>
            <Button className="min-h-13 text-base" onClick={quit}>Main menu</Button>
          </div>
        )}
      </div>

      <div className={cn('@container w-full', debriefing ? 'lg:max-w-[48rem]' : 'max-w-lg')}>
        <div className="grid grid-cols-[minmax(0,1fr)] rounded-panel border border-line-strong bg-abyss/80 @2xl:grid-cols-[auto_minmax(0,1fr)]">
          {debriefing && (
            <WinningFleet
              title={mode === 'single' ? 'Enemy fleet' : `${names[winner]}'s fleet`}
              chart={40 + winner}
              ships={winningFleet}
              view={won ? own : enemy}
              rules={rules}
            />
          )}
          <table
            className={cn(
              'size-full table-fixed border-separate border-spacing-0 border-line',
              debriefing ? 'border-t @2xl:border-t-0 @2xl:border-l' : 'col-span-full',
            )}
          >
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
        </div>
      </div>
    </motion.main>
  );
}

interface WinningFleetProps {
  title: string;
  /** The sea chart these waters had during the battle. */
  chart: number;
  ships: readonly Placement[];
  view: PublicBoardView;
  rules: MatchRules;
}

/** The winner's waters laid open, with the ships the loser sank and those they never found. */
function WinningFleet({ title, chart, ships, view, rules }: WinningFleetProps) {
  const sunk = new Set(view.sunkShips.map(anchorOf));
  return (
    // Beside the table it takes the sea below the ship, and on a low screen all of it below the horizon.
    <figure className="mx-auto w-[clamp(16rem,min(56dvh-6rem,max(19rem,44dvh-5rem)),48cqw)] pr-5 pb-4 pl-3 @max-2xl:w-[min(100%,26rem)] @max-2xl:short:w-[min(100%,85dvh)]">
      <figcaption className="truncate py-3 pl-[var(--gutter)] text-sm text-mute">{title}</figcaption>
      <BoardFrame chart={chart}>
        <OpenWaters ships={ships} view={view} rules={rules} surfacing />
      </BoardFrame>
      <ul className="sr-only">
        {ships.map((placement) => {
          const cells = shipCells(placement);
          const [from, to] = [cells[0]!, cells.at(-1)!].map(cellLabel);
          return (
            <li key={anchorOf(placement)}>
              {`${SHIPS[placement.ship].name}, ${from === to ? from : `${from} to ${to}`}, ${sunk.has(anchorOf(placement)) ? 'sunk' : 'afloat'}`}
            </li>
          );
        })}
      </ul>
    </figure>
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
      <div className={CHOICES}>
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
