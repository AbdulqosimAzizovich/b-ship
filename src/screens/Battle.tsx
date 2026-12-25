import { AnimatePresence, motion } from 'framer-motion';
import { Crosshair, LogOut, Settings2, Volume2, VolumeX } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BattleLog } from '@/components/battle/BattleLog';
import { FleetStatus } from '@/components/battle/FleetStatus';
import { RadarPanel } from '@/components/battle/RadarPanel';
import { TurnIndicator, type TurnIndicatorProps, type TurnTone } from '@/components/battle/TurnIndicator';
import { BoardFrame } from '@/components/board/BoardFrame';
import { CellGrid } from '@/components/board/CellGrid';
import { Mark } from '@/components/board/Mark';
import { Reticle } from '@/components/board/Reticle';
import { ShipOnBoard } from '@/components/board/ShipOnBoard';
import { SettingsForm } from '@/components/SettingsForm';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Screen } from '@/components/ui/ScreenShell';
import { audio } from '@/audio/audioEngine';
import {
  FLEET_SIZE, SHIPS, anchorOf, cellLabel, colOf, currentTurn, deducedClear, opponentOf, playerStats, rowOf, shotsByTurn,
  toPublicView, type CellIndex, type MatchView, type ShipClass,
} from '@/engine';
import { BattleFx } from '@/fx/BattleFx';
import { cn } from '@/lib/cn';
import { enemySquadrons, ownSquadrons } from '@/lib/squadrons';
import { useOnline } from '@/online/onlineStore';
import { useGame } from '@/state/gameStore';
import { useSettings } from '@/state/settingsStore';

const CELL_WORDS = { unknown: 'unknown', miss: 'miss', hit: 'hit', sunk: 'sunk' } as const;

/** Runs a shake on a board without re-rendering it. */
function useImpactShake() {
  const ref = useRef<HTMLDivElement>(null);
  const shake = useCallback(() => {
    const element = ref.current;
    if (!element) return;
    element.classList.remove('shake');
    void element.offsetWidth;
    element.classList.add('shake');
  }, []);
  return [ref, shake] as const;
}

export function Battle() {
  const view = useGame((state) => state.view);
  // The match is cleared while this screen fades out after quitting.
  return view ? <BattleView view={view} /> : null;
}

