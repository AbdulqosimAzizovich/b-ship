/** Index of a cell on the board: row * BOARD_SIZE + column (0..99). */
export type CellIndex = number;

export type Orientation = 'horizontal' | 'vertical';

export type ShipClass = 'carrier' | 'battleship' | 'cruiser' | 'submarine' | 'destroyer' | 'patrol';

/** A fleet sails with the one-cell Patrol Boats or with the five-cell Carrier, never both. */
export type FleetKind = 'patrol' | 'carrier';

export type PlayerIndex = 0 | 1;

export type Difficulty = 'easy' | 'medium' | 'hard';

export interface Placement {
  readonly ship: ShipClass;
  /** Top-most / left-most cell of the ship. */
  readonly row: number;
  readonly col: number;
  readonly orientation: Orientation;
}

export type ShotOutcome = 'miss' | 'hit' | 'sunk';

export interface Shot {
  readonly cell: CellIndex;
  readonly outcome: ShotOutcome;
  /** Present only when this shot destroyed a ship. */
  readonly sunk?: ShipClass;
}

/** Full truth about one player's waters. Never hand this to an opponent. */
export interface Board {
  readonly placements: readonly Placement[];
  readonly shots: readonly Shot[];
}

export interface MatchRules {
  /** Both sides sail the same fleet. */
  readonly fleet: FleetKind;
  /** Traditional rule: ships may not touch, not even diagonally. */
  readonly noTouching: boolean;
}

/** closed: untouched water around a wreck, where nobody can fire any more. Only an unknown cell can be attacked. */
export type PublicCell = 'unknown' | 'miss' | 'hit' | 'sunk' | 'closed';

/** Everything an opponent is allowed to know about a board. */
export interface PublicBoardView {
  readonly cells: readonly PublicCell[];
  /** Every ship of this fleet, largest first. Their positions stay hidden. */
  readonly fleet: readonly ShipClass[];
  /** Ships already destroyed, whose position is therefore public, in the order they sank. */
  readonly sunkShips: readonly Placement[];
  readonly remaining: readonly ShipClass[];
  readonly shots: readonly Shot[];
}

/** Full truth about a match. */
export interface Match {
  readonly boards: readonly [Board, Board];
  readonly rules: MatchRules;
  /** Player who fires next. */
  readonly turn: PlayerIndex;
  readonly winner: PlayerIndex | null;
}

/** Everything one player may know about a match. Screens draw this, and an online server sends nothing else. */
export interface MatchView {
  readonly viewer: PlayerIndex;
  readonly rules: MatchRules;
  readonly turn: PlayerIndex;
  readonly winner: PlayerIndex | null;
  /** The viewer's own waters, in full. */
  readonly own: Board;
  /** The opponent's waters, as far as the viewer's shots have revealed them. */
  readonly enemy: PublicBoardView;
  /** Where the winner's ships lay, so the loser can see what they missed. Empty until the match is over. */
  readonly winningFleet: readonly Placement[];
}
