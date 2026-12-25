import { SHIP_LIST, shipCells, type Board, type PublicBoardView, type ShipClass } from '@/engine';

export type Condition = 'afloat' | 'damaged' | 'sunk';

/** One class of ships in a battle, with the condition of each. */
export interface SquadronState {
  readonly ship: ShipClass;
  readonly ships: readonly Condition[];
}

const group = (fleet: readonly ShipClass[], conditions: (ship: ShipClass) => readonly Condition[]): SquadronState[] =>
  SHIP_LIST.filter(({ id }) => fleet.includes(id)).map(({ id }) => ({ ship: id, ships: conditions(id) }));

/** The opponent's ships, losses last. Damage to a ship still afloat stays with the shots on the board. */
export const enemySquadrons = ({ fleet, remaining }: PublicBoardView): SquadronState[] =>
  group(fleet, (ship) => {
    const afloat = remaining.filter((id) => id === ship).length;
    return fleet.filter((id) => id === ship).map((_, i) => (i < afloat ? 'afloat' : 'sunk'));
  });

/** The viewer's own ships, each with its damage. */
export const ownSquadrons = ({ placements, shots }: Board): SquadronState[] => {
  const attacked = new Set(shots.map(({ cell }) => cell));
  return group(
    placements.map(({ ship }) => ship),
    (ship) =>
      placements
        .filter((placement) => placement.ship === ship)
        .map((placement) => {
          const intact = shipCells(placement).filter((cell) => !attacked.has(cell)).length;
          return intact === 0 ? 'sunk' : intact < shipCells(placement).length ? 'damaged' : 'afloat';
        }),
  );
};
