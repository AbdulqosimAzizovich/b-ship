import { randomInt, randomUUID } from 'node:crypto';
import { opponentOf, type MatchRules, type PlayerIndex } from '../src/engine';
import {
  CODE_ALPHABET, CODE_LENGTH, readClientMessage,
  type ClientMessage, type FiredShot, type Refusal, type ServerMessage,
} from '../src/online/protocol';
import { choiceOf, endOf, isGone, isNewer, isPresent, minutes, standingOf, viewOf, type Charter, type Seat, type Standing } from './room';
import { BRISK, insist, readCopy, writeCopy, type Copy, type Store } from './store';

/** A room nobody has acted in for this long is closed. */
const IDLE_MINUTES = 60;
const MAX_ROOMS = 1000;
/** How often a server looks for news from an opponent connected to another one, in milliseconds. */
const LOOK_EVERY = 1_000;
/** After so many looks, a server says once more that the players connected to it are present. */
const VOUCH_AFTER = 15;
/** How long its word counts, in milliseconds. A server that stops cannot say that its players are gone. */
const WORD_COUNTS = 45_000;
const PLAYERS = [0, 1] as const;

/** The server's end of one player's connection, whatever carries it. */
export interface Link {
  send(message: ServerMessage): void;
  close(): void;
}

/** A connection that holds a seat, and what its player has been shown so far. */
interface Line {
  readonly link: Link;
  /** The seat as this connection took it. Once somebody else claims it, the line has no say any more. */
  readonly seat: Pick<Seat, 'token' | 'claim'>;
  welcomed: boolean;
  round: number;
  steps: number;
}

const holds = ({ seat }: Line, current: Seat | null) => current?.claim === seat.claim && current.token === seat.token;
const dismiss = (link: Link, reason: Refusal) => {
  link.send({ type: 'refused', reason });
  link.close();
};

/** One server's copy of a room, together with the players connected to this server. */
class Room {
  private readonly seats: [Seat | null, Seat | null] = [null, null];
  private readonly lines: [Line | null, Line | null] = [null, null];
  /** Seats whose player is connected here, until everybody has heard the last of it. Only their copies are written here. */
  private readonly ours: [boolean, boolean];
  /** Rings when a player's time runs out, or everybody's. */
  private alarm?: ReturnType<typeof setTimeout>;
  private readonly watch?: ReturnType<typeof setInterval>;
  private looks = 0;
  private looking = false;
  /** Exchanges with the store, one after another, so that an old copy never overtakes a new one. */
  private errands: Promise<boolean> = Promise.resolve(true);

  constructor(
    readonly charter: Charter,
    isNew: boolean,
    private readonly store: Store | null,
    private readonly onClose: () => void,
  ) {
    this.ours = [isNew, isNew];
    if (store) this.watch = setInterval(() => void this.lookAround(), LOOK_EVERY);
  }

  /** Everybody has left, or nobody has done anything for too long. */
  get isOver(): boolean {
    const now = Date.now();
    return now >= this.idleEnd || this.seats.every((seat) => isGone(seat, now));
  }

  /** Where the owner of a token sits. */
  find(token: string): PlayerIndex | null {
    const now = Date.now();
    return PLAYERS.find((index) => this.seats[index]?.token === token && !isGone(this.seats[index], now)) ?? null;
  }

  isEmpty(index: PlayerIndex): boolean {
    return !isPresent(this.seats[index], Date.now());
  }

  /** Gives a free seat to a new player. Returns which one, or null when there is none. */
  take(name: string): PlayerIndex | null {
    const now = Date.now();
    // After a battle the empty seat belongs to the player who left it, so nobody new walks into the result.
    if (this.standing(now).stage !== 'lobby') return null;
    const index = isGone(this.seats[0], now) ? 0 : 1;
    const other = this.seats[opponentOf(index)];
    this.write(index, {
      token: randomUUID(), name: name || `Player ${index + 1}`, until: this.wordUntil(now), acted: now,
      claim: this.nextClaim(index, now), version: 0,
      // A new opponent means a new round, so ships placed against the last one are taken back.
      round: other ? other.round + 1 : 0, fleet: [], shots: [], again: false,
    });
    return index;
  }

