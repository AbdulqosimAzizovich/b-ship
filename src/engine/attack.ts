import { shipAt, shipCells, wasAttacked } from './board';
import { cellLabel, isCell } from './coords';
import type { Board, CellIndex, Placement, Shot } from './types';

export function isShipSunk(board: Board, placement: Placement): boolean {
  const attacked = new Set(board.shots.map((shot) => shot.cell));
  return shipCells(placement).every((cell) => attacked.has(cell));
}

export const isFleetDestroyed = (board: Board): boolean =>
  board.placements.length > 0 && board.placements.every((placement) => isShipSunk(board, placement));

/** Resolves one attack. Throws on an illegal target: callers must only offer legal ones. */
export function resolveAttack(board: Board, cell: CellIndex): { board: Board; shot: Shot } {
  if (!isCell(cell)) throw new RangeError(`Cell ${cell} is outside the board`);
  if (wasAttacked(board, cell)) throw new Error(`${cellLabel(cell)} has already been attacked`);

  const target = shipAt(board.placements, cell);
  const attacked: Board = { ...board, shots: [...board.shots, { cell, outcome: target ? 'hit' : 'miss' }] };
  if (!target || !isShipSunk(attacked, target)) {
    return { board: attacked, shot: attacked.shots[attacked.shots.length - 1] as Shot };
  }
  const shot: Shot = { cell, outcome: 'sunk', sunk: target.ship };
  return { board: { ...board, shots: [...board.shots, shot] }, shot };
}
