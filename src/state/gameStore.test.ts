import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createRng, opponentOf, randomFleet, shipCells, shotsByTurn, surroundingCells, toPublicView, type FleetKind,
  type MatchRules, type PlayerIndex,
} from '@/engine';
import { onFx, type FxEvent } from '@/fx/fxBus';
import type { ClientMessage, RoomUpdate, ServerMessage } from '@/online/protocol';
import { Rooms } from '../../server/rooms';
import { seedGame, useGame } from './gameStore';
import { useSettings } from './settingsStore';

const RULES: MatchRules = { fleet: 'patrol', noTouching: true };
const game = () => useGame.getState();

function deploy(seed: number) {
  game().setFleet(randomFleet(createRng(seed), game().rules));
  game().confirmDeployment();
}

function startSingle(fleet: FleetKind = 'patrol') {
  useSettings.setState({ fleet });
  game().chooseMode('single');
  game().startDeployment();
  deploy(1);
}

function startLocal() {
  game().chooseMode('local');
  game().startDeployment();
  deploy(1);
  game().acceptHandoff();
  deploy(2);
}

/** First open cell that is water, or a ship, on the opponent's board. */
function target(kind: 'ship' | 'water'): number {
  const { match, viewer } = game();
  const board = match!.boards[opponentOf(viewer)];
  const ships = new Set(board.placements.flatMap(shipCells));
  const { cells } = toPublicView(board, match!.rules);
  return cells.findIndex((cell, i) => cell === 'unknown' && ships.has(i) === (kind === 'ship'));
}

beforeEach(() => {
  vi.useFakeTimers();
  seedGame(42);
  useSettings.setState({ effects: 'reduced', ...RULES, record: { wins: 0, losses: 0 } });
  game().quitToMenu();
});
afterEach(() => vi.useRealTimers());

describe('single player', () => {
  it('does not start until the fleet is complete', () => {
    game().chooseMode('single');
    game().startDeployment();
    game().confirmDeployment();
    expect(game().screen).toBe('deploy');
    deploy(1);
    expect(game().screen).toBe('battle');
  });

  it('ignores input while a shot is travelling and during the enemy turn', () => {
    startSingle();
    game().fireAt(0);
    game().fireAt(1);
    vi.advanceTimersByTime(200);
    game().fireAt(2);
    expect(game().match!.boards[1].shots.map((shot) => shot.cell)).toEqual([0]);
  });

  it('lets the player fire again after every hit', () => {
    startSingle();
    for (let shots = 1; shots <= 3; shots++) {
      game().fireAt(target('ship'));
      vi.advanceTimersByTime(3_000);
      expect(game().match!.boards[1].shots).toHaveLength(shots);
      expect(game()).toMatchObject({ phase: 'aim', strike: null, match: { turn: 0 } });
    }
    expect(game().match!.boards[0].shots).toEqual([]);
  });

  it('holds the computer to the same rule: it fires until it misses', () => {
    startSingle();
    for (let i = 0; i < 12 && game().screen === 'battle'; i++) {
      game().fireAt(target('water'));
      vi.advanceTimersByTime(60_000);
      if (game().screen !== 'battle') break;
      const turns = shotsByTurn(game().match!.boards[0].shots);
      expect(turns).toHaveLength(i + 1);
      for (const turn of turns) expect(turn.map(({ outcome }) => outcome === 'miss')).toEqual([...turn.slice(1).map(() => false), true]);
      expect(game()).toMatchObject({ phase: 'aim', match: { turn: 0 } });
    }
    expect(shotsByTurn(game().match!.boards[0].shots).some((turn) => turn.length > 1)).toBe(true);
  });

  it.each(['patrol', 'carrier'] as const)('sends both sides out with the chosen %s fleet', (fleet) => {
    startSingle(fleet);
    const [own, enemy] = game().match!.boards.map((board) => toPublicView(board, game().rules).fleet);
    expect(own).toContain(fleet);
    expect(enemy).toEqual(own);
  });

  it('ignores a cell that was already attacked', () => {
    startSingle();
    const cell = target('water');
    game().fireAt(cell);
    vi.advanceTimersByTime(10_000);
    game().fireAt(cell);
    expect(game().phase).toBe('aim');
  });

  it('ignores the closed water around a wreck, which costs no turn', () => {
    startSingle();
    const boat = game().match!.boards[1].placements.find(({ ship }) => ship === 'patrol')!;
    const [cell] = shipCells(boat) as [number];
    game().fireAt(cell);
    vi.advanceTimersByTime(3_000);
    for (const near of surroundingCells(cell)) {
      expect(game().view!.enemy.cells[near]).toBe('closed');
      game().fireAt(near);
      expect(game()).toMatchObject({ phase: 'aim', strike: null });
    }
    expect(game().match).toMatchObject({ turn: 0, boards: [{ shots: [] }, { shots: [{ cell }] }] });
  });

  it.each([['ship', 0], ['water', 1]] as const)('reaches a result when the player only hits %s', (kind, winner) => {
    startSingle();
    for (let i = 0; i < 100 && game().screen === 'battle'; i++) {
      expect(game().view!.winningFleet).toEqual([]);
      game().fireAt(target(kind));
      vi.advanceTimersByTime(60_000);
    }
    expect(game().screen).toBe('result');
    expect(game().match!.winner).toBe(winner);
    expect(game().view!.winningFleet).toEqual(game().match!.boards[winner].placements);
    expect(useSettings.getState().record).toEqual(winner === 0 ? { wins: 1, losses: 0 } : { wins: 0, losses: 1 });
  });

  it('cancels the pending step when the player leaves mid-shot', () => {
    startSingle();
    game().fireAt(0);
    game().quitToMenu();
    vi.advanceTimersByTime(10_000);
    expect(game()).toMatchObject({ screen: 'menu', match: null, view: null, strike: null });
  });

  it('starts a clean deployment on replay', () => {
    startSingle();
    game().playAgain();
    expect(game()).toMatchObject({ screen: 'deploy', match: null, view: null, fleets: [[], []] });
  });
});

