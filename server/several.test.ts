import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createRng, opponentOf, randomFleet, shipCells, surroundingCells, type MatchRules, type PlayerIndex, type Rng,
} from '../src/engine';
import { RETURN_MINUTES, type ClientMessage, type RoomUpdate, type ServerMessage } from '../src/online/protocol';
import { Rooms } from './rooms';
import type { Store } from './store';

/*
 * Rooms on a host that runs several servers. Which one a connection reaches is out of the
 * players' hands, and any server can vanish. What happens inside a room is covered by rooms.test.ts.
 */

const RULES: MatchRules = { fleet: 'patrol', noTouching: true };
const MINUTE = 60_000;
/** Long enough for a server to notice what another one did. */
const NEWS = 1_100;
/** Long enough for it to look at the seats of its own players as well. */
const ROUND = 16_000;

/** Shared memory that takes a different time for every answer, and keeps copies rather than the objects themselves. */
class SharedMemory implements Store {
  readonly entries = new Map<string, string>();
  online = true;
  /** Share of requests that fail without a word, the way Vercel's cache does. */
  constructor(private readonly rng = createRng(1), public failures = 0) {}
  async get(key: string): Promise<unknown> {
    return (await this.travel()) ? JSON.parse(this.entries.get(key) ?? 'null') : null;
  }
  async set(key: string, value: unknown): Promise<void> {
    if (await this.travel()) this.entries.set(key, JSON.stringify(value));
  }
  private async travel(): Promise<boolean> {
    for (let hops = Math.floor(this.rng() * 12); hops > 0; hops--) await null;
    if (!this.online) throw new Error('out of reach');
    return this.rng() >= this.failures;
  }
}

class Player {
  readonly heard: ServerMessage[] = [];
  closed = false;
  private readonly conversation;

  constructor(readonly server: Rooms) {
    this.conversation = server.connect({ send: (message) => this.heard.push(message), close: () => void this.hangUp() });
  }
  async say(message: ClientMessage): Promise<this> {
    this.conversation.receive(JSON.stringify(message));
    do await vi.advanceTimersByTimeAsync(100);
    while (!this.heard.length);
    return this;
  }
  async hangUp(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    void this.conversation.end();
    await vi.advanceTimersByTimeAsync(10);
  }
  get updates(): RoomUpdate[] {
    return this.heard.filter((message) => message.type === 'room');
  }
  get room() {
    return this.updates.at(-1)!.room;
  }
  get ticket() {
    const { code, token } = this.heard.findLast((message) => message.type === 'seated')!;
    return { code, token };
  }
  get refusal() {
    return this.heard.findLast((message) => message.type === 'refused')?.reason;
  }
}

let memory: SharedMemory;
const newServer = () => new Rooms(() => [], memory);
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
/** Waits for news the way a browser does, which offers nothing before it has heard of it. */
const until = async (isSo: () => boolean) => {
  for (let i = 0; i < 60 && !isSo(); i++) await wait(NEWS);
};
const fleetOf = (seed: number) => randomFleet(createRng(seed), RULES);

beforeEach(() => {
  vi.useFakeTimers();
  memory = new SharedMemory();
});
afterEach(() => vi.useRealTimers());

/** Two players on two servers, both fleets placed. */
async function engage(here = newServer(), there = newServer()) {
  const host = await new Player(here).say({ type: 'create', name: 'Ali', rules: RULES });
  const guest = await new Player(there).say({ type: 'join', name: 'Vali', code: host.ticket.code });
  await until(() => host.room.stage === 'deploy');
  await host.say({ type: 'deploy', fleet: fleetOf(1) });
  await guest.say({ type: 'deploy', fleet: fleetOf(2) });
  await until(() => host.room.stage === 'battle' && guest.room.stage === 'battle');
  return [host, guest] as [Player, Player];
}

