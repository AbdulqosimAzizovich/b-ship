import { Dices, RotateCcw, RotateCw, X } from 'lucide-react';
import type { CSSProperties } from 'react';
import { BoardFrame } from '@/components/board/BoardFrame';
import { CellGrid } from '@/components/board/CellGrid';
import { ShipOnBoard } from '@/components/board/ShipOnBoard';
import { ShipSilhouette } from '@/components/board/ShipSilhouette';
import { rowSpan } from '@/components/fleet/SisterShips';
import { RivalStatus } from '@/components/online/RivalStatus';
import { Button } from '@/components/ui/Button';
import { Screen } from '@/components/ui/ScreenShell';
import {
  BOARD_SIZE, FLEETS, FLEET_SIZE, SHIPS, anchorOf, countOf, inBounds, isFleetReady, shipAt, toIndex, type FleetKind,
  type Placement,
} from '@/engine';
import { cn } from '@/lib/cn';
import { useOnline } from '@/online/onlineStore';
import { useGame } from '@/state/gameStore';
import { DockCard } from './DockCard';
import { explain, useDeployment, type HeldShip, type Preview } from './useDeployment';

/** Highlights the footprint of a ship, clipped to the chart. */
function Footprint({ preview: { placement, check } }: { preview: Preview }) {
  const horizontal = placement.orientation === 'horizontal';
  const cells = Array.from({ length: SHIPS[placement.ship].length }, (_, i) => ({
    row: placement.row + (horizontal ? 0 : i),
    col: placement.col + (horizontal ? i : 0),
  })).filter(({ row, col }) => inBounds(row, col));
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      {cells.map(({ row, col }) => (
        <span
          key={`${row}-${col}`}
          className={cn('absolute size-1/10 border', check.valid ? 'border-success bg-success/30' : 'border-danger bg-danger/35')}
          style={{ left: `${(col / BOARD_SIZE) * 100}%`, top: `${(row / BOARD_SIZE) * 100}%` }}
        />
      ))}
    </div>
  );
}

/** "Place a Destroyer (2 left)", or what else to do next. */
function hintFor(held: HeldShip | null, fleet: readonly Placement[], kind: FleetKind): string {
  if (fleet.length === FLEET_SIZE) return 'Fleet ready. Adjust any ship, or confirm.';
  if (!held) return 'Select a ship to place.';
  const { name } = SHIPS[held.ship];
  if (held.from) return `${name} selected. Pick a new cell, or rotate it.`;
  const count = FLEETS[kind].find(({ ship }) => ship === held.ship)?.count ?? 1;
  const left = count - countOf(fleet, held.ship);
  const which = count === 1 ? `the ${name}` : left === 1 ? `the last ${name}` : `a ${name} (${left} left)`;
  return `Place ${which}: drag it onto the chart or pick a cell.`;
}