describe('local multiplayer', () => {
  it('covers the screen before every change of player', () => {
    game().chooseMode('local');
    game().startDeployment();
    deploy(1);
    expect(game()).toMatchObject({ screen: 'handoff', handoff: { to: 1, next: 'deploy' } });
    game().acceptHandoff();
    expect(game()).toMatchObject({ screen: 'deploy', deploying: 1, viewer: 1 });
    expect(game().fleets[1]).toEqual([]);
    deploy(2);
    expect(game()).toMatchObject({ screen: 'handoff', handoff: { to: 0, next: 'battle' } });
    game().acceptHandoff();

    let player: PlayerIndex = 0;
    for (let i = 0; i < 6; i++) {
      expect(game()).toMatchObject({ screen: 'battle', viewer: player, phase: 'aim' });
      game().fireAt(target('water'));
      vi.advanceTimersByTime(10_000);
      player = opponentOf(player);
      expect(game()).toMatchObject({ screen: 'handoff', handoff: { to: player, next: 'battle' } });
      game().acceptHandoff();
    }
  });

  it('keeps the device with a player who hits', () => {
    startLocal();
    game().acceptHandoff();
    for (let i = 0; i < 4; i++) {
      game().fireAt(target('ship'));
      vi.advanceTimersByTime(10_000);
      expect(game()).toMatchObject({ screen: 'battle', viewer: 0, phase: 'aim', strike: null, handoff: null });
    }
    game().fireAt(target('water'));
    vi.advanceTimersByTime(10_000);
    expect(game()).toMatchObject({ screen: 'handoff', handoff: { to: 1, next: 'battle' } });
  });

  it('never fires while the cover screen is up', () => {
    startLocal();
    game().fireAt(0);
    expect(game().match!.boards.map(({ shots }) => shots.length)).toEqual([0, 0]);
    expect(game().strike).toBeNull();
  });
  it('shows each player their own waters', () => {
    startLocal();
    game().acceptHandoff();
    const [first, second] = game().match!.boards;
    expect(game().view).toMatchObject({ viewer: 0, own: first });
    game().fireAt(target('water'));
    vi.advanceTimersByTime(10_000);
    game().acceptHandoff();
    expect(game().view!.viewer).toBe(1);
    expect(game().view!.own.placements).toBe(second.placements);
  });
});

