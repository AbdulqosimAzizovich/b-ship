import { SHIPS } from './constants';
import { toIndex } from './coords';
import type { Board, CellIndex, Placement } from './types';

export const createBoard = (placements: readonly Placement[] = []): Board => ({ placements, shots: [] });

/** First cell of a ship. Ships never overlap, so it also tells sister ships apart. */
export const anchorOf = ({ row, col }: Pick<Placement, 'row' | 'col'>): CellIndex => toIndex(row, col);

/** Cells covered by a placement. Assumes the placement is within bounds. */
export function shipCells({ ship, row, col, orientation }: Placement): CellIndex[] {
  return Array.from({ length: SHIPS[ship].length }, (_, i) =>
    orientation === 'horizontal' ? toIndex(row, col + i) : toIndex(row + i, col),
  );
}

export const shipAt = (ships: readonly Placement[], cell: CellIndex): Placement | undefined =>
  ships.find((placement) => shipCells(placement).includes(cell));

export const wasAttacked = (board: Board, cell: CellIndex): boolean =>
  board.shots.some((shot) => shot.cell === cell);
