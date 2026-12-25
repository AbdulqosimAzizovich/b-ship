import { BOARD_SIZE, FLEETS, FLEET_SIZE, SHIPS, SHIP_LIST } from './constants';
import { shipCells } from './board';
import { inBounds, surroundingCells, toIndex } from './coords';
import { pick, type Rng } from './rng';
import type { CellIndex, MatchRules, Orientation, Placement, ShipClass } from './types';

export type PlacementCheck =
  | { readonly valid: true }
  | { readonly valid: false; readonly reason: 'out-of-bounds' }
  | { readonly valid: false; readonly reason: 'overlap' | 'touching'; readonly blockedBy: ShipClass };

const OK: PlacementCheck = { valid: true };

/** Checks a ship against the board edge and the other ships. When moving a ship, leave it out of `others`. */
export function validatePlacement(
  candidate: Placement,
  others: readonly Placement[],
  rules: MatchRules,
): PlacementCheck {
  const reach = SHIPS[candidate.ship].length - 1;
  const endRow = candidate.row + (candidate.orientation === 'vertical' ? reach : 0);
  const endCol = candidate.col + (candidate.orientation === 'horizontal' ? reach : 0);
  if (!inBounds(candidate.row, candidate.col) || !inBounds(endRow, endCol)) {
    return { valid: false, reason: 'out-of-bounds' };
  }

  const cells = shipCells(candidate);
  const blocker = (covered: readonly CellIndex[]) =>
    others.find((other) => shipCells(other).some((cell) => covered.includes(cell)));
  const under = blocker(cells);
  if (under) return { valid: false, reason: 'overlap', blockedBy: under.ship };
  const beside = rules.noTouching ? blocker(cells.flatMap(surroundingCells)) : undefined;
  if (beside) return { valid: false, reason: 'touching', blockedBy: beside.ship };
  return OK;
}

/** Adds a ship, or moves it when `from` is its old position. Returns the fleet unchanged when that is illegal. */
export function placeShip(
  fleet: readonly Placement[],
  candidate: Placement,
  rules: MatchRules,
  from?: Placement,
): readonly Placement[] {
  const others = fleet.filter((placement) => placement !== from);
  return validatePlacement(candidate, others, rules).valid ? [...others, candidate] : fleet;
}

export const countOf = (fleet: readonly Placement[], ship: ShipClass): number =>
  fleet.filter((placement) => placement.ship === ship).length;

/** True when exactly the ships of the agreed fleet are placed, and all of them legally. */
export function isFleetReady(fleet: readonly Placement[], rules: MatchRules): boolean {
  return (
    fleet.length === FLEET_SIZE &&
    FLEETS[rules.fleet].every(({ ship, count }) => countOf(fleet, ship) === count) &&
    fleet.every((placement, i) => validatePlacement(placement, fleet.filter((_, j) => j !== i), rules).valid)
  );
}

export interface Position {
  readonly placement: Placement;
  readonly cells: readonly CellIndex[];
}

/** Every position of every class on an empty chart. Fixed, so worked out once. */
export const POSITIONS = Object.fromEntries(
  SHIP_LIST.map(({ id: ship, length }) => {
    // A single cell covers the same water either way, so it counts once.
    const orientations: readonly Orientation[] = length === 1 ? ['horizontal'] : ['horizontal', 'vertical'];
    const positions = orientations.flatMap((orientation) => {
      const rows = BOARD_SIZE - (orientation === 'vertical' ? length - 1 : 0);
      const cols = BOARD_SIZE - (orientation === 'horizontal' ? length - 1 : 0);
      return Array.from({ length: rows * cols }, (_, i): Position => {
        const placement: Placement = { ship, row: Math.floor(i / cols), col: i % cols, orientation };
        return { placement, cells: shipCells(placement) };
      });
    });
    return [ship, positions];
  }),
) as unknown as Readonly<Record<ShipClass, readonly Position[]>>;

/** Every legal position for one ship next to the others. */
export function legalPlacements(ship: ShipClass, others: readonly Placement[], rules: MatchRules): Placement[] {
  const taken = others.flatMap(shipCells);
  const closed = new Set(rules.noTouching ? [...taken, ...taken.flatMap(surroundingCells)] : taken);
  return POSITIONS[ship].filter(({ cells }) => !cells.some((cell) => closed.has(cell))).map(({ placement }) => placement);
}

/** Rotates a ship in place, nudging it to the nearest legal position along its new axis if needed. */
export function rotatePlacement(
  placement: Placement,
  others: readonly Placement[],
  rules: MatchRules,
): Placement | null {
  const orientation: Orientation = placement.orientation === 'horizontal' ? 'vertical' : 'horizontal';
  if (SHIPS[placement.ship].length === 1) return { ...placement, orientation };
  const origin = toIndex(placement.row, placement.col);
  const options = legalPlacements(placement.ship, others, rules)
    .filter((option) => option.orientation === orientation)
    .map((option) => ({
      option,
      distance: Math.abs(option.row - placement.row) + Math.abs(option.col - placement.col),
    }))
    .filter(({ distance }) => distance < SHIPS[placement.ship].length)
    .sort(
      (a, b) =>
        a.distance - b.distance ||
        Math.abs(toIndex(a.option.row, a.option.col) - origin) -
          Math.abs(toIndex(b.option.row, b.option.col) - origin),
    );
  return options[0]?.option ?? null;
}

/** Generates a complete legal fleet, largest ships first. */
export function randomFleet(rng: Rng, rules: MatchRules): Placement[] {
  // Long ships can close the sea to a later one. Such a draw simply starts again.
  for (;;) {
    const fleet: Placement[] = [];
    for (const { ship, count } of FLEETS[rules.fleet]) {
      for (let i = 0; i < count; i++) {
        const options = legalPlacements(ship, fleet, rules);
        if (options.length > 0) fleet.push(pick(options, rng));
      }
    }
    if (fleet.length === FLEET_SIZE) return fleet;
  }
}
