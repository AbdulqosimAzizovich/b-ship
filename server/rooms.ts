import { randomInt, randomUUID } from 'node:crypto';
import {
  createMatch, fire, isFleetReady, opponentOf, viewFor, wasAttacked,
  type CellIndex, type Match, type MatchRules, type Placement, type PlayerIndex,
} from '../src/engine';
import {
  CODE_ALPHABET, CODE_LENGTH, RETURN_MINUTES, readClientMessage,
  type ClientMessage, type FiredShot, type Refusal, type RoomStage, type RoomView, type ServerMessage,
} from '../src/online/protocol';

/** A room nobody has acted in for this long is closed. */
const IDLE_MINUTES = 60;
const MAX_ROOMS = 1000;
const minutes = (count: number) => count * 60_000;

/** The server's end of one player's connection, whatever carries it. */
export interface Link {
  send(message: ServerMessage): void;
  close(): void;
}

interface Seat {
  readonly token: string;
  readonly name: string;
  /** Null while the connection is down. */
  link: Link | null;
  fleet: readonly Placement[];
  ready: boolean;
  /** Gives the seat up unless the player returns in time. */
  absence?: ReturnType<typeof setTimeout>;
}

/**
 * Two seats and the one true state of their match. Players only ever receive `viewFor`,
 * so an opponent's ships never leave the server before they are sunk.
 */
class Room {
  readonly seats: [Seat | null, Seat | null] = [null, null];
  private stage: RoomStage = 'lobby';
  private match: Match | null = null;
  /** A coin decides who fires first. After that the players take turns. */
  private firstTurn = randomInt(2) as PlayerIndex;
  /** Name of the player who last gave up a seat. */
  private departed: string | null = null;
  private idle?: ReturnType<typeof setTimeout>;

  constructor(
    readonly code: string,
    private readonly rules: MatchRules,
    private readonly onEmpty: () => void,
  ) {
    this.touch();
  }

  /** Seats a new player and returns where they sit, or null when both seats are taken. */
  take(name: string, link: Link): PlayerIndex | null {
    const index = this.seats[0] === null ? 0 : this.seats[1] === null ? 1 : null;
    // After a battle the empty seat belongs to the player who left it, so nobody new walks into the result.
    if (index === null || this.stage === 'over') return null;
    this.seats[index] = { token: randomUUID(), name: name || `Player ${index + 1}`, link, fleet: [], ready: false };
    this.departed = null;
    if (this.seats[opponentOf(index)]) this.stage = 'deploy';
    this.touch();
    return index;
  }

  find(token: string): PlayerIndex | null {
    const index = this.seats.findIndex((seat) => seat?.token === token);
    return index < 0 ? null : (index as PlayerIndex);
  }

  /** Hands a seat to its owner's new connection. */
  reclaim(index: PlayerIndex, link: Link): void {
    const seat = this.seats[index];
    if (!seat) return;
    clearTimeout(seat.absence);
    const old = seat.link;
    seat.link = link;
    if (old) {
      old.send({ type: 'refused', reason: 'replaced' });
      old.close();
    }
  }

  /** Tells both players how things stand. `sync` names a player whose screen must start afresh. */
  report(shot?: FiredShot, sync?: PlayerIndex): void {
    this.seats.forEach((seat, i) => {
      const index = i as PlayerIndex;
      seat?.link?.send({
        type: 'room',
        room: this.viewOf(seat, index),
        ...(shot ? { shot } : {}),
        ...(sync === index ? { sync: true } : {}),
      });
    });
  }

  handle(index: PlayerIndex, link: Link, message: ClientMessage): void {
    // Only the connection holding the seat may act: a replaced one can still have messages under way.
    if (this.seats[index]?.link !== link) return;
    this.touch();
    switch (message.type) {
      case 'deploy':
        return this.deploy(index, message.fleet);
      case 'fire':
        return this.fire(index, message.cell);
      case 'rematch':
        return this.rematch(index);
      case 'leave':
        return this.vacate(index);
      default:
        // Taking a seat twice makes no sense; put the player's screen right and carry on.
        return this.report(undefined, index);
    }
  }

  /** The connection dropped. The seat is kept for a while. */
  lose(index: PlayerIndex, link: Link): void {
    const seat = this.seats[index];
    if (!seat || seat.link !== link) return;
    seat.link = null;
    seat.absence = setTimeout(() => this.vacate(index), minutes(RETURN_MINUTES));
    this.report();
  }

  close(reason: Refusal): void {
    clearTimeout(this.idle);
    const seats = [...this.seats];
    this.seats[0] = this.seats[1] = null;
    for (const seat of seats) {
      clearTimeout(seat?.absence);
      seat?.link?.send({ type: 'refused', reason });
      seat?.link?.close();
    }
    this.onEmpty();
  }

  private touch(): void {
    clearTimeout(this.idle);
    this.idle = setTimeout(() => this.close('closed'), minutes(IDLE_MINUTES));
  }

