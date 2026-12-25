import {
  BOARD_SIZE, FLEETS, FLEET_SIZE, SHIPS, isCell,
  type CellIndex, type MatchRules, type MatchView, type Placement, type PlayerIndex, type Shot,
} from '../engine';

/* What browser and server say to each other. Both sides import this file, so it stays free of either. */

/** Where the server listens for players. Vercel runs the function in api/ws.js at this address. */
export const SOCKET_PATH = '/api/ws';
/** The server speaks at least this often, so silence means a dead connection. */
export const BEAT_SECONDS = 15;
/** How long a match waits for a player whose connection dropped. */
export const RETURN_MINUTES = 3;
export const NAME_LIMIT = 16;

export const CODE_LENGTH = 5;
/** Leaves out 0, 1, I, L and O, which are easily misread. */
export const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

/** lobby: one seat is free. deploy: both place ships. battle: shots are exchanged. over: the match has a winner. */
export type RoomStage = 'lobby' | 'deploy' | 'battle' | 'over';

export interface Rival {
  readonly name: string;
  /** away: the connection dropped and may return. gone: they left for good. */
  readonly state: 'present' | 'away' | 'gone';
  /** Fleet confirmed during deployment, or a rematch wanted after the battle. */
  readonly ready: boolean;
}

/** A room as one of its two players may see it. */
export interface RoomView {
  readonly code: string;
  readonly stage: RoomStage;
  readonly rules: MatchRules;
  readonly seat: PlayerIndex;
  readonly name: string;
  readonly ready: boolean;
  /** This player's own fleet, once confirmed. */
  readonly fleet: readonly Placement[];
  /** Null until somebody has joined. */
  readonly rival: Rival | null;
  readonly match: MatchView | null;
}

export interface FiredShot extends Shot {
  readonly attacker: PlayerIndex;
}

export interface RoomUpdate {
  readonly room: RoomView;
  /** The shot that brought the change about, if one did. */
  readonly shot?: FiredShot;
  /** Drop whatever is on screen and show this instead. */
  readonly sync?: boolean;
}

export type Refusal = 'unknown-room' | 'room-full' | 'server-full' | 'closed' | 'replaced';

export type ServerMessage =
  /** `token` proves who holds the seat. `origins` are addresses other computers can use to reach this server. */
  | { readonly type: 'seated'; readonly code: string; readonly token: string; readonly origins: readonly string[] }
  | ({ readonly type: 'room' } & RoomUpdate)
  | { readonly type: 'refused'; readonly reason: Refusal }
  /** `renew`: the host will cut this connection before long, so the browser should open the next one. */
  | { readonly type: 'beat'; readonly renew?: true };

export type ClientMessage =
  | { readonly type: 'create'; readonly name: string; readonly rules: MatchRules }
  /** A token from an earlier visit reclaims that seat if nobody is sitting in it. */
  | { readonly type: 'join'; readonly name: string; readonly code: string; readonly token?: string }
  | { readonly type: 'resume'; readonly code: string; readonly token: string }
  | { readonly type: 'deploy'; readonly fleet: readonly Placement[] }
  | { readonly type: 'fire'; readonly cell: CellIndex }
  | { readonly type: 'rematch' }
  | { readonly type: 'leave' };

/** Turns typed or pasted text into a room code: capitals only, nothing a code never contains. */
export const cleanCode = (text: string): string =>
  [...text.toUpperCase()].filter((char) => CODE_ALPHABET.includes(char)).join('').slice(0, CODE_LENGTH);

export const cleanName = (text: string): string =>
  [...text.replace(/\p{C}/gu, '').replace(/\s+/g, ' ').trim()].slice(0, NAME_LIMIT).join('').trim();

type Raw = Readonly<Record<string, unknown>>;
const isRaw = (value: unknown): value is Raw => typeof value === 'object' && value !== null;
const isText = (value: unknown, limit: number): value is string => typeof value === 'string' && value.length <= limit;
const isCoordinate = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < BOARD_SIZE;

function readRules(value: unknown): MatchRules | null {
  if (!isRaw(value) || typeof value.fleet !== 'string' || !Object.hasOwn(FLEETS, value.fleet)) return null;
  if (typeof value.noTouching !== 'boolean') return null;
  return { fleet: value.fleet as MatchRules['fleet'], noTouching: value.noTouching };
}

function readPlacement(value: unknown): Placement | null {
  if (!isRaw(value)) return null;
  const { ship, row, col, orientation } = value;
  if (typeof ship !== 'string' || !Object.hasOwn(SHIPS, ship) || !isCoordinate(row) || !isCoordinate(col)) return null;
  if (orientation !== 'horizontal' && orientation !== 'vertical') return null;
  return { ship: ship as Placement['ship'], row, col, orientation };
}

/** Reads what a browser sent. Anyone can send anything, so whatever is not a well-formed message becomes null. */
export function readClientMessage(text: string): ClientMessage | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRaw(value)) return null;
  const { type, name, code, token } = value;
  switch (type) {
    case 'create': {
      const rules = readRules(value.rules);
      return rules && isText(name, 200) ? { type, name: cleanName(name), rules } : null;
    }
    case 'join':
      if (!isText(name, 200) || !isText(code, 20)) return null;
      return { type, name: cleanName(name), code: cleanCode(code), ...(isText(token, 64) ? { token } : {}) };
    case 'resume':
      return isText(code, 20) && isText(token, 64) ? { type, code: cleanCode(code), token } : null;
    case 'deploy': {
      if (!Array.isArray(value.fleet) || value.fleet.length !== FLEET_SIZE) return null;
      const fleet = value.fleet.map(readPlacement);
      return fleet.includes(null) ? null : { type, fleet: fleet as Placement[] };
    }
    case 'fire':
      return typeof value.cell === 'number' && isCell(value.cell) ? { type, cell: value.cell } : null;
    case 'rematch':
    case 'leave':
      return { type };
    default:
      return null;
  }
}