describe('effects', () => {
  it('only reveal ship cells once that ship is sunk', () => {
    const events: FxEvent[] = [];
    const stop = onFx((event) => events.push(event));
    startSingle();
    // One wasted shot first, so the computer gets a turn as well.
    for (let i = 0; i < 100 && game().screen === 'battle'; i++) {
      game().fireAt(target(i === 0 ? 'water' : 'ship'));
      vi.advanceTimersByTime(60_000);
    }
    stop();
    const impacts = events.filter((event) => event.type === 'impact');
    expect(impacts.length).toBeGreaterThan(17);
    for (const impact of impacts) expect(impact.wreck.length > 0).toBe(impact.outcome === 'sunk');
  });
});

/* The store at one end, a scripted opponent at the other and the real room between them. */
describe('online multiplayer', () => {
  const FLEETS = [randomFleet(createRng(1), RULES), randomFleet(createRng(2), RULES)] as const;
  let rival: { say: (message: ClientMessage) => void; hangUp: () => void };
  /** Set to false to pull the plug on the store's side. */
  let connected: boolean;
  let sent: ClientMessage[];
  let send: (message: ClientMessage) => void;
  let latest: RoomUpdate;

  beforeEach(() => {
    const rooms = new Rooms();
    let code = '';
    sent = [];
    connected = true;
    const own = rooms.connect({
      send: (message: ServerMessage) => {
        if (message.type === 'seated') code = message.code;
        if (message.type !== 'room') return;
        latest = message;
        // As over a real connection, nothing is shared with the server.
        if (connected) game().receive(JSON.parse(JSON.stringify(message)) as RoomUpdate);
      },
      close: () => {},
    });
    send = (message) => own.receive(JSON.stringify(message));
    game().boardRoom({
      send: (message) => {
        if (!connected) return false;
        sent.push(message);
        send(message);
        return true;
      },
      leave: () => send({ type: 'leave' }),
    });
    send({ type: 'create', name: 'Ali', rules: RULES });
    expect(game()).toMatchObject({ screen: 'lobby', names: ['Ali', 'Opponent'] });

    const other = rooms.connect({ send: () => {}, close: () => {} });
    rival = { say: (message) => other.receive(JSON.stringify(message)), hangUp: () => other.end() };
    rival.say({ type: 'join', name: 'Vali', code });
  });
  afterEach(() => game().quitToMenu());

  const fight = () => {
    game().setFleet(FLEETS[0]);
    game().confirmDeployment();
    rival.say({ type: 'deploy', fleet: FLEETS[1] });
  };
  /** Cells of the given kind that `attacker` can still fire at. */
  const open = (attacker: PlayerIndex, kind: 'ship' | 'water') => {
    const ships = new Set(FLEETS[opponentOf(attacker)].flatMap(shipCells));
    const { own, enemy } = latest.room.match!;
    const { cells } = attacker === 0 ? enemy : toPublicView(own, RULES);
    return cells.flatMap((state, cell) => (state === 'unknown' && ships.has(cell) === (kind === 'ship') ? [cell] : []));
  };
  /** Hands the turn to one player. */
  const giveTurn = (player: PlayerIndex) => {
    if (latest.room.match!.turn === player) return;
    if (player === 0) rival.say({ type: 'fire', cell: open(1, 'water')[0]! });
    else game().fireAt(open(0, 'water')[0]!);
    vi.advanceTimersByTime(10_000);
    expect(game().view!.turn).toBe(player);
  };

  it('follows the room from the lobby into the battle', () => {
    expect(game()).toMatchObject({ screen: 'deploy', deploying: 0, names: ['Ali', 'Vali'], rules: RULES });
    game().setFleet(FLEETS[0]);
    game().confirmDeployment();
    expect(game().screen).toBe('deploy');
    rival.say({ type: 'deploy', fleet: FLEETS[1] });
    expect(game()).toMatchObject({ screen: 'battle', viewer: 0, phase: 'aim', view: { viewer: 0, winner: null } });
    expect(game().view!.own.placements).toEqual(FLEETS[0]);
  });

  it('shows the result of a shot when it lands, not when the server answers', () => {
    fight();
    giveTurn(0);
    const cell = open(0, 'ship')[0]!;
    const before = game().view!.enemy.shots.length;
    game().fireAt(cell);
    expect(latest.shot).toMatchObject({ cell, attacker: 0 });
    vi.advanceTimersByTime(170);
    expect(game()).toMatchObject({ phase: 'inflight', strike: { cell, outcome: null } });
    expect(game().view!.enemy.shots).toHaveLength(before);
    vi.advanceTimersByTime(20);
    expect(game()).toMatchObject({ phase: 'impact', strike: { cell, attacker: 0 } });
    expect(game().view!.enemy.shots).toHaveLength(before + 1);
    vi.advanceTimersByTime(3_000);
    expect(game()).toMatchObject({ phase: 'aim', strike: null, view: { turn: 0 } });
  });

  it('plays quick shots of the opponent one after another', () => {
    fight();
    giveTurn(1);
    // The last cell is far from the ships hit first, so it stays open even if they sink.
    const cells = [...open(1, 'ship').slice(0, 3), open(1, 'water').at(-1)!];
    const landed: number[] = [];
    const stop = onFx((event) => event.type === 'impact' && landed.push(event.cell));
    for (const cell of cells) rival.say({ type: 'fire', cell });
    expect(landed).toEqual([]);
    expect(game().strike).toMatchObject({ attacker: 1, cell: cells[0] });
    vi.advanceTimersByTime(300);
    expect(landed).toEqual(cells.slice(0, 1));
    game().fireAt(open(0, 'ship')[0]!);
    vi.advanceTimersByTime(20_000);
    stop();
    expect(landed).toEqual(cells);
    expect(sent.filter(({ type }) => type === 'fire').length).toBeLessThan(2);
    expect(game()).toMatchObject({ phase: 'aim', strike: null, view: { turn: 0 } });
  });

  it('never holds more than a player may know', () => {
    fight();
    giveTurn(0);
    game().fireAt(open(0, 'ship')[0]!);
    vi.advanceTimersByTime(3_000);
    const { match, fleets, view } = game();
    expect(match).toBeNull();
    expect(fleets[1]).toEqual([]);
    expect(Object.keys(view!.enemy).sort()).toEqual(['cells', 'fleet', 'remaining', 'shots', 'sunkShips']);
    expect(view!.winningFleet).toEqual([]);
  });

  it('shows the fleet of the winner after a defeat', () => {
    fight();
    giveTurn(1);
    for (const cell of open(1, 'ship')) {
      expect(game().view!.winningFleet).toEqual([]);
      rival.say({ type: 'fire', cell });
      vi.advanceTimersByTime(3_000);
    }
    expect(game()).toMatchObject({ screen: 'result', view: { winner: 1, winningFleet: FLEETS[1] } });
  });

  it('neither fires nor loses its place while the connection is down', () => {
    fight();
    giveTurn(0);
    const [first, second] = open(0, 'ship') as [number, number];
    game().fireAt(first);
    // The answer is lost on the way.
    connected = false;
    vi.advanceTimersByTime(20);
    game().receive({ room: latest.room, sync: true });
    expect(game()).toMatchObject({ phase: 'aim', strike: null });
    expect(game().view!.enemy.cells[first]).not.toBe('unknown');
    game().fireAt(second);
    expect(game()).toMatchObject({ phase: 'aim', strike: null });
    connected = true;
    game().fireAt(second);
    expect(game().strike).toMatchObject({ cell: second });
  });

  it('wins the match when the opponent leaves', () => {
    fight();
    rival.say({ type: 'leave' });
    expect(game()).toMatchObject({ screen: 'result', view: { winner: 0 } });
    expect(useSettings.getState().record).toEqual({ wins: 0, losses: 0 });
  });

  it('returns to the lobby when the opponent leaves before the battle', () => {
    game().setFleet(FLEETS[0]);
    game().confirmDeployment();
    rival.say({ type: 'leave' });
    expect(game()).toMatchObject({ screen: 'lobby', fleets: [[], []], view: null });
  });

  it('plays to the end and into a rematch', () => {
    fight();
    giveTurn(0);
    for (const cell of open(0, 'ship')) {
      game().fireAt(cell);
      vi.advanceTimersByTime(3_000);
    }
    expect(game()).toMatchObject({ screen: 'result', view: { winner: 0 } });
    game().playAgain();
    expect(game().screen).toBe('result');
    rival.say({ type: 'rematch' });
    expect(game()).toMatchObject({ screen: 'deploy', fleets: [[], []], view: null, strike: null });
  });

  it('keeps a finished match on screen when the room closes, and nothing else', () => {
    fight();
    game().loseRoom();
    expect(game()).toMatchObject({ screen: 'modes', mode: 'online', uplink: null, view: null });
  });
});
