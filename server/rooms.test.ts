import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createRng, opponentOf, randomFleet, shipCells, surroundingCells, type MatchRules, type Placement, type PlayerIndex,
} from '../src/engine';
import { RETURN_MINUTES, type ClientMessage, type RoomUpdate, type ServerMessage } from '../src/online/protocol';
import { Rooms, type Link } from './rooms';

const RULES: MatchRules = { fleet: 'patrol', noTouching: true };
const MINUTE = 60_000;

/** A player at the far end of a connection, remembering everything the server told them. */
class Player {
  readonly heard: ServerMessage[] = [];
  closed = false;
  private readonly conversation;
  private readonly link: Link;

  constructor(rooms: Rooms) {
    this.link = { send: (message) => this.heard.push(message), close: () => this.hangUp() };
    this.conversation = rooms.connect(this.link);
  }
  say(message: ClientMessage | string): this {
    this.conversation.receive(typeof message === 'string' ? message : JSON.stringify(message));
    return this;
  }
  hangUp(): void {
    if (this.closed) return;
    this.closed = true;
    this.conversation.end();
  }
  get updates(): RoomUpdate[] {
    return this.heard.filter((message) => message.type === 'room');
  }
  get last(): RoomUpdate {
    return this.updates.at(-1)!;
  }
  get room() {
    return this.last.room;
  }
  get ticket() {
    return this.heard.findLast((message) => message.type === 'seated')!;
  }
  get refusal() {
    return this.heard.findLast((message) => message.type === 'refused')?.reason;
  }
}

const fleetOf = (seed: number, rules = RULES) => randomFleet(createRng(seed), rules);
const FLEETS: readonly [Placement[], Placement[]] = [fleetOf(1), fleetOf(2)];

let rooms: Rooms;
beforeEach(() => {
  vi.useFakeTimers();
  rooms = new Rooms(() => ['http://192.168.1.5:3000']);
});
afterEach(() => vi.useRealTimers());

function meet(rules = RULES): [Player, Player] {
  const host = new Player(rooms).say({ type: 'create', name: 'Ali', rules });
  const guest = new Player(rooms).say({ type: 'join', name: 'Vali', code: host.ticket.code });
  return [host, guest];
}

/** Both fleets placed. Returns the players with the one who fires first in front. */
function engage() {
  const players = meet();
  players.forEach((player, seat) => player.say({ type: 'deploy', fleet: FLEETS[seat as PlayerIndex] }));
  const first = players[0].room.match!.turn;
  return { players, first: players[first], second: players[opponentOf(first)] };
}

/** An open cell on the opponent's board that holds a ship, or water. */
function target(player: Player, kind: 'ship' | 'water'): number {
  const { match, seat } = player.room;
  const ships = new Set(FLEETS[opponentOf(seat)].flatMap(shipCells));
  return match!.enemy.cells.findIndex((cell, i) => cell === 'unknown' && ships.has(i) === (kind === 'ship'));
}

describe('meeting', () => {
  it('gives the host a code and seats the guest who brings it', () => {
    const host = new Player(rooms).say({ type: 'create', name: '  Ali ', rules: RULES });
    expect(host.ticket).toMatchObject({ code: expect.stringMatching(/^[2-9A-HJKMNP-Z]{5}$/), origins: ['http://192.168.1.5:3000'] });
    expect(host.room).toMatchObject({ stage: 'lobby', seat: 0, name: 'Ali', rival: null, rules: RULES });

    const guest = new Player(rooms).say({ type: 'join', name: '', code: host.ticket.code.toLowerCase() });
    expect(guest.room).toMatchObject({ stage: 'deploy', seat: 1, name: 'Player 2', rival: { name: 'Ali', state: 'present' }, rules: RULES });
    expect(host.room).toMatchObject({ stage: 'deploy', rival: { name: 'Player 2', state: 'present', ready: false } });
    expect(guest.ticket.token).not.toBe(host.ticket.token);
  });
  it('turns away a wrong code and a third player', () => {
    const [host] = meet();
    const lost = new Player(rooms).say({ type: 'join', name: 'X', code: 'ZZZZZ' });
    const third = new Player(rooms).say({ type: 'join', name: 'X', code: host.ticket.code });
    expect([lost.refusal, lost.closed, third.refusal, third.closed]).toEqual(['unknown-room', true, 'room-full', true]);
    expect(host.room.rival).toMatchObject({ name: 'Vali' });
  });
  it('hangs up on anything that is not a proper message', () => {
    for (const junk of ['', 'hello', '[]', 'null', '{"type":"fly"}', '{"type":"create","name":"A"}', '{"type":"fire","cell":3}']) {
      expect(new Player(rooms).say(junk).closed).toBe(true);
    }
    expect(rooms.size).toBe(0);
  });
});