  private viewOf(seat: Seat, index: PlayerIndex): RoomView {
    const other = this.seats[opponentOf(index)];
    return {
      code: this.code,
      stage: this.stage,
      rules: this.rules,
      seat: index,
      name: seat.name,
      ready: seat.ready,
      fleet: seat.fleet,
      rival: other
        ? { name: other.name, state: other.link ? 'present' : 'away', ready: other.ready }
        : this.departed === null ? null : { name: this.departed, state: 'gone', ready: false },
      match: this.match && viewFor(this.match, index),
    };
  }

  private deploy(index: PlayerIndex, fleet: readonly Placement[]): void {
    const seat = this.seats[index];
    if (!seat || this.stage !== 'deploy' || seat.ready || !isFleetReady(fleet, this.rules)) return this.report(undefined, index);
    seat.fleet = fleet;
    seat.ready = true;
    const [first, second] = this.seats;
    if (first?.ready && second?.ready) {
      this.match = createMatch([first.fleet, second.fleet], this.rules, this.firstTurn);
      this.stage = 'battle';
      first.ready = second.ready = false;
    }
    this.report();
  }

  private fire(index: PlayerIndex, cell: CellIndex): void {
    const { match } = this;
    if (this.stage !== 'battle' || match?.turn !== index || wasAttacked(match.boards[opponentOf(index)], cell)) {
      return this.report(undefined, index);
    }
    const next = fire(match, cell);
    this.match = next.match;
    if (next.match.winner !== null) this.stage = 'over';
    this.report({ ...next.shot, attacker: index });
  }

  private rematch(index: PlayerIndex): void {
    const seat = this.seats[index];
    const other = this.seats[opponentOf(index)];
    if (!seat || !other || this.stage !== 'over') return this.report(undefined, index);
    seat.ready = true;
    if (other.ready) {
      this.stage = 'deploy';
      this.match = null;
      this.firstTurn = opponentOf(this.firstTurn);
      for (const player of [seat, other]) {
        player.ready = false;
        player.fleet = [];
      }
    }
    this.report();
  }

  /** A player gives up their seat. In battle that hands the opponent the win. */
  private vacate(index: PlayerIndex): void {
    const seat = this.seats[index];
    const other = this.seats[opponentOf(index)];
    if (!seat) return;
    clearTimeout(seat.absence);
    this.seats[index] = null;
    this.departed = seat.name;
    if (!other) return this.close('closed');
    if (this.stage === 'battle' && this.match) {
      this.match = { ...this.match, winner: opponentOf(index) };
      this.stage = 'over';
    } else if (this.stage === 'deploy') {
      this.stage = 'lobby';
      other.ready = false;
      other.fleet = [];
    }
    this.report();
  }
}

/** Every open room, and the way into them. Knows nothing about sockets. */
export class Rooms {
  private readonly rooms = new Map<string, Room>();

  /** `origins` lists addresses other computers can use to reach this server. */
  constructor(private readonly origins: () => readonly string[] = () => []) {}

  get size(): number {
    return this.rooms.size;
  }

  /** Serves one connection from its first message to its end. */
  connect(link: Link): { receive(text: string): void; end(): void } {
    let place: { room: Room; seat: PlayerIndex } | null = null;

    const refuse = (reason: Refusal) => {
      link.send({ type: 'refused', reason });
      link.close();
    };
    const settle = (room: Room, seat: PlayerIndex) => {
      place = { room, seat };
      link.send({ type: 'seated', code: room.code, token: room.seats[seat]!.token, origins: this.origins() });
      room.report(undefined, seat);
    };
    const enter = (message: ClientMessage) => {
      switch (message.type) {
        case 'create': {
          const room = this.open(message.rules);
          if (!room) return refuse('server-full');
          return settle(room, room.take(message.name, link)!);
        }
        case 'join': {
          const room = this.rooms.get(message.code);
          if (!room) return refuse('unknown-room');
          const old = message.token ? room.find(message.token) : null;
          if (old !== null && room.seats[old]?.link === null) {
            room.reclaim(old, link);
            return settle(room, old);
          }
          const seat = room.take(message.name, link);
          return seat === null ? refuse('room-full') : settle(room, seat);
        }
        case 'resume': {
          const room = this.rooms.get(message.code);
          const seat = room?.find(message.token) ?? null;
          if (!room || seat === null) return refuse('closed');
          room.reclaim(seat, link);
          return settle(room, seat);
        }
        default:
          return link.close();
      }
    };

    return {
      receive: (text) => {
        const message = readClientMessage(text);
        if (!message) return link.close();
        if (!place) return enter(message);
        place.room.handle(place.seat, link, message);
        if (message.type === 'leave') {
          place = null;
          link.close();
        }
      },
      end: () => {
        place?.room.lose(place.seat, link);
        place = null;
      },
    };
  }

  /** Closes every room, for a server that is shutting down. */
  close(): void {
    for (const room of [...this.rooms.values()]) room.close('closed');
  }

  private open(rules: MatchRules): Room | null {
    if (this.rooms.size >= MAX_ROOMS) return null;
    let code: string;
    do {
      code = Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
    } while (this.rooms.has(code));
    const room = new Room(code, rules, () => this.rooms.delete(code));
    this.rooms.set(code, room);
    return room;
  }
}
