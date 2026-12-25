import type { FleetKind, ShipClass } from './types';

export const BOARD_SIZE = 10;
export const CELL_COUNT = BOARD_SIZE * BOARD_SIZE;

export interface ShipSpec {
  readonly id: ShipClass;
  readonly name: string;
  readonly length: number;
}

/** Every ship class, largest first. */
export const SHIP_LIST: readonly ShipSpec[] = [
  { id: 'carrier', name: 'Carrier', length: 5 },
  { id: 'battleship', name: 'Battleship', length: 4 },
  { id: 'cruiser', name: 'Cruiser', length: 3 },
  { id: 'submarine', name: 'Submarine', length: 3 },
  { id: 'destroyer', name: 'Destroyer', length: 2 },
  { id: 'patrol', name: 'Patrol Boat', length: 1 },
];

export const SHIPS: Readonly<Record<ShipClass, ShipSpec>> = Object.fromEntries(
  SHIP_LIST.map((ship) => [ship.id, ship]),
) as Record<ShipClass, ShipSpec>;

/** Ships of one class sailing in the same fleet. */
export interface Squadron {
  readonly ship: ShipClass;
  readonly count: number;
}

/** Both fleets follow one pattern: one ship of the longest kind, then two, three and four of each shorter one. */
export const FLEETS: Readonly<Record<FleetKind, readonly Squadron[]>> = {
  patrol: [
    { ship: 'battleship', count: 1 },
    { ship: 'cruiser', count: 1 },
    { ship: 'submarine', count: 1 },
    { ship: 'destroyer', count: 3 },
    { ship: 'patrol', count: 4 },
  ],
  carrier: [
    { ship: 'carrier', count: 1 },
    { ship: 'battleship', count: 2 },
    { ship: 'cruiser', count: 2 },
    { ship: 'submarine', count: 1 },
    { ship: 'destroyer', count: 4 },
  ],
};

export const FLEET_SIZE = 10;