export function Deployment() {
  const mode = useGame((state) => state.mode);
  const deploying = useGame((state) => state.deploying);
  const name = useGame((state) => state.names[state.deploying]);
  const rules = useGame((state) => state.rules);
  const confirm = useGame((state) => state.confirmDeployment);
  const promptQuit = useGame((state) => state.promptQuit);
  const online = mode === 'online';
  /** Online, a confirmed fleet has sailed and waits for the opponent's. That stays true while this screen gives way to the battle. */
  const waiting = useOnline(({ room }) => room !== null && (room.ready || room.stage === 'battle')) && online;
  const connected = useOnline((state) => state.link === 'open') || !online;
  const {
    fleet, held, setHeld, orientation, drag, preview, refusal, fieldRef, carriedRef,
    setPointed, beginPress, rotate, placeAt, choose, randomize, reset,
  } = useDeployment(waiting);

  const ready = isFleetReady(fleet, rules);
  const blocked = preview !== null && !preview.check.valid;
  const tone = blocked ? 'invalid' : 'valid';
  const active = preview && inBounds(preview.placement.row, preview.placement.col)
    ? toIndex(preview.placement.row, preview.placement.col)
    : null;
  const failed = blocked || (preview === null && refusal !== null);
  const message = waiting
    ? 'Your fleet is in position.'
    : blocked ? explain(preview.check) : failed ? refusal!.text : hintFor(held, fleet, rules.fleet);

  return (
    <Screen className="mx-auto grid max-w-7xl content-start gap-x-12 gap-y-4 px-4 py-4 [--board:min(100%,calc(100dvh-6.5rem))] sm:px-8 sm:py-8 lg:grid-cols-[minmax(0,1fr)_24rem] short:grid-cols-[auto_minmax(0,1fr)] short:gap-x-6 short:py-3 short:[--board:calc(100dvh-3rem)]">
      <header className="flex items-center justify-between gap-4 lg:col-start-2 short:col-start-2">
        <h1 className="text-2xl font-semibold sm:text-3xl short:text-xl">
          {mode === 'local' ? `${name}, deploy your fleet` : 'Deploy your fleet'}
        </h1>
        <Button variant="ghost" iconOnly aria-label="Leave match" icon={<X className="size-5" />} onClick={() => promptQuit(true)} />
      </header>

      <div className="flex justify-center lg:col-start-1 lg:row-span-2 lg:row-start-1 short:col-start-1 short:row-span-2 short:row-start-1">
        <BoardFrame chart={20 + deploying} fieldRef={fieldRef} active={active} className="w-[var(--board)] max-lg:max-w-[36rem] short:max-w-none">
          <CellGrid
            label="Your waters"
            describe={(cell) => {
              const there = shipAt(fleet, cell);
              return there ? SHIPS[there.ship].name : '';
            }}
            isEnabled={(cell) => !waiting && (held !== null || shipAt(fleet, cell) !== undefined)}
            onActivate={placeAt}
            onPoint={setPointed}
          />
          {fleet.map((placement) => {
            const selected = held?.from === placement && !waiting;
            return (
              <ShipOnBoard
                key={`${placement.ship}-${anchorOf(placement)}`}
                placement={placement}
                className={cn(
                  'touch-none rounded-[2px] outline-offset-[-1px] transition-opacity',
                  waiting ? 'cursor-default' : 'cursor-grab',
                  drag?.from === placement && 'opacity-25',
                  selected && !drag ? 'outline-1 outline-cyan bg-cyan/12' : !waiting && 'hover:bg-ice/8',
                )}
                onPointerDown={(event) => beginPress(event, placement.ship, placement)}
                onClick={() => !waiting && (selected ? rotate() : setHeld({ ship: placement.ship, from: placement }))}
                title={waiting ? SHIPS[placement.ship].name : `${SHIPS[placement.ship].name}: drag to move, click again to rotate`}
              />
            );
          })}
          {preview && <Footprint preview={preview} />}
          {preview && !drag && (
            <ShipOnBoard placement={preview.placement} tone={tone} className="pointer-events-none opacity-80" />
          )}
        </BoardFrame>
      </div>

      <div className="flex flex-col gap-4 max-lg:mx-auto max-lg:w-full max-lg:max-w-[36rem] lg:col-start-2 short:col-start-2 short:max-w-none short:gap-3">
        <p
          key={failed ? `refused-${refusal?.id ?? 0}` : 'hint'}
          role="status"
          className={cn('min-h-6 text-[0.9375rem] lg:min-h-12 max-sm:min-h-12', failed ? 'text-[#ff8f9b]' : 'text-ink/85', failed && !preview && 'shake')}
        >
          {message}
        </p>

        <ul
          aria-label={`Fleet, ${fleet.length} of ${FLEET_SIZE} ships placed`}
          className="grid gap-1.5 max-lg:grid-cols-2 short:grid-cols-3"
          style={{ '--longest': Math.max(...FLEETS[rules.fleet].map(({ ship, count }) => rowSpan(ship, count))) } as CSSProperties}
        >
          {FLEETS[rules.fleet].map((squadron, index) => (
            <li key={squadron.ship} className={cn(index === 0 && 'max-lg:col-span-2 short:col-span-1')}>
              <DockCard
                squadron={squadron}
                placed={countOf(fleet, squadron.ship)}
                current={!waiting && held?.ship === squadron.ship}
                disabled={waiting}
                onChoose={choose}
                onPress={beginPress}
              />
            </li>
          ))}
        </ul>

        <div className="grid grid-cols-3 gap-2">
          <Button silent className="px-2" disabled={waiting} onClick={rotate} icon={<RotateCw aria-hidden className={cn('size-4 transition-transform duration-300', orientation === 'vertical' && 'rotate-90')} />}>
            Rotate
          </Button>
          <Button silent className="px-2" disabled={waiting} onClick={randomize} icon={<Dices aria-hidden className="size-4" />}>Random</Button>
          <Button className="px-2" disabled={waiting || fleet.length === 0} onClick={reset} icon={<RotateCcw aria-hidden className="size-4" />}>Reset</Button>
        </div>
        <Button variant="primary" className="min-h-13 text-base" disabled={!ready || waiting || !connected} onClick={confirm}>
          {waiting ? 'Fleet deployed' : ready ? 'Confirm deployment' : `${fleet.length} of ${FLEET_SIZE} ships placed`}
        </Button>
        {online && <RivalStatus />}
      </div>

      {drag && (
        <div
          ref={carriedRef}
          aria-hidden
          className="pointer-events-none fixed top-0 left-0 z-50 drop-shadow-[0_14px_12px_rgb(0_0_0/0.55)] will-change-transform"
          style={{
            width: drag.cell * (drag.orientation === 'horizontal' ? SHIPS[drag.ship].length : 1),
            height: drag.cell * (drag.orientation === 'horizontal' ? 1 : SHIPS[drag.ship].length),
          }}
        >
          <ShipSilhouette ship={drag.ship} orientation={drag.orientation} tone={preview ? tone : 'own'} className="size-full" />
        </div>
      )}
    </Screen>
  );
}