const openCells = ({ room }: Player) => room.match!.enemy.cells.flatMap((cell, index) => (cell === 'unknown' ? [index] : []));
const shoot = (player: Player, rng: Rng) => {
  const open = openCells(player);
  return player.say({ type: 'fire', cell: open[Math.floor(rng() * open.length)]! });
};
/** The shots a player was shown one by one, as "who:where:what". */
const seen = (player: Player) => player.updates.flatMap(({ shot }) => (shot ? [`${shot.attacker}:${shot.cell}:${shot.outcome}`] : []));
/** The same, read off the boards. */
const recorded = ({ room: { match } }: Player) => [match!.own.shots.length, match!.enemy.shots.length];

describe('players on two servers', () => {
  it('meet, and see each other place their ships', async () => {
    const host = await new Player(newServer()).say({ type: 'create', name: 'Ali', rules: RULES });
    const guest = await new Player(newServer()).say({ type: 'join', name: 'Vali', code: host.ticket.code });
    expect(guest.room).toMatchObject({ stage: 'deploy', seat: 1, rules: RULES, rival: { name: 'Ali', state: 'present' } });
    await wait(NEWS);
    expect(host.room).toMatchObject({ stage: 'deploy', rival: { name: 'Vali', state: 'present', ready: false } });
    await guest.say({ type: 'deploy', fleet: fleetOf(2) });
    await wait(NEWS);
    expect(host.room).toMatchObject({ stage: 'deploy', rival: { ready: true } });
    expect(JSON.stringify(host.heard)).not.toContain('"row"');
  });
  it('fight a whole battle and see every shot, in the same order', async () => {
    const players = await engage();
    const rng = createRng(5);
    for (let i = 0; i < 400 && players.every(({ room }) => room.stage === 'battle'); i++) {
      const shooter = players.find(({ room }) => room.match!.turn === room.seat);
      if (shooter) await shoot(shooter, rng);
      else await wait(NEWS);
    }
    await wait(NEWS);
    const [host, guest] = players;
    expect(host.room.stage).toBe('over');
    expect(guest.room).toMatchObject({ stage: 'over', match: { winner: host.room.match!.winner } });
    expect(seen(host)).toEqual(seen(guest));
    expect(seen(host).length).toBe(recorded(host)[0]! + recorded(host)[1]!);
  });
  it('agree on a rematch', async () => {
    const [host, guest] = await engage();
    await guest.say({ type: 'leave' });
    await wait(NEWS);
    expect(host.room).toMatchObject({ stage: 'over', match: { winner: 0 }, rival: { state: 'gone' } });

    const [one, two] = await engage();
    const rng = createRng(8);
    for (let i = 0; i < 400 && one.room.stage === 'battle'; i++) {
      const shooter = [one, two].find(({ room }) => room.match!.turn === room.seat && room.stage === 'battle');
      if (shooter) await shoot(shooter, rng);
      else await wait(NEWS);
    }
    await wait(NEWS);
    await one.say({ type: 'rematch' });
    await wait(NEWS);
    expect(two.room).toMatchObject({ stage: 'over', rival: { ready: true } });
    await two.say({ type: 'rematch' });
    await wait(NEWS);
    for (const player of [one, two]) expect(player.room).toMatchObject({ stage: 'deploy', ready: false, fleet: [], match: null });
  });
  it('may think for as long as they like', async () => {
    const players = await engage();
    const heard = players.map(({ updates }) => updates.length);
    await wait(10 * MINUTE);
    players.forEach(({ updates, closed }, i) => {
      expect(closed).toBe(false);
      expect(updates.slice(heard[i]).every(({ room }) => room.stage === 'battle' && room.rival!.state === 'present')).toBe(true);
    });
  });
  it('cannot both take the last seat', async () => {
    const host = await new Player(newServer()).say({ type: 'create', name: 'Ali', rules: RULES });
    const rivals = [new Player(newServer()), new Player(newServer())];
    await Promise.all(rivals.map((player, i) => player.say({ type: 'join', name: `Guest ${i}`, code: host.ticket.code })));
    await wait(ROUND);
    const seated = rivals.filter(({ closed }) => !closed);
    expect(seated).toHaveLength(1);
    expect(rivals.find(({ closed }) => closed)!.refusal).toBe('room-full');
    expect(host.room.rival).toMatchObject({ name: seated[0]!.room.name, state: 'present' });
  });
});