  /** Returns a seat to its owner. */
  reclaim(index: PlayerIndex): void {
    const now = Date.now();
    this.write(index, { ...this.seats[index]!, until: this.wordUntil(now), claim: this.nextClaim(index, now), version: 0 });
  }

  /** Puts a connection in the seat it has just claimed. It hears nothing before it is welcomed. */
  connect(index: PlayerIndex, link: Link): void {
    const old = this.lines[index];
    this.lines[index] = { link, seat: this.seats[index]!, welcomed: false, round: 0, steps: 0 };
    if (old) dismiss(old.link, 'replaced');
  }

  welcome(index: PlayerIndex, link: Link, origins: readonly string[]): void {
    const line = this.lines[index];
    if (line?.link !== link) return;
    line.welcomed = true;
    link.send({ type: 'seated', code: this.charter.code, token: this.seats[index]!.token, origins });
    this.report(index);
  }

  handle(index: PlayerIndex, link: Link, message: ClientMessage): void {
    // Only the connection holding the seat may act: a replaced one can still have messages under way.
    if (this.lines[index]?.link !== link) return;
    const now = Date.now();
    const choice = choiceOf(message, index, this.charter, this.seats, now, this.standing(now));
    // Whatever makes no sense right now comes from a screen that is out of step, so put that right.
    if (!choice) return this.report(index);
    if (message.type === 'leave') this.lines[index] = null;
    this.change(index, { ...choice, acted: now });
  }

  /** The connection ended. The seat is kept for a while, unless the player gave it up. */
  async lose(index: PlayerIndex, link: Link): Promise<void> {
    const line = this.lines[index];
    if (line?.link === link) {
      this.lines[index] = null;
      if (this.store) {
        // The player may already be back, connected to another server, which then has the last word.
        this.ours[index] = false;
        await insist(() => this.share(index));
      }
      if (holds(line, this.seats[index])) this.change(index, { until: Date.now() });
    }
    if (!this.store) return;
    // The other servers may still have to hear of it, and of what the player did last.
    await insist(() => this.share(index));
    if (!this.lines[index]) this.ours[index] = false;
  }

  /**
   * Brings this server and the store into step: takes in what is new there, passes on what is new here.
   * Tells whether they are.
   */
  share(...indexes: readonly PlayerIndex[]): Promise<boolean> {
    const { store, charter } = this;
    if (!store) return this.errands;
    const compare = async () => {
      const copies: [Copy | null, Copy | null] = [null, null];
      await Promise.all(indexes.map(async (index) => { copies[index] = await readCopy(store, charter.code, index); }));
      this.learn(copies);
      const behind = indexes.filter((index) => {
        const own = this.seats[index];
        const copy = copies[index];
        return this.ours[index] && (!copy || (own && isNewer(own, copy.seat)));
      });
      await Promise.all(behind.map((index) => writeCopy(store, index, { charter, seat: this.seats[index] })));
      // The store does not say when it fails, so whatever was written is read once more.
      return behind.length === 0 && indexes.every((index) => copies[index] !== null);
    };
    return (this.errands = this.errands.then(() => insist(compare, BRISK)));
  }

  /** Takes in the seats as other servers left them, wherever theirs is the later word. */
  learn(copies: readonly (Copy | null)[]): void {
    let isNews = false;
    for (const index of PLAYERS) {
      const seat = copies[index]?.seat;
      if (!seat || !isNewer(seat, this.seats[index])) continue;
      const line = this.lines[index];
      if (line && !holds(line, seat)) {
        this.lines[index] = null;
        dismiss(line.link, seat.token === this.seats[index]?.token ? 'replaced' : 'room-full');
      }
      this.seats[index] = seat;
      this.ours[index] = false;
      isNews = true;
    }
    if (isNews) this.report();
  }

