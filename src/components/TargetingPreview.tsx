import { useMemo } from 'react';
import {
  createBoard, resolveAttack, targetWeights, toPublicView, type Difficulty, type FleetKind, type MatchRules,
  type Placement, type PublicBoardView,
} from '@/engine';
import { ChartWater } from './board/ChartWater';
import { Mark } from './board/Mark';

/* A staged position: open water probed, a destroyer sunk, a battleship hit twice. */
const SHOTS = [33, 17, 27, 71, 75, 55, 56, 40];
const SHARED: readonly Placement[] = [
  { ship: 'battleship', row: 5, col: 4, orientation: 'horizontal' },
  { ship: 'destroyer', row: 1, col: 7, orientation: 'vertical' },
  { ship: 'cruiser', row: 2, col: 1, orientation: 'horizontal' },
  { ship: 'submarine', row: 7, col: 0, orientation: 'vertical' },
];
const STAGED: Readonly<Record<FleetKind, readonly Placement[]>> = {
  patrol: [
    ...SHARED,
    { ship: 'destroyer', row: 0, col: 3, orientation: 'horizontal' },
    { ship: 'destroyer', row: 9, col: 4, orientation: 'horizontal' },
    { ship: 'patrol', row: 0, col: 0, orientation: 'horizontal' },
    { ship: 'patrol', row: 4, col: 1, orientation: 'horizontal' },
    { ship: 'patrol', row: 7, col: 3, orientation: 'horizontal' },
    { ship: 'patrol', row: 8, col: 8, orientation: 'horizontal' },
  ],
  carrier: [
    ...SHARED,
    { ship: 'carrier', row: 9, col: 4, orientation: 'horizontal' },
    { ship: 'battleship', row: 2, col: 9, orientation: 'vertical' },
    { ship: 'cruiser', row: 0, col: 3, orientation: 'horizontal' },
    { ship: 'destroyer', row: 4, col: 1, orientation: 'horizontal' },
    { ship: 'destroyer', row: 7, col: 2, orientation: 'vertical' },
    { ship: 'destroyer', row: 7, col: 8, orientation: 'horizontal' },
  ],
};
const rulesOf = (fleet: FleetKind): MatchRules => ({ fleet, noTouching: true });
const stage = (kind: FleetKind) =>
  toPublicView(SHOTS.reduce((board, cell) => resolveAttack(board, cell, rulesOf(kind)).board, createBoard(STAGED[kind])), rulesOf(kind));
const VIEWS: Readonly<Record<FleetKind, PublicBoardView>> = { patrol: stage('patrol'), carrier: stage('carrier') };

/** Live output of the targeting engine: brighter cells are likelier next shots. */
export function TargetingPreview({ difficulty, fleet }: { difficulty: Difficulty; fleet: FleetKind }) {
  const view = VIEWS[fleet];
  const shares = useMemo(() => {
    const weights = targetWeights(view, difficulty, rulesOf(fleet));
    const peak = Math.max(...weights);
    return weights.map((weight) => weight / peak);
  }, [difficulty, fleet, view]);
  const uniform = difficulty === 'easy';
  return (
    <figure>
      <div className="relative aspect-square overflow-hidden rounded-control border border-line">
        <ChartWater seed={5} />
        <div className="absolute inset-0 grid grid-cols-10 grid-rows-10 gap-px">
          {shares.map((share, cell) => (
            <span key={cell} className="relative">
              <span
                className="absolute inset-0 bg-cyan transition-opacity duration-500"
                style={{ opacity: uniform ? share * 0.22 : share * 0.85 }}
              />
              <Mark state={view.cells[cell]!} />
            </span>
          ))}
        </div>
      </div>
      <figcaption className="mt-2 text-sm text-mute">Where this opponent would fire next. Brighter is likelier.</figcaption>
    </figure>
  );
}
