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
    // resolveAttack throws on a repeated target, so finishing proves every shot was legal.
    board = resolveAttack(board, chooseTarget(toPublicView(board), difficulty, rules, rng)).board;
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
const boardAfter = (...cells: number[]) =>
  cells.reduce((board, cell) => resolveAttack(board, cell).board, createBoard(FLEET));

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
    expect(medium).toBeLessThan(easy - 20);
    expect(hard).toBeLessThan(medium - 4);
    expect(hard).toBeLessThan(60);
  });

  it('easy ignores hits', () => {
    const weights = targetWeights(toPublicView(boardAfter(44)), 'easy', strict());
    expect(new Set(weights.filter((_, cell) => cell !== 44))).toEqual(new Set([1]));
  });

  it('medium attacks a neighbour of an open hit', () => {
    const view = toPublicView(boardAfter(44));
    for (let seed = 0; seed < 20; seed++) {
      expect(orthogonalNeighbours(44)).toContain(chooseTarget(view, 'medium', strict(), createRng(seed)));
    }
  });

  it('hard follows the line of two hits', () => {
    const view = toPublicView(boardAfter(44, 45));
    for (let seed = 0; seed < 20; seed++) {
      expect([43, 46]).toContain(chooseTarget(view, 'hard', strict(), createRng(seed)));
    }
  });

  it.each(['medium', 'hard'] as const)('%s skips water that cannot hold a ship', (level) => {
    const view = toPublicView(boardAfter(98, 99));
    const weights = targetWeights(view, level, strict());
    for (const cell of [87, 88, 89, 97, 98, 99]) expect(weights[cell]).toBe(0);
    // Without the spacing rule another ship may lie right beside the wreck.
    expect(targetWeights(view, level, { ...strict(), noTouching: false })[87]).toBeGreaterThan(0);
  });

  it('hard still searches every open cell when only one-cell ships are left', () => {
    const board = createBoard([at('patrol', 7, 7), at('patrol', 1, 1)]);
    const weights = targetWeights(toPublicView(resolveAttack(board, 0).board), 'hard', strict());
    expect(weights[0]).toBe(0);
    expect(new Set(weights.slice(1)).size).toBe(1);
    expect(weights[1]).toBeGreaterThan(0);
  });

  it('decides the same way for different hidden fleets with identical evidence', () => {
    const moved = FLEET.map((ship) => (ship.row === 9 ? { ...ship, col: 6 } : ship));
    const one = toPublicView(resolveAttack(createBoard(FLEET), 30).board);
    const two = toPublicView(resolveAttack(createBoard(moved), 30).board);
    for (const level of LEVELS) {
      expect(chooseTarget(one, level, strict(), createRng(5))).toBe(chooseTarget(two, level, strict(), createRng(5)));
    }
  });
});