  close(reason: Refusal): void {
    clearTimeout(this.alarm);
    clearInterval(this.watch);
    this.onClose();
    for (const index of PLAYERS) {
      const line = this.lines[index];
      this.lines[index] = null;
      if (line) dismiss(line.link, reason);
    }
  }

  private standing(now: number): Standing {
    return standingOf(this.charter, this.seats, now);
  }

  /** When the room closes unless somebody does something before. */
  private get idleEnd(): number {
    return Math.max(...this.seats.map((seat) => seat?.acted ?? 0)) + minutes(IDLE_MINUTES);
  }

  /** How long a player connected here counts as present if this server says no more. On its own, it always notices them leave. */
  private wordUntil(now: number): number {
    return this.store ? now + WORD_COUNTS : Infinity;
  }

  /** Later than any claim made before, even if another server's clock runs ahead. */
  private nextClaim(index: PlayerIndex, now: number): number {
    return Math.max(now, (this.seats[index]?.claim ?? 0) + 1);
  }

  private write(index: PlayerIndex, seat: Seat): void {
    this.seats[index] = seat;
    this.ours[index] = true;
  }

  private change(index: PlayerIndex, change: Partial<Seat>): void {
    this.revise(index, change);
    this.report();
  }

  private revise(index: PlayerIndex, change: Partial<Seat>): void {
    const seat = this.seats[index]!;
    this.write(index, { ...seat, ...change, version: seat.version + 1 });
    void this.share(index);
  }

  /** Looks for news from other servers, as long as there is somebody here to tell. */
  private async lookAround(): Promise<void> {
    const here = PLAYERS.filter((index) => this.lines[index]);
    if (!here.length) return;
    if (++this.looks % VOUCH_AFTER === 0) for (const index of here) this.revise(index, { until: this.wordUntil(Date.now()) });
    if (this.looking) return;
    this.looking = true;
    const isInStep = await this.errands;
    await this.share(...PLAYERS.filter((index) => !isInStep || !this.lines[index]));
    this.looking = false;
  }

  /** Tells the players here how things stand. `sync` names one whose screen must start afresh. */
  private report(sync?: PlayerIndex): void {
    if (this.isOver) return this.close('closed');
    const now = Date.now();
    const standing = this.standing(now);
    for (const index of PLAYERS) this.tell(index, standing, now, index === sync);

    // For players who are not connected here, time alone can make a difference.
    const turns = PLAYERS.flatMap((index) => {
      const seat = this.seats[index];
      if (!seat || this.lines[index] || isGone(seat, now)) return [];
      return isPresent(seat, now) ? seat.until : endOf(seat);
    });
    clearTimeout(this.alarm);
    this.alarm = setTimeout(() => this.report(), Math.min(this.idleEnd, ...turns) - now);
  }

  private tell(index: PlayerIndex, standing: Standing, now: number, sync: boolean): void {
    const line = this.lines[index];
    if (!line?.welcomed) return;
    const { round, steps } = standing;
    const say = (step?: number, shot?: FiredShot) => line.link.send({
      type: 'room',
      room: viewOf(index, this.charter, this.seats, now, standing, step),
      ...(shot ? { shot } : {}),
      ...(sync ? { sync: true } : {}),
    });
    // Several shots can come in together from another server. They are still shown one by one.
    const seen = line.round === round ? line.steps : 0;
    line.round = round;
    line.steps = steps.length;
    if (sync || seen >= steps.length) say();
    else for (let step = seen; step < steps.length; step++) say(step, steps[step]!.shot);
  }
}

interface Place {
  readonly room: Room;
  readonly seat: PlayerIndex;
}

