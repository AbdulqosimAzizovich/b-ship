import { describe, expect, it } from 'vitest';
import {
  FLEETS, FLEET_SIZE, SHIPS, cellLabel, createBoard, createMatch, createRng, currentTurn, deducedClear, fire,
  isFleetReady, legalPlacements, placeShip, playerStats, randomFleet, resolveAttack, rotatePlacement, shipCells,
  shotsByTurn, surroundingCells, toIndex, toPublicView, validatePlacement, viewFor,
  type FleetKind, type MatchRules, type Placement,
} from '..';

const KINDS: FleetKind[] = ['patrol', 'carrier'];
const STRICT: MatchRules = { fleet: 'patrol', noTouching: true };
const LOOSE: MatchRules = { fleet: 'patrol', noTouching: false };
const withCarrier = (rules: MatchRules): MatchRules => ({ ...rules, fleet: 'carrier' });

const at = (ship: Placement['ship'], row: number, col: number, orientation: Placement['orientation'] = 'horizontal') =>
  ({ ship, row, col, orientation }) satisfies Placement;

/** The Patrol Boats' fleet, 20 cells on every second row. The last three rows stay open. */
const FLEET_P: Placement[] = [
  at('battleship', 0, 0), at('cruiser', 0, 5), at('submarine', 2, 0), at('destroyer', 2, 4), at('destroyer', 2, 7),
  at('destroyer', 4, 0), at('patrol', 4, 3), at('patrol', 4, 5), at('patrol', 4, 7), at('patrol', 6, 0),
];
/** The Carrier's fleet, 30 cells. The last three rows stay open. */
const FLEET_C: Placement[] = [
  at('carrier', 0, 0), at('battleship', 0, 6), at('battleship', 2, 0), at('cruiser', 2, 5), at('cruiser', 4, 0),
  at('submarine', 4, 4), at('destroyer', 4, 8), at('destroyer', 6, 0), at('destroyer', 6, 3), at('destroyer', 6, 6),
];

describe('coordinates', () => {
  it('labels columns A-J and rows 1-10', () => {
    expect(cellLabel(toIndex(0, 0))).toBe('A1');
    expect(cellLabel(toIndex(4, 2))).toBe('C5');
    expect(cellLabel(toIndex(9, 9))).toBe('J10');
  });
  it('does not wrap neighbours around the board edge', () => {
    expect(surroundingCells(toIndex(3, 9)).every((cell) => cell % 10 >= 8)).toBe(true);
    expect(surroundingCells(0)).toHaveLength(3);
    expect(surroundingCells(55)).toHaveLength(8);
  });
});

describe('fleets', () => {
  /** How many ships of each length sail, longest first. */
  const pattern = (kind: FleetKind) => {
    const byLength = new Map<number, number>();
    for (const { ship, count } of FLEETS[kind]) {
      byLength.set(SHIPS[ship].length, (byLength.get(SHIPS[ship].length) ?? 0) + count);
    }
    return [...byLength];
  };
  it('sails one, two, three and four ships from the longest kind to the shortest', () => {
    expect(pattern('patrol')).toEqual([[4, 1], [3, 2], [2, 3], [1, 4]]);
    expect(pattern('carrier')).toEqual([[5, 1], [4, 2], [3, 3], [2, 4]]);
    for (const kind of KINDS) expect(FLEETS[kind].reduce((sum, { count }) => sum + count, 0)).toBe(FLEET_SIZE);
  });
  it('never lets the Carrier and a Patrol Boat sail together', () => {
    for (const kind of KINDS) {
      const ships = FLEETS[kind].map(({ ship }) => ship);
      expect(ships.includes('carrier')).toBe(!ships.includes('patrol'));
    }
    const mixed = [...FLEET_P.slice(0, 9), at('carrier', 8, 0)];
    for (const rules of [STRICT, LOOSE]) {
      expect(isFleetReady(mixed, rules)).toBe(false);
      expect(isFleetReady(mixed, withCarrier(rules))).toBe(false);
    }
  });
  it('accepts exactly the ships of the agreed fleet', () => {
    expect(isFleetReady(FLEET_P, STRICT)).toBe(true);
    expect(isFleetReady(FLEET_C, withCarrier(STRICT))).toBe(true);
    expect(isFleetReady(FLEET_P, withCarrier(STRICT))).toBe(false);
    expect(isFleetReady(FLEET_C, STRICT)).toBe(false);
  });
  it('rejects a fleet with a ship missing, one too many, or one of the wrong class', () => {
    expect(isFleetReady(FLEET_P.slice(1), STRICT)).toBe(false);
    expect(isFleetReady([...FLEET_P, at('patrol', 8, 0)], STRICT)).toBe(false);
    expect(isFleetReady([...FLEET_P.slice(0, 9), at('destroyer', 8, 0)], STRICT)).toBe(false);
    expect(isFleetReady([], STRICT)).toBe(false);
  });
  it('rejects a complete fleet in which two ships overlap or touch', () => {
    expect(isFleetReady([...FLEET_P.slice(0, 9), at('patrol', 0, 0)], LOOSE)).toBe(false);
    expect(isFleetReady([...FLEET_P.slice(0, 9), at('patrol', 4, 6)], STRICT)).toBe(false);
    expect(isFleetReady([...FLEET_P.slice(0, 9), at('patrol', 4, 6)], LOOSE)).toBe(true);
  });
});