describe('deployment', () => {
  it('starts the battle once both fleets are confirmed', () => {
    const [host, guest] = meet();
    host.say({ type: 'deploy', fleet: FLEETS[0] });
    expect(host.room).toMatchObject({ stage: 'deploy', ready: true, fleet: FLEETS[0] });
    expect(guest.room).toMatchObject({ stage: 'deploy', ready: false, fleet: [], rival: { ready: true }, match: null });
    guest.say({ type: 'deploy', fleet: FLEETS[1] });
    for (const player of [host, guest]) expect(player.room).toMatchObject({ stage: 'battle', match: { winner: null } });
    expect(host.room.match!.turn).toBe(guest.room.match!.turn);
  });
  it('refuses a fleet that breaks the rules of the room', () => {
    const [host] = meet();
    const touching = [...FLEETS[0]];
    touching[9] = { ...touching[8]!, col: touching[8]!.col === 9 ? 8 : touching[8]!.col + 1 };
    for (const fleet of [touching, fleetOf(3, { ...RULES, fleet: 'carrier' }), FLEETS[0].map((ship) => ({ ...ship, row: 0, col: 0 }))]) {
      host.say({ type: 'deploy', fleet });
      expect(host.last).toMatchObject({ sync: true, room: { stage: 'deploy', ready: false } });
    }
    host.say({ type: 'deploy', fleet: FLEETS[0] }).say({ type: 'deploy', fleet: fleetOf(4) });
    expect(host.room.fleet).toEqual(FLEETS[0]);
  });
});