describe('a player who changes servers', () => {
  it('carries on at once, and the opponent never sees them away', async () => {
    const [host, guest] = await engage();
    const heard = host.updates.length;
    const moved = await new Player(newServer()).say({ type: 'resume', ...guest.ticket });
    expect(moved.room).toEqual(guest.room);
    await guest.hangUp();
    await wait(NEWS * 3);
    expect(host.updates.slice(heard).every(({ room }) => room.rival!.state === 'present')).toBe(true);

    const rng = createRng(3);
    while (host.room.match!.turn === 0) await shoot(host, rng);
    await wait(NEWS);
    expect(moved.room.match!.turn).toBe(1);
    await shoot(moved, rng);
    await wait(NEWS);
    expect(recorded(host)).toEqual([recorded(moved)[1], recorded(moved)[0]]);
  });
  it('is hardly missed even when the shared memory keeps failing', async () => {
    const TRIES = 60;
    let missed = 0;
    for (let seed = 1; seed <= TRIES; seed++) {
      memory = new SharedMemory(createRng(seed));
      const [host, guest] = await engage();
      const heard = host.updates.length;
      memory.failures = 0.1;
      const moved = await new Player(newServer()).say({ type: 'resume', ...guest.ticket });
      await guest.hangUp();
      await wait(NEWS * 3);
      if (host.updates.slice(heard).some(({ room }) => room.rival!.state !== 'present')) missed++;
      expect(host.room.rival!.state).toBe('present');
      for (const { server } of [host, guest, moved]) server.close();
    }
    expect(missed / TRIES).toBeLessThan(0.02);
  });
  it('has the old window closed', async () => {
    const [host, guest] = await engage();
    const window2 = await new Player(newServer()).say({ type: 'resume', ...guest.ticket });
    await wait(ROUND);
    expect([guest.refusal, guest.closed, window2.closed]).toEqual(['replaced', true, false]);
    expect(host.room.rival).toMatchObject({ state: 'present' });
  });
});

describe('a player who says something and is gone', () => {
  /** A connection whose browser closes it right after the last word, as a page does when it is left. */
  const blurt = async (server: Rooms, ...messages: ClientMessage[]) => {
    const conversation = server.connect({ send: () => {}, close: () => {} });
    for (const message of messages) conversation.receive(JSON.stringify(message));
    let done = false;
    void conversation.end().then(() => (done = true));
    await wait(0);
    return () => done;
  };
  it('is heard everywhere before the server may rest', async () => {
    const [host, guest] = await engage();
    const isDone = await blurt(newServer(), { type: 'resume', ...guest.ticket }, { type: 'leave' });
    expect(isDone()).toBe(true);
    await wait(NEWS);
    expect(host.room).toMatchObject({ stage: 'over', match: { winner: 0 }, rival: { state: 'gone' } });
  });
  it('gets the shot in that was fired before the new connection was through', async () => {
    const [host, guest] = await engage();
    const [shooter, other] = host.room.match!.turn === 0 ? [host, guest] : [guest, host];
    await blurt(newServer(), { type: 'resume', ...shooter.ticket }, { type: 'fire', cell: 42 });
    await wait(NEWS);
    expect(other.room.match!.own.shots).toMatchObject([{ cell: 42 }]);
    expect(other.room.rival).toMatchObject({ state: 'away' });
  });
});