describe('placement', () => {
  it('keeps one clear cell around a one-cell ship too', () => {
    const patrol = [at('patrol', 5, 5)];
    expect(validatePlacement(at('destroyer', 6, 6), patrol, STRICT)).toMatchObject({ reason: 'touching', blockedBy: 'patrol' });
    expect(validatePlacement(at('destroyer', 7, 5), patrol, STRICT).valid).toBe(true);
    expect(validatePlacement(at('destroyer', 5, 4), patrol, LOOSE)).toMatchObject({ reason: 'overlap' });
  });
  it('holds sister ships to the same spacing', () => {
    const first = [at('destroyer', 0, 0)];
    expect(validatePlacement(at('destroyer', 0, 1), first, LOOSE)).toMatchObject({ reason: 'overlap', blockedBy: 'destroyer' });
    expect(validatePlacement(at('destroyer', 1, 2), first, STRICT)).toMatchObject({ reason: 'touching', blockedBy: 'destroyer' });
    expect(placeShip(first, at('destroyer', 0, 3), STRICT)).toHaveLength(2);
  });
  it('counts each cell once for a one-cell ship and turns it on the spot', () => {
    expect(legalPlacements('patrol', [], STRICT)).toHaveLength(100);
    expect(rotatePlacement(at('patrol', 9, 9), FLEET_P, STRICT)).toEqual(at('patrol', 9, 9, 'vertical'));
  });
  it('accepts ships flush with every edge and rejects ships past it', () => {
    expect(validatePlacement(at('carrier', 0, 5), [], STRICT).valid).toBe(true);
    expect(validatePlacement(at('carrier', 0, 6), [], STRICT)).toEqual({ valid: false, reason: 'out-of-bounds' });
    expect(validatePlacement(at('carrier', 5, 0, 'vertical'), [], STRICT).valid).toBe(true);
    expect(validatePlacement(at('carrier', 6, 0, 'vertical'), [], STRICT).valid).toBe(false);
    expect(validatePlacement(at('carrier', -1, 0), [], STRICT).valid).toBe(false);
  });
  it('rejects overlap and names the blocking ship', () => {
    expect(validatePlacement(at('destroyer', 0, 4), [at('carrier', 0, 0)], LOOSE)).toEqual({
      valid: false, reason: 'overlap', blockedBy: 'carrier',
    });
  });
  it('rejects orthogonal and diagonal contact only under the no-touching rule', () => {
    const carrier = [at('carrier', 0, 0)];
    for (const touching of [at('destroyer', 1, 0), at('destroyer', 0, 5), at('destroyer', 1, 5)]) {
      expect(validatePlacement(touching, carrier, STRICT)).toMatchObject({ reason: 'touching' });
      expect(validatePlacement(touching, carrier, LOOSE).valid).toBe(true);
    }
  });
  it('lets a ship move onto cells it already occupies, without touching its sisters', () => {
    const [first, second] = [at('destroyer', 0, 0), at('destroyer', 5, 5)];
    expect(placeShip([first, second], at('destroyer', 0, 1), STRICT, first)).toEqual([second, at('destroyer', 0, 1)]);
  });
  it('leaves the fleet untouched when a placement is illegal', () => {
    const fleet = [at('carrier', 0, 0)];
    expect(placeShip(fleet, at('destroyer', 0, 0), STRICT)).toBe(fleet);
    expect(placeShip(fleet, at('carrier', 0, 9), STRICT, fleet[0])).toBe(fleet);
  });
  it('rotates in place, nudges at the edge, and gives up when boxed in', () => {
    expect(rotatePlacement(at('carrier', 0, 0), [], STRICT)).toEqual(at('carrier', 0, 0, 'vertical'));
    expect(rotatePlacement(at('carrier', 9, 0), [], STRICT)).toEqual(at('carrier', 5, 0, 'vertical'));
    const walls = [at('carrier', 6, 3), at('battleship', 2, 3)];
    expect(rotatePlacement(at('destroyer', 4, 4), walls, STRICT)).toBeNull();
  });
  it.each(KINDS)('always generates a complete legal %s fleet', (fleet) => {
    for (const noTouching of [true, false]) for (let seed = 0; seed < 150; seed++) {
      expect(isFleetReady(randomFleet(createRng(seed), { fleet, noTouching }), { fleet, noTouching })).toBe(true);
    }
  });
  it('is deterministic for a given seed', () => {
    expect(randomFleet(createRng(7), STRICT)).toEqual(randomFleet(createRng(7), STRICT));
  });
  it('counts every carrier position on an empty board', () => {
    expect(legalPlacements('carrier', [], STRICT)).toHaveLength(120);
  });
  it('offers exactly the positions that validation accepts', () => {
    for (const rules of [STRICT, LOOSE]) {
      const others = FLEET_P.slice(0, 5);
      const accepted = legalPlacements('cruiser', [], rules).filter((option) => validatePlacement(option, others, rules).valid);
      expect(legalPlacements('cruiser', others, rules)).toEqual(accepted);
    }
  });
});

