import { describe, expect, it } from 'vitest';
import {
  chooseTarget, createBoard, createRng, isFleetDestroyed, orthogonalNeighbours, randomFleet, resolveAttack,
  targetWeights, toPublicView, type Difficulty, type FleetKind, type MatchRules, type Placement,
} from '..';

const KINDS: FleetKind[] = ['patrol', 'carrier'];
const LEVELS: Difficulty[] = ['easy', 'medium', 'hard'];
const strict = (fleet: FleetKind = 'patrol'): MatchRules => ({ fleet, noTouching: true });

function shotsToWin(difficulty: Difficulty, seed: number, rules: MatchRules): number {
  const rng = createRng(seed);
  let board = createBoard(randomFleet(rng, rules));
  while (!isFleetDestroyed(board)) {
    // resolveAttack throws on a repeated or closed target, so finishing proves every shot was legal.
    board = resolveAttack(board, chooseTarget(toPublicView(board, rules), difficulty, rules, rng), rules).board;
  }
  return board.shots.length;
}

const average = (difficulty: Difficulty, rules: MatchRules, games = 60) =>
  Array.from({ length: games }, (_, seed) => shotsToWin(difficulty, seed, rules)).reduce((a, b) => a + b, 0) / games;

const at = (ship: Placement['ship'], row: number, col: number): Placement => ({ ship, row, col, orientation: 'horizontal' });
/** Battleship on C5 to F5, the rest well away from it. */
const FLEET: Placement[] = [
  at('battleship', 4, 2), at('cruiser', 0, 0), at('submarine', 2, 0), at('destroyer', 6, 0), at('destroyer', 8, 0),
  at('destroyer', 9, 8), at('patrol', 0, 5), at('patrol', 0, 7), at('patrol', 0, 9), at('patrol', 2, 9),
];
const viewAfter = (cells: readonly number[], rules = strict(), fleet = FLEET) =>
  toPublicView(cells.reduce((board, cell) => resolveAttack(board, cell, rules).board, createBoard(fleet)), rules);

describe('AI', () => {
  it.each(KINDS.flatMap((fleet) => [{ fleet, noTouching: true }, { fleet, noTouching: false }]))(
    'finishes every match legally (%o)',
    (rules) => {
      for (const level of LEVELS) for (let seed = 100; seed < 110; seed++) {
        expect(shotsToWin(level, seed, rules)).toBeLessThanOrEqual(100);
      }
    },
  );

  it.each(KINDS)('gets stronger with difficulty against the %s fleet', (kind) => {
    const [easy, medium, hard] = LEVELS.map((level) => average(level, strict(kind))) as [number, number, number];
    expect(medium).toBeLessThan(easy - 8);
    expect(hard).toBeLessThan(medium - 4);
    expect(hard).toBeLessThan(60);
  });

  it('easy ignores hits', () => {
    const weights = targetWeights(viewAfter([44]), 'easy', strict());
    expect(new Set(weights.filter((_, cell) => cell !== 44))).toEqual(new Set([1]));
  });

  it('medium attacks a neighbour of an open hit', () => {
    const view = viewAfter([44]);
    for (let seed = 0; seed < 20; seed++) {
      expect(orthogonalNeighbours(44)).toContain(chooseTarget(view, 'medium', strict(), createRng(seed)));
    }
  });

  it('hard follows the line of two hits', () => {
    const view = viewAfter([44, 45]);
    for (let seed = 0; seed < 20; seed++) {
      expect([43, 46]).toContain(chooseTarget(view, 'hard', strict(), createRng(seed)));
    }
  });

  it.each(LEVELS)('%s leaves the closed water around a wreck alone', (level) => {
    const weights = targetWeights(viewAfter([98, 99]), level, strict());
    for (const cell of [87, 88, 89, 97, 98, 99]) expect(weights[cell]).toBe(0);
    expect(weights.filter(Boolean).length).toBeGreaterThan(50);
    // Without the spacing rule another ship may lie right beside the wreck.
    const loose = { ...strict(), noTouching: false };
    expect(targetWeights(viewAfter([98, 99], loose), level, loose)[87]).toBeGreaterThan(0);
  });

  it('hard still searches every open cell when only one-cell ships are left', () => {
    const weights = targetWeights(viewAfter([0], strict(), [at('patrol', 7, 7), at('patrol', 1, 1)]), 'hard', strict());
    expect(weights[0]).toBe(0);
    expect(new Set(weights.slice(1)).size).toBe(1);
    expect(weights[1]).toBeGreaterThan(0);
  });

  it('decides the same way for different hidden fleets with identical evidence', () => {
    const moved = FLEET.map((ship) => (ship.row === 9 ? { ...ship, col: 6 } : ship));
    const [one, two] = [viewAfter([30]), viewAfter([30], strict(), moved)];
    for (const level of LEVELS) {
      expect(chooseTarget(one, level, strict(), createRng(5))).toBe(chooseTarget(two, level, strict(), createRng(5)));
    }
  });
});