describe('a server that vanishes', () => {
  it('takes no match with it', async () => {
    const doomed = newServer();
    const [host, guest] = await engage(doomed, doomed);
    const rng = createRng(4);
    for (let i = 0; i < 12; i++) await shoot([host, guest].find(({ room }) => room.match!.turn === room.seat)!, rng);
    const next = newServer();
    const back = await Promise.all([host, guest].map((player) => new Player(next).say({ type: 'resume', ...player.ticket })));
    expect(back.map(({ room }) => room.match)).toEqual([host.room.match, guest.room.match]);
    expect(back.map(({ room }) => room.fleet)).toEqual([fleetOf(1), fleetOf(2)]);
  });
  it('cannot hide that its player has gone too', async () => {
    const [host, guest] = await engage();
    guest.server.close();
    await wait(25_000);
    expect(host.room.rival).toMatchObject({ state: 'present' });
    await wait(25_000);
    expect(host.room).toMatchObject({ stage: 'battle', rival: { state: 'away' } });
    // The invitation still leads back to the seat.
    const { code, token } = guest.ticket;
    const back = await new Player(newServer()).say({ type: 'join', name: 'Vali', code, token });
    await wait(NEWS);
    expect([back.room.seat, back.room.stage, host.room.rival!.state]).toEqual([1, 'battle', 'present']);
    back.server.close();
    await wait((RETURN_MINUTES + 1) * MINUTE);
    expect(host.room).toMatchObject({ stage: 'over', match: { winner: 0 }, rival: { state: 'gone' } });
  });
  it('does not keep a player from losing a match they do not return to', async () => {
    const [host, guest] = await engage();
    await guest.hangUp();
    await wait(NEWS);
    expect(host.room).toMatchObject({ stage: 'battle', rival: { state: 'away' } });
    await wait(RETURN_MINUTES * MINUTE);
    expect(host.room).toMatchObject({ stage: 'over', match: { winner: 0 }, rival: { state: 'gone' } });
    const late = await new Player(newServer()).say({ type: 'resume', ...guest.ticket });
    await wait(NEWS * 2);
    expect(late.refusal).toBe('closed');
  });
});

describe('an update of the server', () => {
  it('goes on with a match from before, even after a shot that is no longer allowed', async () => {
    const [host, guest] = await engage();
    const seat = host.room.match!.turn;
    const boat = fleetOf(opponentOf(seat) + 1).find(({ ship }) => ship === 'patrol')!;
    const [cell] = shipCells(boat) as [number];
    await [host, guest][seat]!.say({ type: 'fire', cell });
    for (const { server } of [host, guest]) server.close();

    // An earlier version still took shots at the water around a wreck.
    const key = `${host.ticket.code}:${seat}`;
    const copy = JSON.parse(memory.entries.get(key)!);
    copy.seat.shots.push(surroundingCells(cell)[0]);
    memory.entries.set(key, JSON.stringify(copy));

    const next = newServer();
    const back = await Promise.all([host, guest].map((player) => new Player(next).say({ type: 'resume', ...player.ticket })));
    for (const { room } of back) expect(room).toMatchObject({ stage: 'battle', match: { turn: seat } });
    expect(recorded(back[seat]!)).toEqual([0, 1]);
    const rng = createRng(2);
    while (back[seat]!.room.match!.turn === seat) await shoot(back[seat]!, rng);
    expect(seen(back[0]!)).toEqual(seen(back[1]!));
    expect(back[opponentOf(seat)]!.room.match!.turn).toBe(opponentOf(seat));
  });
});