describe('battle', () => {
  it('keeps the turn after every hit and passes it after a miss', () => {
    const { first, second } = engage();
    for (let i = 0; i < 3; i++) {
      const cell = target(first, 'ship');
      first.say({ type: 'fire', cell });
      for (const player of [first, second]) {
        expect(player.last.shot).toMatchObject({ cell, attacker: first.room.seat });
        expect(player.last.shot!.outcome).not.toBe('miss');
        expect(player.room.match!.turn).toBe(first.room.seat);
      }
    }
    first.say({ type: 'fire', cell: target(first, 'water') });
    expect(second.room.match!.turn).toBe(second.room.seat);
    second.say({ type: 'fire', cell: target(second, 'ship') });
    expect(second.room.match!.turn).toBe(second.room.seat);
  });
  it('ignores a shot out of turn or at a cell already attacked, and puts that player right', () => {
    const { first, second } = engage();
    second.say({ type: 'fire', cell: 5 });
    expect(second.last).toMatchObject({ sync: true });
    expect(first.room.match!.own.shots).toEqual([]);
    const cell = target(first, 'ship');
    first.say({ type: 'fire', cell }).say({ type: 'fire', cell });
    expect(first.last).toMatchObject({ sync: true });
    expect(first.room.match!.enemy.shots).toHaveLength(1);
  });
  it('accepts no shot at a wreck or the water around it', () => {
    const { first, second } = engage();
    const boat = FLEETS[second.room.seat].find(({ ship }) => ship === 'patrol')!;
    const [cell] = shipCells(boat) as [number];
    first.say({ type: 'fire', cell });
    for (const near of [cell, ...surroundingCells(cell)]) {
      first.say({ type: 'fire', cell: near });
      expect(first.last).toMatchObject({ sync: true, room: { match: { turn: first.room.seat } } });
      expect(first.room.match!.enemy.shots).toEqual([{ cell, outcome: 'sunk', sunk: 'patrol' }]);
      expect(second.room.match!.own.shots).toHaveLength(1);
    }
  });
  it('never sends an enemy ship before it is sunk, until the winner has nothing left to hide', () => {
    const { players, first } = engage();
    const rng = createRng(9);
    for (let i = 0; i < 400 && first.room.stage === 'battle'; i++) {
      const shooter = players[first.room.match!.turn];
      const open = shooter.room.match!.enemy.cells.flatMap((cell, index) => (cell === 'unknown' ? [index] : []));
      shooter.say({ type: 'fire', cell: open[Math.floor(rng() * open.length)]! });
    }
    const [host, guest] = players;
    expect(host.room.stage).toBe('over');
    expect(host.room.match!.winner).toBe(guest.room.match!.winner);
    expect(host.updates.length).toBeGreaterThan(60);
    for (const { heard } of players) for (const message of heard) {
      if (message.type !== 'room') continue;
      const { room: { fleet: _, match, ...room }, ...rest } = message;
      if (!match) {
        expect(JSON.stringify({ room, rest })).not.toContain('"row"');
        continue;
      }
      const { own: __, winningFleet, ...known } = match;
      expect(winningFleet).toEqual(room.stage === 'over' ? FLEETS[match.winner!] : []);
      const attacked = new Set(known.enemy.shots.map(({ cell }) => cell));
      for (const wreck of known.enemy.sunkShips) expect(shipCells(wreck).every((cell) => attacked.has(cell))).toBe(true);
      expect(JSON.stringify({ room, rest, known }).split('"row"').length - 1).toBe(known.enemy.sunkShips.length);
    }
  });
});

describe('a dropped connection', () => {
  it('keeps the seat, and gives it back with the match as it stands', () => {
    const { first, second } = engage();
    first.say({ type: 'fire', cell: target(first, 'ship') });
    const before = first.room.match;
    first.hangUp();
    expect(second.room.rival).toMatchObject({ state: 'away' });
    vi.advanceTimersByTime((RETURN_MINUTES - 1) * MINUTE);

    const back = new Player(rooms).say({ type: 'resume', code: first.ticket.code, token: first.ticket.token });
    expect(back.last).toMatchObject({ sync: true, room: { stage: 'battle', seat: first.room.seat, match: before } });
    expect(second.room.rival).toMatchObject({ state: 'present' });
    vi.advanceTimersByTime(RETURN_MINUTES * 2 * MINUTE);
    expect(second.room).toMatchObject({ stage: 'battle', rival: { state: 'present' } });
  });
  it('gives the match to the player who stayed when the other does not return', () => {
    const { first, second } = engage();
    first.hangUp();
    vi.advanceTimersByTime(RETURN_MINUTES * MINUTE);
    expect(second.room).toMatchObject({ stage: 'over', match: { winner: second.room.seat }, rival: { state: 'gone' } });
    const late = new Player(rooms).say({ type: 'resume', code: first.ticket.code, token: first.ticket.token });
    expect(late.refusal).toBe('closed');
  });
  it('lets the same player back in through the invitation', () => {
    const { first, second } = engage();
    first.hangUp();
    const back = new Player(rooms).say({ type: 'join', name: 'New name', code: first.ticket.code, token: first.ticket.token });
    expect(back.room).toMatchObject({ stage: 'battle', seat: first.room.seat, name: first.room.name });
    expect(second.room.rival).toMatchObject({ state: 'present' });
  });
  it('follows a player who opens the match in a second window', () => {
    const { first, second } = engage();
    const window2 = new Player(rooms).say({ type: 'resume', code: first.ticket.code, token: first.ticket.token });
    expect([first.refusal, first.closed]).toEqual(['replaced', true]);
    expect(second.room.rival).toMatchObject({ state: 'present' });
    const heard = second.heard.length;
    first.say({ type: 'fire', cell: 0 });
    expect(second.heard).toHaveLength(heard);
    window2.say({ type: 'fire', cell: 0 });
    expect(second.last.shot).toMatchObject({ cell: 0 });
  });
});

