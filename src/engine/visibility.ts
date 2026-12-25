import { shipAt, shipCells } from './board';
import { CELL_COUNT, SHIP_LIST } from './constants';
import { surroundingCells } from './coords';
import type { Board, CellIndex, MatchRules, Placement, PublicBoardView, PublicCell } from './types';

/**
 * Projects a board down to what the opponent has legitimately learned.
 * This is the only bridge between hidden and public information: the enemy
 * board UI, the AI and an online opponent all receive this type and never a `Board`.
 */
export function toPublicView(board: Board): PublicBoardView {
  const cells: PublicCell[] = Array.from({ length: CELL_COUNT }, () => 'unknown');
  for (const shot of board.shots) cells[shot.cell] = shot.outcome === 'miss' ? 'miss' : 'hit';

  const sunkShips = board.shots
    .filter((shot) => shot.sunk)
    .map((shot) => shipAt(board.placements, shot.cell) as Placement);
  for (const placement of sunkShips) for (const cell of shipCells(placement)) cells[cell] = 'sunk';

  // Listed by size, so the order never hints at how the fleet was laid out.
  const fleet = SHIP_LIST.flatMap(({ id }) => board.placements.filter(({ ship }) => ship === id).map(() => id));
  const remaining = [...fleet];
  for (const { ship } of sunkShips) remaining.splice(remaining.indexOf(ship), 1);
  return { cells, fleet, sunkShips, remaining, shots: board.shots };
}

/** Untouched cells that cannot hold a ship because they border a wreck (no-touching rule only). */
export function deducedClear(view: PublicBoardView, rules: MatchRules): ReadonlySet<CellIndex> {
  if (!rules.noTouching) return new Set();
  return new Set(
    view.sunkShips
      .flatMap(shipCells)
      .flatMap(surroundingCells)
      .filter((cell) => view.cells[cell] === 'unknown'),
  );
}