describe('the shared memory', () => {
  it('may be out of reach for a while', async () => {
    const [host, guest] = await engage();
    const rng = createRng(6);
    memory.online = false;
    const shooter = [host, guest].find(({ room }) => room.match!.turn === room.seat)!;
    const other = [host, guest].find((player) => player !== shooter)!;
    while (shooter.room.match!.turn === shooter.room.seat) await shoot(shooter, rng);
    await wait(NEWS * 20);
    expect(recorded(other)[0]).toBe(0);
    expect(other.room.rival!.state).toBe('present');
    memory.online = true;
    await wait(NEWS * 12);
    expect(recorded(other)[0]).toBe(recorded(shooter)[1]);
    expect(other.room.match!.turn).toBe(other.room.seat);
  });
  it('may forget everything while somebody is still there', async () => {
    const [host, guest] = await engage();
    memory.entries.clear();
    await wait(ROUND);
    const back = await new Player(newServer()).say({ type: 'resume', ...guest.ticket });
    expect(back.room.match).toEqual(guest.room.match);
    expect(host.room.stage).toBe('battle');
  });
  it('does not lead a late guest into a room its host has given up', async () => {
    const host = await new Player(newServer()).say({ type: 'create', name: 'Ali', rules: RULES });
    await wait(61 * MINUTE);
    expect(host.refusal).toBe('closed');
    const late = await new Player(newServer()).say({ type: 'join', name: 'Vali', code: host.ticket.code });
    await wait(NEWS * 2);
    expect(late.refusal).toBe('unknown-room');
  });
  it('is not asked in vain for a room that never was', async () => {
    const lost = await new Player(newServer()).say({ type: 'join', name: 'X', code: 'ZZZZZ' });
    await wait(NEWS * 2);
    expect(lost.refusal).toBe('unknown-room');
  });
});

it('survives any mix of servers, dropped lines and restarts', async () => {
  const first = Number(process.env.SEED ?? 1);
  for (let seed = first; seed < first + Number(process.env.SEEDS ?? 2); seed++) {
    memory = new SharedMemory(createRng(seed + 1000), seed % 2 ? 0 : 0.05);
    const rng = createRng(seed);
    const pick = <T>(list: readonly T[]) => list[Math.floor(rng() * list.length)]!;
    const servers = [newServer(), newServer(), newServer()];
    const players = await engage(pick(servers), pick(servers));
    const tickets = players.map(({ ticket }) => ticket);
    let shots = 0;
    for (let i = 0; i < 900 && players.some(({ room }) => room.stage === 'battle'); i++) {
      const event = rng();
      const who = pick([0, 1] as const);
      if (event < 0.03) {
        // A whole server goes, and takes its connections along without a word.
        const gone = pick([0, 1, 2]);
        const server = servers[gone]!;
        servers[gone] = newServer();
        for (const seat of [0, 1] as const) {
          if (players[seat].server === server) players[seat] = await new Player(pick(servers)).say({ type: 'resume', ...tickets[seat]! });
        }
        server.close();
      } else if (event < 0.08) {
        // A line drops, and the player calls back.
        await players[who].hangUp();
        await wait(rng() * 3000);
        players[who] = await new Player(pick(servers)).say({ type: 'resume', ...tickets[who]! });
      } else if (event < 0.13) {
        // A line is renewed before the host cuts it. The browser waits until its last words have got around.
        await wait(2000);
        const old = players[who];
        players[who] = await new Player(pick(servers)).say({ type: 'resume', ...tickets[who]! });
        await old.hangUp();
      } else {
        const ready = players.find(({ room }) => room.stage === 'battle' && room.match!.turn === room.seat);
        if (ready) {
          await shoot(ready, rng);
          shots++;
        } else await wait(NEWS);
      }
      for (const { refusal } of players) expect(refusal).toBeUndefined();
      const [host, guest] = players;
      // Never may both believe it is their turn.
      if (host.room.stage === 'battle' && guest.room.stage === 'battle') {
        expect(host.room.match!.turn === 0 && guest.room.match!.turn === 1).toBe(false);
      }
    }
    await wait(NEWS * 2);
    const [host, guest] = players;
    expect([host.room.stage, guest.room.stage]).toEqual(['over', 'over']);
    expect(host.room.match!.winner).toBe(guest.room.match!.winner);
    const [ownHost, enemyHost] = recorded(host);
    expect(recorded(guest)).toEqual([enemyHost, ownHost]);
    // Not one shot was lost on the way, and none was fired twice.
    expect(ownHost! + enemyHost!).toBe(shots);
    const loser = players[opponentOf(host.room.match!.winner as PlayerIndex)];
    expect(loser.room.match!.own.shots.filter(({ outcome }) => outcome !== 'miss')).toHaveLength(20);
  }
}, 60_000);