describe('leaving', () => {
  it('reopens the room when a player leaves before the battle', () => {
    const [host, guest] = meet();
    host.say({ type: 'deploy', fleet: FLEETS[0] });
    guest.say({ type: 'leave' });
    expect(guest.closed).toBe(true);
    expect(host.room).toMatchObject({ stage: 'lobby', ready: false, fleet: [], rival: { name: 'Vali', state: 'gone' } });
    const next = new Player(rooms).say({ type: 'join', name: 'Sardor', code: host.ticket.code });
    expect(next.room).toMatchObject({ stage: 'deploy', seat: 1, rival: { name: 'Ali' } });
    expect(host.room.rival).toMatchObject({ name: 'Sardor', state: 'present' });
  });
  it('counts as giving up during the battle, and leaves nothing to rejoin', () => {
    const { first, second } = engage();
    first.say({ type: 'leave' });
    expect(second.room).toMatchObject({ stage: 'over', match: { winner: second.room.seat }, rival: { state: 'gone' } });
    // A win does not open the fleet of the player who gave up.
    expect(second.room.match!.winningFleet).toEqual(FLEETS[second.room.seat]);
    expect(new Player(rooms).say({ type: 'join', name: 'X', code: first.ticket.code }).refusal).toBe('room-full');
    second.say({ type: 'rematch' });
    expect(second.room.stage).toBe('over');
  });
  it('closes the room behind the last player', () => {
    const [host, guest] = meet();
    guest.say({ type: 'leave' });
    expect(rooms.size).toBe(1);
    host.say({ type: 'leave' });
    expect(rooms.size).toBe(0);
    new Player(rooms).say({ type: 'create', name: '', rules: RULES }).hangUp();
    vi.advanceTimersByTime(RETURN_MINUTES * MINUTE);
    expect(rooms.size).toBe(0);
  });
  it('closes a room nobody has touched for an hour', () => {
    const [host, guest] = meet();
    vi.advanceTimersByTime(59 * MINUTE);
    host.say({ type: 'deploy', fleet: FLEETS[0] });
    vi.advanceTimersByTime(59 * MINUTE);
    expect(rooms.size).toBe(1);
    vi.advanceTimersByTime(MINUTE);
    expect([host.refusal, guest.refusal, host.closed, rooms.size]).toEqual(['closed', 'closed', true, 0]);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('rematch', () => {
  it('needs both players, clears the sea and lets the other one start', () => {
    const { players, first, second } = engage();
    const opener = first.room.seat;
    while (first.room.stage === 'battle') first.say({ type: 'fire', cell: target(first, 'ship') });
    expect(first.room).toMatchObject({ stage: 'over', match: { winner: opener } });

    first.say({ type: 'rematch' });
    expect(second.room).toMatchObject({ stage: 'over', ready: false, rival: { ready: true } });
    second.say({ type: 'rematch' });
    for (const player of players) {
      expect(player.room).toMatchObject({ stage: 'deploy', ready: false, fleet: [], match: null, rival: { ready: false } });
    }
    players.forEach((player, seat) => player.say({ type: 'deploy', fleet: FLEETS[seat as PlayerIndex] }));
    expect(first.room.match!.turn).toBe(opponentOf(opener));
  });
});
