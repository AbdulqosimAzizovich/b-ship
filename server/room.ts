import {
  createMatch, fire, isFleetReady, isOpen, opponentOf, viewFor,
  type CellIndex, type Match, type MatchRules, type Placement, type PlayerIndex,
} from '../src/engine';
import {
  RETURN_MINUTES, type ClientMessage, type FiredShot, type RoomStage, type RoomView,
} from '../src/online/protocol';

/*
 * What a room is made of, free of clocks and connections.
 *
 * Each seat records one player's own choices, and everything else follows from the two records:
 * the stage, whose turn it is, both boards. So any server that has read them can carry on with
 * the match, and two servers never need to write the same record.
 */

export const minutes = (count: number): number => count * 60_000;

/** What was settled when the room opened. */
export interface Charter {
  readonly code: string;
  readonly rules: MatchRules;
  /** A coin decides who fires first. After that the players take turns, round by round. */
  readonly opener: PlayerIndex;
}

export interface Seat {
  /** Proves who the seat belongs to. */
  readonly token: string;
  readonly name: string;
  /** Until when the player counts as present. From then on they have a few minutes to come back. */
  readonly until: number;
  /** When the player last did something. */
  readonly acted: number;
  /** When the current connection took the seat. The latest one holds it. */
  readonly claim: number;
  /** Counts the changes made under one claim. */
  readonly version: number;
  /** The round the choices below belong to. In any later round they count for nothing. */
  readonly round: number;
  /** Empty until confirmed. */
  readonly fleet: readonly Placement[];
  readonly shots: readonly CellIndex[];
  /** Wants another round after this one. */
  readonly again: boolean;
}

export type Seats = readonly [Seat | null, Seat | null];

/** Where a room stands at one moment. */
export interface Standing {
  readonly stage: RoomStage;
  readonly round: number;
  /** The round so far: the match before the first shot, then after each one. Empty until both fleets are placed. */
  readonly steps: readonly { readonly match: Match; readonly shot?: FiredShot }[];
}

export const isPresent = (seat: Seat | null, now: number): boolean => seat !== null && now < seat.until;

/** When a seat is given up unless its player is heard of before. */
export const endOf = (seat: Seat): number => seat.until + minutes(RETURN_MINUTES);

export const isGone = (seat: Seat | null, now: number): boolean => !seat || now >= endOf(seat);

/** Of two copies of a seat, tells whether the first is the one that counts. */
export function isNewer(copy: Seat, than: Seat | null): boolean {
  if (!than) return true;
  if (copy.claim !== than.claim) return copy.claim > than.claim;
  // Two players who took a free seat in the same instant: any rule will do, as long as every server applies it.
  if (copy.token !== than.token) return copy.token > than.token;
  return copy.version > than.version;
}

const hasPlaced = (seat: Seat, round: number) => seat.round === round && seat.fleet.length > 0;

export function standingOf({ rules, opener }: Charter, [host, guest]: Seats, now: number): Standing {
  if (!host || !guest) return { stage: 'lobby', round: (host ?? guest)?.round ?? 0, steps: [] };
  const agreed = host.round === guest.round && host.again && guest.again;
  const round = Math.max(host.round, guest.round) + (agreed ? 1 : 0);
  const quitter: PlayerIndex | null = isGone(host, now) ? 0 : isGone(guest, now) ? 1 : null;
  if (!hasPlaced(host, round) || !hasPlaced(guest, round)) {
    return { stage: quitter === null ? 'deploy' : 'lobby', round, steps: [] };
  }

  let match = createMatch([host.fleet, guest.fleet], rules, ((opener + round) % 2) as PlayerIndex);
  const steps: { match: Match; shot?: FiredShot }[] = [{ match }];
  const waiting = [host.shots.values(), guest.shots.values()] as const;
  while (match.winner === null) {
    const attacker = match.turn;
    const next = waiting[attacker].next();
    if (next.done) break;
    // Seats outlive an update of the server. One from before may hold a shot that the rules no longer allow.
    if (!isOpen(match.boards[opponentOf(attacker)], next.value, rules)) continue;
    const { match: after, shot } = fire(match, next.value);
    match = after;
    steps.push({ match, shot: { ...shot, attacker } });
  }
  // Leaving in the middle of a battle hands the opponent the win.
  if (match.winner === null && quitter !== null) {
    match = { ...match, winner: opponentOf(quitter) };
    steps[steps.length - 1] = { ...steps.at(-1), match };
  }
  return { stage: match.winner === null ? 'battle' : 'over', round, steps };
}

/** What a message changes about its sender's seat, or null when the rules do not allow it at this point. */
export function choiceOf(
  message: ClientMessage, index: PlayerIndex, { rules }: Charter, seats: Seats, now: number, standing: Standing,
): Partial<Seat> | null {
  const { stage, round, steps } = standing;
  const seat = seats[index];
  const match = steps.at(-1)?.match;
  if (!seat) return null;
  switch (message.type) {
    case 'deploy':
      if (stage !== 'deploy' || hasPlaced(seat, round) || !isFleetReady(message.fleet, rules)) return null;
      return { round, fleet: message.fleet, shots: [], again: false };
    case 'fire':
      if (stage !== 'battle' || match?.turn !== index) return null;
      return isOpen(match.boards[opponentOf(index)], message.cell, rules) ? { shots: [...seat.shots, message.cell] } : null;
    case 'rematch':
      return stage === 'over' && !isGone(seats[opponentOf(index)], now) ? { again: true } : null;
    case 'leave':
      // So long ago that there is no coming back.
      return { until: 0 };
    default:
      return null;
  }
}

/**
 * The room as one player may see it, by default as it stands and otherwise after an earlier step.
 * The opponent's side passes through `viewFor`, so their ships never leave the server before they are sunk
 * or have won the match.
 */
export function viewOf(
  index: PlayerIndex, { code, rules }: Charter, seats: Seats, now: number, standing: Standing, step = standing.steps.length - 1,
): RoomView {
  const { round, steps } = standing;
  const own = seats[index]!;
  const other = seats[opponentOf(index)];
  const stage = step < steps.length - 1 ? 'battle' : standing.stage;
  const isReady = (seat: Seat) => (stage === 'over' ? seat.again : stage === 'deploy' && hasPlaced(seat, round));
  const gone = isGone(other, now);
  const state = gone ? 'gone' : isPresent(other, now) ? 'present' : 'away';
  return {
    code,
    stage,
    rules,
    seat: index,
    name: own.name,
    ready: isReady(own),
    fleet: stage !== 'lobby' && hasPlaced(own, round) ? own.fleet : [],
    rival: other && {
      name: other.name,
      state,
      ready: !gone && isReady(other),
    },
    match: steps[step] ? viewFor(steps[step].match, index) : null,
  };
}