/** Every open room, and the way into them. Knows nothing about sockets. */
export class Rooms {
  private readonly rooms = new Map<string, Room>();

  /** `origins` lists addresses other computers can use to reach this server. */
  constructor(
    private readonly origins: () => readonly string[] = () => [],
    private readonly store: Store | null = null,
  ) {}

  get size(): number {
    return this.rooms.size;
  }

  /** Serves one connection from its first message to its end. */
  connect(link: Link): { receive(text: string): void; end(): Promise<void> } {
    const { store } = this;
    let place: Place | null = null;
    let entering: Promise<void> | null = null;
    /** What the player says while the seat is still being looked for. */
    const early: ClientMessage[] = [];

    const act = ({ room, seat }: Place, message: ClientMessage) => {
      room.handle(seat, link, message);
      if (message.type === 'leave') link.close();
    };
    const enter = async (first: ClientMessage) => {
      if (store && 'code' in first) await this.fetch(store, first.code);
      const found = this.admit(first);
      if (!found) return link.close();
      if (typeof found === 'string') return dismiss(link, found);
      const { room, seat } = found;
      room.connect(seat, link);
      // The other servers hear of it first: the player's old connection may end the moment this one is welcome.
      if (store) await insist(() => room.share(...PLAYERS));
      room.welcome(seat, link, this.origins());
      place = found;
      for (const message of early) act(found, message);
    };

    return {
      receive: (text) => {
        const message = readClientMessage(text);
        if (!message) link.close();
        else if (place) act(place, message);
        else if (entering) early.push(message);
        else entering = enter(message).catch(() => link.close());
      },
      end: async () => {
        if (!place) await entering;
        await place?.room.lose(place.seat, link);
      },
    };
  }

  /** Closes every room, for a server that is shutting down. */
  close(): void {
    for (const room of [...this.rooms.values()]) room.close('closed');
  }

  /** Finds a seat for whoever is at the door, or a reason to turn them away. */
  private admit(message: ClientMessage): Place | Refusal | null {
    switch (message.type) {
      case 'create': {
        const room = this.open(message.rules);
        return room ? { room, seat: room.take(message.name)! } : 'server-full';
      }
      case 'join': {
        const room = this.rooms.get(message.code);
        if (!room) return 'unknown-room';
        const old = message.token ? room.find(message.token) : null;
        if (old !== null && room.isEmpty(old)) {
          room.reclaim(old);
          return { room, seat: old };
        }
        const seat = room.take(message.name);
        return seat === null ? 'room-full' : { room, seat };
      }
      case 'resume': {
        const room = this.rooms.get(message.code);
        const seat = room?.find(message.token) ?? null;
        if (!room || seat === null) return 'closed';
        room.reclaim(seat);
        return { room, seat };
      }
      default:
        return null;
    }
  }

  private open(rules: MatchRules): Room | null {
    if (this.rooms.size >= MAX_ROOMS) return null;
    let code: string;
    do {
      code = Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
    } while (this.rooms.has(code));
    return this.keep({ code, rules, opener: randomInt(2) as PlayerIndex }, true);
  }

  private keep(charter: Charter, isNew: boolean): Room {
    const { code } = charter;
    const room: Room = new Room(charter, isNew, this.store, () => {
      if (this.rooms.get(code) === room) this.rooms.delete(code);
    });
    this.rooms.set(code, room);
    return room;
  }

  /** Brings this server's copy of a room up to date, or gets one if there is such a room. */
  private async fetch(store: Store, code: string): Promise<void> {
    await insist(async () => {
      const copies = await Promise.all(PLAYERS.map((index) => readCopy(store, code, index)));
      const charter = copies.find((copy) => copy !== null)?.charter;
      if (charter) (this.rooms.get(code) ?? this.keep(charter, false)).learn(copies);
      return !copies.includes(null);
    });
    const room = this.rooms.get(code);
    if (room?.isOver) room.close('closed');
  }
}
