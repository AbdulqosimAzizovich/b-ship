import { expect, it } from 'vitest';
import { createBoard, createRng, randomFleet, resolveAttack, shipCells, toPublicView, type MatchRules } from '@/engine';
import { enemySquadrons, ownSquadrons } from './squadrons';

const RULES: MatchRules = { fleet: 'patrol', noTouching: true };

it('shows the damage of each own ship, and of enemy ships only their loss', () => {
  const ships = randomFleet(createRng(3), RULES);
  const destroyers = ships.filter(({ ship }) => ship === 'destroyer');
  const cells = [...shipCells(destroyers[1]!), shipCells(destroyers[2]!)[0]!];
  const board = cells.reduce((state, cell) => resolveAttack(state, cell, RULES).board, createBoard(ships));

  expect(ownSquadrons(board).map(({ ship, ships: { length } }) => [ship, length])).toEqual([
    ['battleship', 1], ['cruiser', 1], ['submarine', 1], ['destroyer', 3], ['patrol', 4],
  ]);
  expect(ownSquadrons(board).find(({ ship }) => ship === 'destroyer')?.ships).toEqual(['afloat', 'sunk', 'damaged']);
  expect(enemySquadrons(toPublicView(board, RULES)).find(({ ship }) => ship === 'destroyer')?.ships).toEqual(['afloat', 'afloat', 'sunk']);
});