describe('attacks', () => {
  it('distinguishes miss, hit and sunk', () => {
    let board = createBoard(FLEET_P);
    const miss = resolveAttack(board, toIndex(9, 9));
    expect(miss.shot).toEqual({ cell: 99, outcome: 'miss' });
    const hit = resolveAttack(miss.board, toIndex(4, 0));
    expect(hit.shot.outcome).toBe('hit');
    const sunk = resolveAttack(hit.board, toIndex(4, 1));
    expect(sunk.shot).toEqual({ cell: 41, outcome: 'sunk', sunk: 'destroyer' });
    board = sunk.board;
    expect(board.shots).toHaveLength(3);
  });
  it('sinks a one-cell ship with a single hit', () => {
    const { shot, board } = resolveAttack(createBoard(FLEET_P), 60);
    expect(shot).toEqual({ cell: 60, outcome: 'sunk', sunk: 'patrol' });
    expect(toPublicView(board).cells[60]).toBe('sunk');
  });
  it('does not sink a ship with a hit on its sister', () => {
    let board = resolveAttack(createBoard(FLEET_P), 24).board;
    const { shot, board: after } = resolveAttack(board, 27);
    expect(shot.outcome).toBe('hit');
    board = resolveAttack(after, 28).board;
    expect(toPublicView(board).sunkShips).toEqual([at('destroyer', 2, 7)]);
    expect(toPublicView(board).cells[24]).toBe('hit');
  });
  it('refuses repeated and out-of-range targets', () => {
    const { board } = resolveAttack(createBoard(FLEET_P), 0);
    expect(() => resolveAttack(board, 0)).toThrow(/already/);
    expect(() => resolveAttack(board, 100)).toThrow(RangeError);
    expect(() => resolveAttack(board, -1)).toThrow(RangeError);
  });
  it('does not mutate its input', () => {
    const board = Object.freeze(createBoard(Object.freeze(FLEET_P) as Placement[]));
    resolveAttack(board, 0);
    expect(board.shots).toHaveLength(0);
  });
});

describe('match', () => {
  const start = () => createMatch([FLEET_P, FLEET_P], STRICT);
  const shotsOf = (match: ReturnType<typeof start>) => match.boards.map((board) => board.shots.length);

  it('keeps the turn through hits and sinkings, and passes it on a miss', () => {
    let match = start();
    for (const [cell, outcome, next] of [
      [40, 'hit', 0], [41, 'sunk', 0], [60, 'sunk', 0], [0, 'hit', 0], [99, 'miss', 1], // player 1 fires until the miss
      [0, 'hit', 1], [98, 'miss', 0], // and the opponent plays by the same rule
    ] as const) {
      const result = fire(match, cell);
      expect(result.shot.outcome).toBe(outcome);
      match = result.match;
      expect(match.turn).toBe(next);
    }
    expect(shotsOf(match)).toEqual([2, 5]);
  });
  it('can start with either player', () => {
    const match = createMatch([FLEET_P, FLEET_P], STRICT, 1);
    expect(shotsOf(fire(match, 99).match)).toEqual([1, 0]);
  });
  it('counts a run of hits closed by a miss as one turn', () => {
    let match = start();
    const mine = () => viewFor(match, 0);
    expect(currentTurn(mine())).toBe(1);
    match = fire(match, 40).match;
    expect(currentTurn(mine())).toBe(1);
    for (const cell of [41, 99]) match = fire(match, cell).match;
    expect(currentTurn(mine())).toBe(1);
    match = fire(match, 99).match;
    expect(currentTurn(mine())).toBe(2);
    match = fire(match, 98).match;
    const { enemy, own } = mine();
    expect(shotsByTurn(enemy.shots).map((turn) => turn.map(({ cell }) => cell))).toEqual([[40, 41, 99], [98]]);
    expect(playerStats(enemy, toPublicView(own))).toMatchObject({ shots: 4, turns: 2, hits: 2, misses: 2, accuracy: 50 });
    expect(shotsByTurn([])).toEqual([]);
  });
  it('refuses to start with an illegal fleet', () => {
    expect(() => createMatch([FLEET_P, []], STRICT)).toThrow();
    expect(() => createMatch([FLEET_P, FLEET_C], STRICT)).toThrow();
  });
  it.each([['patrol', FLEET_P, 95], ['carrier', FLEET_C, 97]] as const)('ends when the last of the ten ships of the %s fleet is destroyed', (kind, fleet, accuracy) => {
    let match = createMatch([fleet, fleet], { ...STRICT, fleet: kind });
    for (const cell of [99, 99]) match = fire(match, cell).match;
    const cells = fleet.flatMap(shipCells);
    for (const cell of cells) {
      expect(match).toMatchObject({ winner: null, turn: 0 });
      match = fire(match, cell).match;
    }
    expect(match.winner).toBe(0);
    expect(() => fire(match, 98)).toThrow(/over/);
    const [mine, theirs] = [toPublicView(match.boards[0]), toPublicView(match.boards[1])];
    expect(playerStats(theirs, mine)).toMatchObject({ shots: cells.length + 1, turns: 2, hits: cells.length, accuracy, shipsDestroyed: 10, shipsLost: 0 });
    expect(playerStats(mine, theirs)).toMatchObject({ shots: 1, turns: 1, hits: 0, accuracy: 0, shipsDestroyed: 0, shipsAfloat: 0 });
  });
});

