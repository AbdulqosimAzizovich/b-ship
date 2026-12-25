import { shipAt, shipCells } from './board';
import { CELL_COUNT, SHIP_LIST } from './constants';
import { surroundingCells } from './coords';
import type { Board, CellIndex, MatchRules, Placement, PublicBoardView, PublicCell } from './types';

/** Ships that have gone down, in the order they sank. */
export const wrecksOf = (board: Board): Placement[] =>
  board.shots.filter((shot) => shot.sunk).map((shot) => shipAt(board.placements, shot.cell) as Placement);

/**
 * Wrecks and the water around them. Where ships may not touch, no other ship can lie there, so it is closed to fire.
 * Without that rule there could be one, and the water stays open.
 */
export const closedWaters = (sunkShips: readonly Placement[], { noTouching }: MatchRules): ReadonlySet<CellIndex> =>
  new Set(noTouching ? sunkShips.flatMap(shipCells).flatMap((cell) => [cell, ...surroundingCells(cell)]) : []);

/**
 * Projects a board down to what the opponent has legitimately learned.
 * This is the only bridge between hidden and public information: the enemy
 * board UI, the AI and an online opponent all receive this type and never a `Board`.
 */
export function toPublicView(board: Board, rules: MatchRules): PublicBoardView {
  const sunkShips = wrecksOf(board);
  const cells: PublicCell[] = Array.from({ length: CELL_COUNT }, () => 'unknown');
  for (const cell of closedWaters(sunkShips, rules)) cells[cell] = 'closed';
  for (const shot of board.shots) cells[shot.cell] = shot.outcome === 'miss' ? 'miss' : 'hit';
  for (const placement of sunkShips) for (const cell of shipCells(placement)) cells[cell] = 'sunk';

  // Listed by size, so the order never hints at how the fleet was laid out.
  const fleet = SHIP_LIST.flatMap(({ id }) => board.placements.filter(({ ship }) => ship === id).map(() => id));
  const remaining = [...fleet];
  for (const { ship } of sunkShips) remaining.splice(remaining.indexOf(ship), 1);
  return { cells, fleet, sunkShips, remaining, shots: board.shots };
}
