import { memo, useCallback } from 'react';
import { BOARD_SIZE, cellLabel, colOf, rowOf, type CellIndex, type PublicBoardView } from '@/engine';

const CENTRE = (BOARD_SIZE - 1) / 2;
const SWEEP_SECONDS = 5;
/** Distance from the chart centre to a corner cell, which sits on the scope's edge. */
const MAX_RANGE = Math.hypot(CENTRE, CENTRE);

/** Bearing in degrees clockwise from north, range in cells, both from the chart centre. */
function plot(cell: CellIndex) {
  const dx = colOf(cell) - CENTRE;
  const dy = rowOf(cell) - CENTRE;
  return { bearing: ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360, range: Math.hypot(dx, dy), dx, dy };
}

/** Pins an animation to the document clock so every blip agrees with the beam. */
const syncToClock = (element: HTMLElement | null) => {
  element?.getAnimations().forEach((animation) => {
    animation.startTime = 0;
  });
};

const STATUS = { unknown: 'Unknown', miss: 'Miss', hit: 'Hit', sunk: 'Wreck', closed: 'Closed' } as const;

interface RadarPanelProps {
  view: PublicBoardView;
  /** Cell being considered, or the last one attacked. */
  cell: CellIndex | null;
}

/** Shots fired so far on a circular scope, with a readout for the cell in focus. */
export const RadarPanel = memo(function RadarPanel({ view, cell }: RadarPanelProps) {
  const syncRef = useCallback(syncToClock, []);
  const target = cell === null ? null : plot(cell);
  const at = ({ dx, dy }: { dx: number; dy: number }) => ({
    left: `${50 + (dx / MAX_RANGE) * 47}%`,
    top: `${50 + (dy / MAX_RANGE) * 47}%`,
  });
  return (
    <section aria-label="Radar" className="panel @container flex min-w-0 items-center overflow-hidden p-4 lg:py-2">
      <div className="flex w-full items-center gap-4 @max-[17rem]:flex-col @max-[17rem]:gap-3">
      <div aria-hidden className="relative aspect-square w-[clamp(7rem,44%,13rem)] lg:w-[min(44%,19dvh)] @max-[17rem]:w-[min(70%,17dvh)] shrink-0 overflow-hidden rounded-full border border-line-strong bg-abyss">
        <svg viewBox="0 0 100 100" className="absolute inset-0 size-full text-ice" fill="none" stroke="currentColor" strokeWidth="0.5">
          <path opacity="0.22" d="M50 2V98M2 50H98" />
          <circle opacity="0.22" cx="50" cy="50" r="16" />
          <circle opacity="0.22" cx="50" cy="50" r="32" />
        </svg>
        <div ref={syncRef} className="radar-sweep absolute inset-0 rounded-full" />
        {view.shots.map((shot) => {
          const point = plot(shot.cell);
          const state = view.cells[shot.cell];
          return (
            <span
              key={shot.cell}
              ref={syncRef}
              className={`radar-blip absolute rounded-full ${state === 'miss' ? 'size-1 bg-ice/70' : 'size-2 bg-danger'}`}
              style={{ ...at(point), animationDelay: `${(point.bearing / 360 - 1) * SWEEP_SECONDS}s` }}
            />
          );
        })}
        {target && <span className="absolute size-3 -translate-1/2 border border-cyan" style={at(target)} />}
      </div>
      <dl className="data grid min-w-0 flex-1 grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[0.8125rem] @max-[17rem]:grid-cols-[auto_auto_auto_auto] @max-[17rem]:gap-x-2 @max-[17rem]:text-xs">
        <dt className="text-mute">Cell</dt>
        <dd className="text-cyan">{cell === null ? '--' : cellLabel(cell)}</dd>
        <dt className="text-mute">Bearing</dt>
        <dd>{target ? `${String(Math.round(target.bearing) % 360).padStart(3, '0')}°` : '--'}</dd>
        <dt className="text-mute">Range</dt>
        <dd>{target ? target.range.toFixed(1) : '--'}</dd>
        <dt className="text-mute">Status</dt>
        <dd>{cell === null ? '--' : STATUS[view.cells[cell]!]}</dd>
      </dl>
      </div>
    </section>
  );
});