describe('public view', () => {
  it('never contains the position of a ship that is still afloat', () => {
    let board = createBoard(FLEET_P);
    expect(toPublicView(board)).toMatchObject({ sunkShips: [], shots: [] });
    expect(toPublicView(board).cells.every((cell) => cell === 'unknown')).toBe(true);

    board = resolveAttack(board, 0).board;
    expect(toPublicView(board).sunkShips).toEqual([]);
    for (const cell of [40, 41]) board = resolveAttack(board, cell).board;
    const view = toPublicView(board);
    expect(view.sunkShips).toEqual([at('destroyer', 4, 0)]);
    expect(view.cells[0]).toBe('hit');
    expect(view.cells[40]).toBe('sunk');
  });
  it('strikes one ship at a time off the list of survivors', () => {
    let board = createBoard(FLEET_P);
    for (const cell of [60, 40, 41]) board = resolveAttack(board, cell).board;
    expect(toPublicView(board).remaining).toEqual([
      'battleship', 'cruiser', 'submarine', 'destroyer', 'destroyer', 'patrol', 'patrol', 'patrol',
    ]);
    expect(toPublicView(board).fleet).toHaveLength(10);
  });
  it('names the ships that sail, whatever order they were placed in', () => {
    const reversed = [...FLEET_P].reverse();
    expect(toPublicView(createBoard(reversed))).toEqual(toPublicView(createBoard(FLEET_P)));
    expect(toPublicView(createBoard(reversed)).fleet.slice(0, 4)).toEqual(['battleship', 'cruiser', 'submarine', 'destroyer']);
  });
  it('is identical for different hidden fleets with the same evidence', () => {
    const shifted = [...FLEET_P].reverse().map((ship) => ({ ...ship, col: ship.col + 1 }));
    // Both fleets lose a one-cell boat on D5 and are missed on J10.
    const other = shifted.map((ship) => (ship.ship === 'patrol' && ship.col === 4 ? { ...ship, col: 3 } : ship));
    const [a, b] = [FLEET_P, other].map((fleet) => {
      let board = createBoard(fleet);
      for (const cell of [99, 43]) board = resolveAttack(board, cell).board;
      return toPublicView(board);
    });
    expect(a).toEqual(b);
  });
  it('gives each player their own waters in full and the opponent only as far as revealed', () => {
    const lower = FLEET_P.map((ship) => ({ ...ship, row: ship.row + 1 }));
    const match = fire(createMatch([FLEET_P, lower], STRICT), 0).match;
    const view = viewFor(match, 0);
    expect(view.own.placements).toEqual(FLEET_P);
    expect(view).toMatchObject({ viewer: 0, turn: 1, winner: null });
    expect(view.enemy.shots).toEqual([{ cell: 0, outcome: 'miss' }]);
    expect(JSON.stringify(view.enemy)).not.toContain('"row"');
  });
  it('deduces clear water around wrecks only under the no-touching rule', () => {
    let board = createBoard(FLEET_P);
    for (const cell of [40, 41]) board = resolveAttack(board, cell).board;
    const view = toPublicView(board);
    expect([...deducedClear(view, STRICT)].sort((x, y) => x - y)).toEqual([30, 31, 32, 42, 50, 51, 52]);
    expect(deducedClear(view, LOOSE).size).toBe(0);
  });
});
