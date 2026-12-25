import { CELL_COUNT, SHIP_LIST } from '../constants';
import { orthogonalNeighbours, surroundingCells } from '../coords';
import { POSITIONS } from '../placement';
import { deducedClear } from '../visibility';
import type { CellIndex, MatchRules, PublicBoardView } from '../types';

/** Relative likelihood of firing at each cell. Zero means "never". */
export type Weights = readonly number[];

const openHits = (view: PublicBoardView): CellIndex[] =>
  view.cells.flatMap((cell, index) => (cell === 'hit' ? [index] : []));

/** EASY: every untouched cell is equally likely. */
export const uniformWeights = (view: PublicBoardView): Weights =>
  view.cells.map((cell) => (cell === 'unknown' ? 1 : 0));

/** MEDIUM: random until something burns, then only the cells next to it. It leaves the water around wrecks alone. */
export function adjacentWeights(view: PublicBoardView, rules: MatchRules): Weights {
  const clear = deducedClear(view, rules);
  const open = uniformWeights(view).map((weight, cell) => (clear.has(cell) ? 0 : weight));
  const beside = new Set(openHits(view).flatMap(orthogonalNeighbours));
  const weights = open.map((weight, cell) => (beside.has(cell) ? weight : 0));
  return weights.some(Boolean) ? weights : open;
}

/**
 * HARD: counts every way the surviving ships could still fit the public evidence.
 * While hunting, that yields a probability map of the sea. Once a ship is burning,
 * only positions that explain a hit count, and those explaining more hits dominate.
 */
export function densityWeights(view: PublicBoardView, rules: MatchRules): Weights {
  const weights = Array.from({ length: CELL_COUNT }, () => 0);
  const hits = new Set(openHits(view));
  const clear = deducedClear(view, rules);
  const blocked = (cell: CellIndex) =>
    view.cells[cell] === 'miss' || view.cells[cell] === 'sunk' || clear.has(cell);

  for (const { id } of SHIP_LIST) {
    const count = view.remaining.filter((ship) => ship === id).length;
    if (count === 0) continue;
    for (const { cells } of POSITIONS[id]) {
      if (cells.some(blocked)) continue;

      const explained = cells.filter((cell) => hits.has(cell)).length;
      // A fully hit ship would already be reported as sunk.
      if (explained === cells.length) continue;
      if (hits.size > 0 && explained === 0) continue;
      // A hit right beside this position would mean two ships touching.
      if (rules.noTouching && cells.some((cell) => surroundingCells(cell).some((near) => hits.has(near) && !cells.includes(near)))) continue;

      const weight = count * (explained === 0 ? 1 : 20 ** (explained - 1));
      for (const cell of cells) if (!hits.has(cell)) weights[cell] = (weights[cell] ?? 0) + weight;
    }
  }
  return weights.some(Boolean) ? weights : uniformWeights(view);
}