function BattleView({ view }: { view: MatchView }) {
  const strike = useGame((state) => state.strike);
  const phase = useGame((state) => state.phase);
  const mode = useGame((state) => state.mode);
  const names = useGame((state) => state.names);
  const fireAt = useGame((state) => state.fireAt);
  const promptQuit = useGame((state) => state.promptQuit);
  const confirmShots = useSettings((state) => state.confirmShots);
  const muted = useSettings((state) => state.muted);
  const effects = useSettings((state) => state.effects);
  const update = useSettings((state) => state.update);

  const [pointed, setPointed] = useState<CellIndex | null>(null);
  const [selected, setSelected] = useState<CellIndex | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [targetRef, shakeTarget] = useImpactShake();
  const [homeRef, shakeHome] = useImpactShake();

  const { viewer, own: ownBoard, enemy: enemyView, rules } = view;
  const enemy = opponentOf(viewer);
  const ownView = useMemo(() => toPublicView(ownBoard), [ownBoard]);
  const clear = useMemo(() => deducedClear(enemyView, rules), [enemyView, rules]);
  const enemyFleet = useMemo(() => enemySquadrons(enemyView), [enemyView]);
  const ownFleet = useMemo(() => ownSquadrons(ownBoard), [ownBoard]);
  const ownWrecks = useMemo(() => new Set(ownView.sunkShips.map(anchorOf)), [ownView]);
  const ownTurns = useMemo(() => shotsByTurn(enemyView.shots), [enemyView]);
  const enemyTurns = useMemo(() => shotsByTurn(ownView.shots), [ownView]);
  const stats = playerStats(enemyView, ownView);

  const connected = useOnline((state) => state.link === 'open') || mode !== 'online';
  const attacker = strike?.attacker ?? view.turn;
  const myTurn = attacker === viewer;
  const canFire = myTurn && phase === 'aim' && view.winner === null && connected;

  useEffect(() => {
    if (!strike?.outcome || strike.outcome === 'miss') return;
    if (strike.attacker === viewer) shakeTarget();
    else shakeHome();
  }, [strike, viewer, shakeTarget, shakeHome]);

  const activate = (cell: CellIndex) => {
    if (confirmShots && selected !== cell) {
      audio.play('lock');
      setSelected(cell);
      return;
    }
    setSelected(null);
    fireAt(cell);
  };

  const enemyLabel = mode === 'single' ? 'Enemy' : names[enemy];
  const status = ((): TurnIndicatorProps => {
    if (strike?.outcome) {
      const at = cellLabel(strike.cell);
      if (strike.outcome === 'miss') return { text: `${at}: miss`, tone: 'neutral' };
      const tone: TurnTone = myTurn ? 'success' : 'danger';
      if (strike.outcome === 'hit') return { text: `${at}: hit`, tone };
      const ship = (myTurn ? enemyView : ownView).shots.at(-1)?.sunk;
      return { text: ship ? `${SHIPS[ship].name} sunk` : `${at}: sunk`, tone };
    }
    if (strike) {
      const at = cellLabel(strike.cell);
      return myTurn ? { text: `Firing at ${at}`, tone: 'own' } : { text: `Incoming at ${at}`, tone: 'enemy' };
    }
    if (view.winner !== null) {
      return view.winner === viewer ? { text: 'Victory', tone: 'success' } : { text: 'Mission failed', tone: 'danger' };
    }
    // A turn only stays open after a hit, which is worth saying out loud.
    const last = (myTurn ? enemyView : ownView).shots.at(-1);
    const again = last !== undefined && last.outcome !== 'miss';
    if (!myTurn) return { name: enemyLabel, text: again ? 'fires again' : 'is aiming', tone: 'enemy' };
    if (mode === 'local') return { name: `${names[viewer]},`, text: again ? 'fire again' : 'your turn', tone: 'own' };
    return { text: again ? 'Hit! Fire again' : 'Your turn', tone: 'own' };
  })();

  const locked = strike && myTurn ? strike.cell : canFire ? selected : null;
  const hovering = canFire && pointed !== null && enemyView.cells[pointed] === 'unknown' && pointed !== locked ? pointed : null;
  const incoming = strike && !myTurn ? strike.cell : null;
  const focusCell = locked ?? pointed ?? enemyView.shots.at(-1)?.cell ?? null;
  const sunkNow = strike?.outcome === 'sunk' ? (myTurn ? enemyView : ownView).shots.at(-1)?.sunk : undefined;

  return (
    <Screen className="flex flex-col [--home:44vw] [--target:min(100%,calc(100dvh-19rem),46rem)] lg:h-dvh lg:min-h-[38rem] lg:overflow-hidden lg:[--home:min(calc((100dvh-4rem)*0.46),25vw)] lg:[--target:min(calc(100dvh-13.5rem),47vw)] sm:max-lg:portrait:[--home:34vw] sm:max-lg:portrait:[--target:min(100%,calc(100dvh-36.5rem))] short:[--home:24vw] short:[--target:calc(100dvh-8.75rem)]">
      <header className="flex h-14 shrink-0 items-center gap-1 border-b border-line bg-ocean px-3 sm:h-16 sm:gap-3 sm:px-6 short:h-12">
        <p className="display w-40 text-base max-lg:hidden">BATTLESHIP</p>
        <Button variant="ghost" iconOnly className="lg:order-last" aria-label="Leave match" icon={<LogOut className="size-5" />} onClick={() => promptQuit(true)} />
        <TurnIndicator {...status} />
        <div className="flex lg:w-28 lg:justify-end">
          <Button
            variant="ghost"
            iconOnly
            className="max-sm:hidden"
            aria-label={muted ? 'Unmute sound' : 'Mute sound'}
            icon={muted ? <VolumeX className="size-5" /> : <Volume2 className="size-5" />}
            onClick={() => update({ muted: !muted })}
          />
          <Button variant="ghost" iconOnly aria-label="Settings" icon={<Settings2 className="size-5" />} onClick={() => setSettingsOpen(true)} />
        </div>
      </header>

      <div className="mx-auto grid w-full max-w-[110rem] flex-1 grid-cols-1 gap-x-8 gap-y-5 px-3 py-3 sm:px-6 sm:py-5 short:py-2 lg:min-h-0 lg:grid-cols-[auto_minmax(0,1fr)] lg:grid-rows-[auto_minmax(0,1fr)] short:grid-cols-[auto_minmax(0,1fr)]">
        {/* Enemy waters */}
        <section aria-labelledby="enemy-title" className="flex flex-col gap-2 max-lg:items-center lg:row-span-2">
          <div className="flex w-[calc(var(--target)+var(--gutter))] max-w-full items-center justify-between gap-3 self-center pl-[var(--gutter)] sm:min-h-11">
            <h1 id="enemy-title" className="truncate text-lg font-semibold sm:text-xl">
              {mode === 'single' ? 'Enemy waters' : `${names[enemy]}'s waters`}
            </h1>
            {confirmShots && (
              <Button
                variant="primary"
                className="min-h-11 px-4 short:px-3"
                disabled={!canFire || selected === null}
                silent
                icon={<Crosshair aria-hidden className="size-4 short:hidden" />}
                onClick={() => selected !== null && activate(selected)}
              >
                {selected !== null && canFire ? `Fire at ${cellLabel(selected)}` : 'Pick a cell'}
              </Button>
            )}
          </div>
          <div ref={targetRef} className="relative w-[calc(var(--target)+var(--gutter))] max-w-full">
            <BoardFrame chart={40 + enemy} slot="target" active={locked ?? hovering} live={myTurn}>
              <CellGrid
                label={`${enemyLabel} waters, choose a target`}
                describe={(cell) => (clear.has(cell) ? 'clear water next to a wreck' : CELL_WORDS[enemyView.cells[cell]!])}
                states={enemyView.cells}
                dimmed={clear}
                isEnabled={(cell) => canFire && enemyView.cells[cell] === 'unknown'}
                onActivate={activate}
                onPoint={setPointed}
              />
              {enemyView.sunkShips.map((placement) => (
                <ShipOnBoard key={anchorOf(placement)} placement={placement} tone="wreck" className="pointer-events-none opacity-75 mix-blend-screen" />
              ))}
              {hovering !== null && <Reticle cell={hovering} tone="hover" />}
              {locked !== null && <Reticle cell={locked} tone="locked" />}
              <SunkBanner ship={myTurn ? sunkNow : undefined} own={false} />
            </BoardFrame>
          </div>
          <div className="w-[calc(var(--target)+var(--gutter))] max-w-full self-center pl-[var(--gutter)] short:hidden">
            <FleetStatus label={`${enemyLabel} fleet`} squadrons={enemyFleet} layout="strip" />
          </div>
        </section>

        {/* Own waters */}
        <section aria-labelledby="home-title" className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 sm:gap-x-6 sm:max-lg:portrait:mx-auto sm:max-lg:portrait:w-[calc(var(--target)+var(--gutter))]">
          <h2 id="home-title" className="col-span-2 flex items-center pl-[var(--gutter)] text-lg font-semibold sm:min-h-11 sm:text-xl">
            Your waters
          </h2>
          <div ref={homeRef} className="relative w-[calc(var(--home)+var(--gutter))]">
            <BoardFrame chart={40 + viewer} slot="home" active={incoming} live={!myTurn}>
              {ownBoard.placements.map((placement) => (
                <ShipOnBoard key={anchorOf(placement)} placement={placement} tone={ownWrecks.has(anchorOf(placement)) ? 'wreck' : 'own'} />
              ))}
              {ownView.shots.map(({ cell }) => (
                <div
                  key={cell}
                  className="absolute size-1/10"
                  style={{ left: `${colOf(cell) * 10}%`, top: `${rowOf(cell) * 10}%` }}
                >
                  <Mark state={ownView.cells[cell]!} />
                </div>
              ))}
              {incoming !== null && <Reticle cell={incoming} tone="incoming" />}
              <SunkBanner ship={myTurn ? undefined : sunkNow} own />
            </BoardFrame>
          </div>
          <div className="min-w-0 self-center pt-[var(--gutter)] sm:max-w-[calc(var(--home)*0.72)]">
            <FleetStatus label="Your fleet" squadrons={ownFleet} layout="list" />
          </div>
        </section>

        {/* Intelligence */}
        <div className="grid min-h-0 gap-3 sm:gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:grid-rows-[auto_minmax(0,1fr)] short:col-span-2">
          <dl className="panel grid grid-cols-4 divide-x divide-line py-3 text-center lg:col-span-2">
            {[
              ['Turn', currentTurn(view)],
              ['Hits', stats.hits],
              ['Accuracy', `${stats.accuracy}%`],
              ['Sunk', `${stats.shipsDestroyed}/${FLEET_SIZE}`],
            ].map(([label, value]) => (
              <div key={label} className="flex flex-col-reverse">
                <dt className="text-[0.8125rem] text-mute">{label}</dt>
                <dd className="data text-lg leading-tight font-medium">{value}</dd>
              </div>
            ))}
          </dl>
          <RadarPanel view={enemyView} cell={focusCell} />
          <BattleLog own={ownTurns} incoming={enemyTurns} ownName={mode === 'single' ? 'You' : names[viewer]} enemyName={enemyLabel} />
        </div>
      </div>

      {effects === 'full' && <BattleFx />}
      <Dialog open={settingsOpen} title="Settings" onClose={() => setSettingsOpen(false)}>
        <SettingsForm />
        <Button variant="primary" className="mt-6 w-full" onClick={() => setSettingsOpen(false)}>Back to battle</Button>
      </Dialog>
    </Screen>
  );
}

function SunkBanner({ ship, own }: { ship: ShipClass | undefined; own: boolean }) {
  return (
    <AnimatePresence>
      {ship && (
        <motion.div
          aria-hidden
          className={cn(
            'pointer-events-none absolute inset-x-0 top-1/2 z-20 -mt-[9%] flex h-[18%] items-center justify-center font-sans',
            own ? 'bg-danger/90 text-abyss' : 'bg-cyan/92 text-abyss',
          )}
          initial={{ clipPath: 'inset(0% 50% 0% 50%)' }}
          animate={{ clipPath: 'inset(0% 0% 0% 0%)', transition: { duration: 0.42, delay: 0.45, ease: [0.16, 1, 0.3, 1] } }}
          exit={{ clipPath: 'inset(50% 0% 50% 0%)' }}
          transition={{ duration: 0.42, ease: [0.16, 1, 0.3, 1] }}
        >
          <span className={cn('display uppercase', own ? 'text-[clamp(0.8rem,1.9vw,1.75rem)]' : 'text-[clamp(1.25rem,3.4vw,3rem)]')}>
            {SHIPS[ship].name} sunk
          </span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
