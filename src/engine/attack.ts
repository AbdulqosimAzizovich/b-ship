import { shipAt, shipCells } from './board';
import { cellLabel, isCell } from './coords';
import { closedWaters, wrecksOf } from './visibility';
import type { Board, CellIndex, MatchRules, Placement, Shot } from './types';

export function isShipSunk(board: Board, placement: Placement): boolean {
  const attacked = new Set(board.shots.map((shot) => shot.cell));
  return shipCells(placement).every((cell) => attacked.has(cell));
}

export const isFleetDestroyed = (board: Board): boolean =>
  board.placements.length > 0 && board.placements.every((placement) => isShipSunk(board, placement));

/** Whether a cell can still be fired at: nobody has done so, and no wreck beside it has closed it off. */
export const isOpen = (board: Board, cell: CellIndex, rules: MatchRules): boolean =>
  !board.shots.some((shot) => shot.cell === cell) && !closedWaters(wrecksOf(board), rules).has(cell);

/** Resolves one attack. Throws on an illegal target: callers must only offer legal ones. */
export function resolveAttack(board: Board, cell: CellIndex, rules: MatchRules): { board: Board; shot: Shot } {
  if (!isCell(cell)) throw new RangeError(`Cell ${cell} is outside the board`);
  if (!isOpen(board, cell, rules)) throw new Error(`${cellLabel(cell)} is no longer open to fire`);

  const target = shipAt(board.placements, cell);
  const attacked: Board = { ...board, shots: [...board.shots, { cell, outcome: target ? 'hit' : 'miss' }] };
  if (!target || !isShipSunk(attacked, target)) {
    return { board: attacked, shot: attacked.shots[attacked.shots.length - 1] as Shot };
  }
  const shot: Shot = { cell, outcome: 'sunk', sunk: target.ship };
  return { board: { ...board, shots: [...board.shots, shot] }, shot };
}
