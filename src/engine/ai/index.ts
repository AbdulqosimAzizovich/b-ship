import { pick, type Rng } from '../rng';
import type { CellIndex, Difficulty, MatchRules, PublicBoardView } from '../types';
import { adjacentWeights, densityWeights, uniformWeights, type Weights } from './density';

/** How strongly each difficulty wants to fire at each cell, given public information only. */
export function targetWeights(view: PublicBoardView, difficulty: Difficulty, rules: MatchRules): Weights {
  switch (difficulty) {
    case 'easy':
      return uniformWeights(view);
    case 'medium':
      return adjacentWeights(view, rules);
    case 'hard':
      return densityWeights(view, rules);
  }
}

/** Picks the most wanted cell, breaking ties at random. */
export function chooseTarget(
  view: PublicBoardView,
  difficulty: Difficulty,
  rules: MatchRules,
  rng: Rng,
): CellIndex {
  const weights = targetWeights(view, difficulty, rules);
  const best = Math.max(...weights);
  if (best <= 0) throw new Error('No cells left to attack');
  return pick(
    weights.flatMap((weight, cell) => (weight === best ? [cell] : [])),
    rng,
  );
}
