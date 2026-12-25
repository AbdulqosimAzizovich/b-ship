import { BOARD_SIZE, CELL_COUNT } from './constants';
import type { CellIndex } from './types';

export const COLUMN_LABELS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'] as const;

export const toIndex = (row: number, col: number): CellIndex => row * BOARD_SIZE + col;
export const rowOf = (cell: CellIndex): number => Math.floor(cell / BOARD_SIZE);
export const colOf = (cell: CellIndex): number => cell % BOARD_SIZE;

export const inBounds = (row: number, col: number): boolean =>
  row >= 0 && row < BOARD_SIZE && col >= 0 && col < BOARD_SIZE;

export const isCell = (cell: CellIndex): boolean =>
  Number.isInteger(cell) && cell >= 0 && cell < BOARD_SIZE * BOARD_SIZE;

/** 0 -> "A1", 99 -> "J10". */
export const cellLabel = (cell: CellIndex): string => `${COLUMN_LABELS[colOf(cell)]}${rowOf(cell) + 1}`;

const collect = (cell: CellIndex, offsets: readonly (readonly [number, number])[]): CellIndex[] =>
  offsets
    .map(([dr, dc]) => [rowOf(cell) + dr, colOf(cell) + dc] as const)
    .filter(([r, c]) => inBounds(r, c))
    .map(([r, c]) => toIndex(r, c));

const ORTHOGONAL = [[-1, 0], [1, 0], [0, -1], [0, 1]] as const;
const SURROUNDING = [...ORTHOGONAL, [-1, -1], [-1, 1], [1, -1], [1, 1]] as const;

/** Neighbours never change, so each cell's list is worked out once. */
const table = (offsets: readonly (readonly [number, number])[]): readonly (readonly CellIndex[])[] =>
  Array.from({ length: CELL_COUNT }, (_, cell) => collect(cell, offsets));
const ORTHOGONAL_TABLE = table(ORTHOGONAL);
const SURROUNDING_TABLE = table(SURROUNDING);

/** Up to four cells sharing an edge. */
export const orthogonalNeighbours = (cell: CellIndex): readonly CellIndex[] => ORTHOGONAL_TABLE[cell] ?? [];
/** Up to eight cells sharing an edge or a corner. */
export const surroundingCells = (cell: CellIndex): readonly CellIndex[] => SURROUNDING_TABLE[cell] ?? [];
