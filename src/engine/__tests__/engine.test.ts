import { describe, expect, it } from 'vitest';
import {
  FLEETS, FLEET_SIZE, SHIPS, cellLabel, createBoard, createMatch, createRng, currentTurn, fire, isFleetReady,
  isOpen, legalPlacements, opponentOf, placeShip, playerStats, randomFleet, resolveAttack, rotatePlacement, shipCells,
  shotsByTurn, surroundingCells, toIndex, toPublicView, validatePlacement, viewFor,
  type Board, type FleetKind, type MatchRules, type Placement, type PlayerIndex,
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
/** Fires at the given cells in turn. */
const attacked = (board: Board, cells: readonly number[], rules = STRICT): Board =>
  cells.reduce((state, cell) => resolveAttack(state, cell, rules).board, board);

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
    const miss = resolveAttack(createBoard(FLEET_P), toIndex(9, 9), STRICT);
    expect(miss.shot).toEqual({ cell: 99, outcome: 'miss' });
    const hit = resolveAttack(miss.board, toIndex(4, 0), STRICT);
    expect(hit.shot.outcome).toBe('hit');
    const sunk = resolveAttack(hit.board, toIndex(4, 1), STRICT);
    expect(sunk.shot).toEqual({ cell: 41, outcome: 'sunk', sunk: 'destroyer' });
    expect(sunk.board.shots).toHaveLength(3);
  });
  it('sinks a one-cell ship with a single hit', () => {
    const { shot, board } = resolveAttack(createBoard(FLEET_P), 60, STRICT);
    expect(shot).toEqual({ cell: 60, outcome: 'sunk', sunk: 'patrol' });
    expect(toPublicView(board, STRICT).cells[60]).toBe('sunk');
  });
  it('does not sink a ship with a hit on its sister', () => {
    const { shot, board } = resolveAttack(attacked(createBoard(FLEET_P), [24]), 27, STRICT);
    expect(shot.outcome).toBe('hit');
    const view = toPublicView(attacked(board, [28]), STRICT);
    expect(view.sunkShips).toEqual([at('destroyer', 2, 7)]);
    expect(view.cells[24]).toBe('hit');
  });
  it('refuses repeated and out-of-range targets', () => {
    const board = attacked(createBoard(FLEET_P), [0]);
    expect(() => resolveAttack(board, 0, STRICT)).toThrow(/no longer open/);
    expect(() => resolveAttack(board, 100, STRICT)).toThrow(RangeError);
    expect(() => resolveAttack(board, -1, STRICT)).toThrow(RangeError);
  });
  it('does not mutate its input', () => {
    const board = Object.freeze(createBoard(Object.freeze(FLEET_P) as Placement[]));
    resolveAttack(board, 0, STRICT);
    expect(board.shots).toHaveLength(0);
  });
});

describe('water around a wreck', () => {
  const closedIn = (board: Board, rules = STRICT) =>
    toPublicView(board, rules).cells.flatMap((state, cell) => (state === 'closed' ? [cell] : []));

  it('is closed once the ship has sunk, corners included, and not a moment before', () => {
    const damaged = attacked(createBoard(FLEET_P), [40]);
    expect(closedIn(damaged)).toEqual([]);
    const board = attacked(damaged, [41]);
    expect(closedIn(board)).toEqual([30, 31, 32, 42, 50, 51, 52]);
    for (const cell of [30, 31, 32, 40, 41, 42, 50, 51, 52]) {
      expect(isOpen(board, cell, STRICT)).toBe(false);
      expect(() => resolveAttack(board, cell, STRICT)).toThrow(/no longer open/);
    }
    for (const cell of [20, 33, 43, 53, 60, 62]) expect(isOpen(board, cell, STRICT)).toBe(true);
  });
  it('is closed on all eight sides of a one-cell ship, or fewer at the edge', () => {
    const boats = createBoard([at('patrol', 5, 5), at('patrol', 0, 9)]);
    expect(closedIn(attacked(boats, [55]))).toEqual([44, 45, 46, 54, 56, 64, 65, 66]);
    expect(closedIn(attacked(boats, [9]))).toEqual([8, 18, 19]);
  });
  it('keeps the misses that fell there earlier', () => {
    const board = attacked(createBoard(FLEET_P), [42, 40, 41]);
    expect(toPublicView(board, STRICT).cells[42]).toBe('miss');
    expect(closedIn(board)).toEqual([30, 31, 32, 50, 51, 52]);
  });
  it('stays open where ships may touch, because another one could lie there', () => {
    const beside = [at('destroyer', 4, 0), at('patrol', 5, 0)];
    const board = attacked(createBoard(beside), [40, 41], LOOSE);
    expect(closedIn(board, LOOSE)).toEqual([]);
    expect(resolveAttack(board, 50, LOOSE).shot).toMatchObject({ outcome: 'sunk', sunk: 'patrol' });
  });
  it.each(KINDS)('never covers a ship that is still afloat in the %s fleet', (fleet) => {
    const rules: MatchRules = { fleet, noTouching: true };
    for (let seed = 0; seed < 60; seed++) {
      const ships = randomFleet(createRng(seed), rules);
      let board = createBoard(ships);
      ships.forEach((ship, i) => {
        board = attacked(board, shipCells(ship), rules);
        for (const cell of ships.slice(i + 1).flatMap(shipCells)) expect(isOpen(board, cell, rules)).toBe(true);
        // What a player sees as open is what the rules accept.
        const { cells } = toPublicView(board, rules);
        expect(cells.map((_, cell) => isOpen(board, cell, rules))).toEqual(cells.map((state) => state === 'unknown'));
      });
      expect(toPublicView(board, rules).remaining).toEqual([]);
    }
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
    expect(playerStats(enemy, toPublicView(own, STRICT))).toMatchObject({ shots: 4, turns: 2, hits: 2, misses: 2, accuracy: 50 });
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
    const [mine, theirs] = [toPublicView(match.boards[0], match.rules), toPublicView(match.boards[1], match.rules)];
    expect(playerStats(theirs, mine)).toMatchObject({ shots: cells.length + 1, turns: 2, hits: cells.length, accuracy, shipsDestroyed: 10, shipsLost: 0 });
    expect(playerStats(mine, theirs)).toMatchObject({ shots: 1, turns: 1, hits: 0, accuracy: 0, shipsDestroyed: 0, shipsAfloat: 0 });
  });
});

describe('public view', () => {
  it('never contains the position of a ship that is still afloat', () => {
    let board = createBoard(FLEET_P);
    expect(toPublicView(board, STRICT)).toMatchObject({ sunkShips: [], shots: [] });
    expect(toPublicView(board, STRICT).cells.every((cell) => cell === 'unknown')).toBe(true);

    board = attacked(board, [0]);
    expect(toPublicView(board, STRICT).sunkShips).toEqual([]);
    const view = toPublicView(attacked(board, [40, 41]), STRICT);
    expect(view.sunkShips).toEqual([at('destroyer', 4, 0)]);
    expect(view.cells[0]).toBe('hit');
    expect(view.cells[40]).toBe('sunk');
  });
  it('strikes one ship at a time off the list of survivors', () => {
    const view = toPublicView(attacked(createBoard(FLEET_P), [60, 40, 41]), STRICT);
    expect(view.remaining).toEqual([
      'battleship', 'cruiser', 'submarine', 'destroyer', 'destroyer', 'patrol', 'patrol', 'patrol',
    ]);
    expect(view.fleet).toHaveLength(10);
  });
  it('names the ships that sail, whatever order they were placed in', () => {
    const [placed, reversed] = [FLEET_P, [...FLEET_P].reverse()].map((fleet) => toPublicView(createBoard(fleet), STRICT));
    expect(reversed).toEqual(placed);
    expect(reversed!.fleet.slice(0, 4)).toEqual(['battleship', 'cruiser', 'submarine', 'destroyer']);
  });
  it('is identical for different hidden fleets with the same evidence', () => {
    const shifted = [...FLEET_P].reverse().map((ship) => ({ ...ship, col: ship.col + 1 }));
    // Both fleets lose a one-cell boat on D5 and are missed on J10.
    const other = shifted.map((ship) => (ship.ship === 'patrol' && ship.col === 4 ? { ...ship, col: 3 } : ship));
    const [a, b] = [FLEET_P, other].map((fleet) => toPublicView(attacked(createBoard(fleet), [99, 43]), STRICT));
    expect(a).toEqual(b);
  });
  it('gives each player their own waters in full and the opponent only as far as revealed', () => {
    const lower = FLEET_P.map((ship) => ({ ...ship, row: ship.row + 1 }));
    const match = fire(createMatch([FLEET_P, lower], STRICT), 0).match;
    const view = viewFor(match, 0);
    expect(view.own.placements).toEqual(FLEET_P);
    expect(view).toMatchObject({ viewer: 0, turn: 1, winner: null });
    expect(view.enemy.shots).toEqual([{ cell: 0, outcome: 'miss' }]);
    expect(JSON.stringify({ ...view, own: null })).not.toContain('"row"');
  });
  it('opens the fleet of the winner, and only that one, when the match is over', () => {
    const lower = FLEET_P.map((ship) => ({ ...ship, row: ship.row + 1 }));
    let match = createMatch([FLEET_P, lower], STRICT, 1);
    for (const cell of FLEET_P.flatMap(shipCells)) {
      for (const player of [0, 1] as const) expect(viewFor(match, player).winningFleet).toEqual([]);
      match = fire(match, cell).match;
    }
    for (const player of [0, 1] as const) expect(viewFor(match, player)).toMatchObject({ winner: 1, winningFleet: lower });
  });
  it.each([0, 1] as const)('never shows player %i what is left of a fleet that gave up', (winner: PlayerIndex) => {
    const lower = FLEET_P.map((ship) => ({ ...ship, row: ship.row + 1 }));
    const boards = [FLEET_P, lower] as const;
    const view = viewFor({ ...createMatch(boards, STRICT), winner }, winner);
    expect(view.winningFleet).toEqual(boards[winner]);
    expect(JSON.stringify({ ...view, own: null, winningFleet: null })).not.toContain('"row"');
    expect(view.winningFleet).not.toEqual(boards[opponentOf(winner)]);
  });
});
