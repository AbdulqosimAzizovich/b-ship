import { create } from 'zustand';
import { audio } from '@/audio/audioEngine';
import {
  chooseTarget, createMatch, createRng, fire, isFleetReady, opponentOf, randomFleet, randomSeed, shipAt, shipCells,
  toPublicView, viewFor, type CellIndex, type Difficulty, type Match, type MatchRules, type MatchView, type Placement,
  type PlayerIndex, type Rng, type Shot, type ShotOutcome,
} from '@/engine';
import { emitFx } from '@/fx/fxBus';
import type { ClientMessage, RoomUpdate, RoomView } from '@/online/protocol';
import { useSettings } from './settingsStore';

export type Screen =
  | 'menu' | 'modes' | 'join' | 'how-to-play' | 'settings' | 'lobby' | 'deploy' | 'handoff' | 'battle' | 'result';
export type GameMode = 'single' | 'local' | 'online';

/** Player 0 is the human in single player; player 1 is then the computer. */
const COMPUTER: PlayerIndex = 1;

/** aim: waiting for a target. inflight: weapon travelling. impact: result on screen. */
export type BattlePhase = 'aim' | 'inflight' | 'impact';

export interface Strike {
  readonly attacker: PlayerIndex;
  readonly cell: CellIndex;
  readonly outcome: ShotOutcome | null;
}

/** The way to the server during online play. */
export interface Uplink {
  /** False while the connection is down, so nothing was sent. */
  send: (message: ClientMessage) => boolean;
  /** Gives up the seat and hangs up. */
  leave: () => void;
}

interface GameState {
  screen: Screen;
  mode: GameMode;
  difficulty: Difficulty;
  names: readonly [string, string];
  rules: MatchRules;
  /** Player currently placing ships. */
  deploying: PlayerIndex;
  fleets: readonly [readonly Placement[], readonly Placement[]];
  /** Full truth of a match refereed on this device. Online it stays null, because only the server knows it. */
  match: Match | null;
  /** The current match as far as the player at this screen may see it. */
  view: MatchView | null;
  /** Player whose private waters may be on screen. */
  viewer: PlayerIndex;
  handoff: { to: PlayerIndex; next: 'deploy' | 'battle' } | null;
  phase: BattlePhase;
  strike: Strike | null;
  quitPrompt: boolean;
  /** Room code from an invitation link. */
  invitation: string;
  /** Set while a seat in an online room is held. */
  uplink: Uplink | null;

  navigate: (screen: Screen) => void;
  chooseMode: (mode: GameMode) => void;
  setDifficulty: (difficulty: Difficulty) => void;
  setName: (player: PlayerIndex, name: string) => void;
  startDeployment: () => void;
  setFleet: (fleet: readonly Placement[]) => void;
  confirmDeployment: () => void;
  acceptHandoff: () => void;
  fireAt: (cell: CellIndex) => void;
  /** Another match of the same kind. Online both players have to want it. */
  playAgain: () => void;
  promptQuit: (open: boolean) => void;
  quitToMenu: () => void;

  /** Starts online play over the given connection. */
  boardRoom: (uplink: Uplink) => void;
  /** Takes a report from the server. Reports are shown one after another, each shot in full. */
  receive: (update: RoomUpdate) => void;
  /** The server closed the room. A finished match stays on screen. */
  loseRoom: () => void;
}

/** think: the computer's first shot of a turn. again: each shot it earned with a hit. */
const TIMING = {
  full: { think: 850, again: 450, flight: 780, miss: 750, hit: 900, sunk: 1700 },
  reduced: { think: 500, again: 350, flight: 180, miss: 650, hit: 700, sunk: 1100 },
} as const;
const timing = () => TIMING[useSettings.getState().effects];

/** At most one battle step is ever pending; leaving the battle cancels it. */
let pending: ReturnType<typeof setTimeout> | undefined;
const schedule = (step: () => void, ms: number) => {
  clearTimeout(pending);
  pending = setTimeout(step, ms);
};
const cancelPending = () => clearTimeout(pending);

let rng: Rng = createRng(randomSeed());
/** Makes a match reproducible in tests. */
export const seedGame = (seed: number): void => {
  rng = createRng(seed);
};

const DEFAULT_NAMES = ['Player 1', 'Player 2'] as const;
const STAGE_SCREENS = { lobby: 'lobby', deploy: 'deploy', battle: 'battle' } as const satisfies Record<string, Screen>;
/** Everything that belongs to one match, put away. */
const CLEARED = {
  match: null, view: null, fleets: [[], []], strike: null, phase: 'aim', handoff: null, quitPrompt: false,
} as const satisfies Partial<GameState>;

export const useGame = create<GameState>()((set, get) => {
  /** Shows a weapon on its way and returns how long it travels. */
  const launch = (attacker: PlayerIndex, cell: CellIndex): number => {
    const { flight } = timing();
    set({ strike: { attacker, cell, outcome: null }, phase: 'inflight' });
    audio.play('launch');
    emitFx({ type: 'launch', slot: attacker === get().viewer ? 'target' : 'home', cell, durationMs: flight });
    return flight;
  };

  /** Shows where it landed, together with the boards that record it. */
  const impact = (attacker: PlayerIndex, shot: Shot, boards: { view: MatchView; match: Match | null }, then: () => void) => {
    const { viewer, own, enemy } = boards.view;
    const { cell, outcome, sunk } = shot;
    const wreck = sunk && shipAt(attacker === viewer ? enemy.sunkShips : own.placements, cell);
    set({ ...boards, phase: 'impact', strike: { attacker, cell, outcome } });
    audio.play(outcome === 'miss' ? 'splash' : outcome === 'hit' ? 'hit' : 'destroyed');
    emitFx({
      type: 'impact',
      slot: attacker === viewer ? 'target' : 'home',
      cell,
      outcome,
      wreck: wreck ? shipCells(wreck) : [],
    });
    schedule(then, timing()[outcome]);
  };

  const showResult = (won: boolean) => {
    audio.play(won ? 'victory' : 'defeat');
    set({ screen: 'result', strike: null, quitPrompt: false });
  };

  /* ---------- Matches refereed on this device ---------- */

  const shoot = (attacker: PlayerIndex, cell: CellIndex) => {
    const flight = launch(attacker, cell);
    schedule(() => {
      const { match: current, viewer } = get();
      if (!current) return;
      const { match, shot } = fire(current, cell);
      impact(attacker, shot, { match, view: viewFor(match, viewer) }, settle);
    }, flight);
  };

  const settle = () => {
    const { match, mode, strike } = get();
    if (!match) return;
    if (match.winner !== null) {
      const won = mode === 'local' || match.winner !== COMPUTER;
      if (mode === 'single') useSettings.getState().recordResult(won);
      showResult(won);
      return;
    }
    const again = match.turn === strike?.attacker;
    if (mode === 'local' && !again) {
      set({ screen: 'handoff', handoff: { to: match.turn, next: 'battle' }, quitPrompt: false });
      return;
    }
    set({ strike: null, phase: 'aim' });
    if (mode === 'single' && match.turn === COMPUTER) computerTurn(again);
  };

  const computerTurn = (again: boolean) => {
    if (!again) audio.play('radar');
    schedule(() => {
      const { match, difficulty } = get();
      if (!match) return;
      // The computer receives the same projection a human opponent would see.
      const view = toPublicView(match.boards[opponentOf(COMPUTER)], match.rules);
      shoot(COMPUTER, chooseTarget(view, difficulty, match.rules, rng));
    }, timing()[again ? 'again' : 'think']);
  };

  const beginBattle = (fleets: GameState['fleets']) => {
    const match = createMatch(fleets, get().rules);
    return { fleets, match, view: viewFor(match, 0), phase: 'aim', strike: null, viewer: 0 } satisfies Partial<GameState>;
  };

  /* ---------- Matches refereed by the server ---------- */

  /** Reports that wait while an earlier shot is still on screen. */
  let inbox: RoomUpdate[] = [];
  let showing = false;
  /** When the viewer's own shot reaches its target. Its report usually arrives sooner. */
  let arrival = 0;

  const showNext = () => {
    const update = inbox.shift();
    showing = update !== undefined;
    if (!update) return;
    const { room, shot } = update;
    const { match: view } = room;
    if (!shot || !view) {
      enterStage(room);
      showNext();
      return;
    }
    const land = () =>
      impact(shot.attacker, shot, { view, match: null }, () => {
        set({ strike: null, phase: 'aim' });
        enterStage(room);
        if (room.stage === 'battle' && shot.attacker === room.seat && view.turn !== room.seat) audio.play('radar');
        showNext();
      });
    const { strike } = get();
    const airborne = strike?.attacker === shot.attacker && strike.cell === shot.cell;
    schedule(land, airborne ? Math.max(0, arrival - Date.now()) : launch(shot.attacker, shot.cell));
  };

  /** Brings names, boards and screen in line with the room. */
  const enterStage = ({ seat, stage, name, rival, rules, fleet, match: view }: RoomView) => {
    const { screen } = get();
    const other = rival?.name ?? 'Opponent';
    set({ viewer: seat, deploying: seat, rules, names: seat === 0 ? [name, other] : [other, name], view });
    if (stage === 'over') {
      if (screen !== 'result') showResult(view?.winner === seat);
      return;
    }
    const next = STAGE_SCREENS[stage];
    if (next === screen) return;
    set({ ...CLEARED, view, screen: next, fleets: seat === 0 ? [fleet, []] : [[], fleet] });
    if (stage === 'deploy' && screen === 'lobby') audio.play('radar');
  };

  const forgetReports = () => {
    cancelPending();
    inbox = [];
    showing = false;
  };

  return {
    screen: 'menu',
    mode: 'single',
    difficulty: useSettings.getState().difficulty,
    names: DEFAULT_NAMES,
    rules: { fleet: 'patrol', noTouching: true },
    deploying: 0,
    viewer: 0,
    ...CLEARED,
    invitation: '',
    uplink: null,

    navigate: (screen) => set({ screen }),
    chooseMode: (mode) => set({ mode }),
    setDifficulty: (difficulty) => {
      useSettings.getState().update({ difficulty });
      set({ difficulty });
    },
    setName: (player, name) =>
      set(({ names }) => ({ names: player === 0 ? [name, names[1]] : [names[0], name] })),

    startDeployment: () => {
      cancelPending();
      const { fleet, noTouching } = useSettings.getState();
      set(({ names }) => ({
        ...CLEARED,
        screen: 'deploy',
        names: [names[0].trim() || DEFAULT_NAMES[0], names[1].trim() || DEFAULT_NAMES[1]],
        rules: { fleet, noTouching },
        deploying: 0,
        viewer: 0,
      }));
    },

    setFleet: (fleet) =>
      set(({ deploying, fleets }) => ({ fleets: deploying === 0 ? [fleet, fleets[1]] : [fleets[0], fleet] })),

    confirmDeployment: () => {
      const { mode, deploying, fleets, rules, screen, uplink } = get();
      const fleet = fleets[deploying];
      if (screen !== 'deploy' || !isFleetReady(fleet, rules)) return;
      if (mode === 'online') {
        uplink?.send({ type: 'deploy', fleet });
      } else if (mode === 'single') {
        set({ ...beginBattle([fleet, randomFleet(rng, rules)]), screen: 'battle' });
      } else if (deploying === 0) {
        set({ screen: 'handoff', handoff: { to: 1, next: 'deploy' } });
      } else {
        set({ ...beginBattle(fleets), screen: 'handoff', handoff: { to: 0, next: 'battle' } });
      }
    },

    acceptHandoff: () => {
      const { handoff, match } = get();
      if (!handoff) return;
      set({
        screen: handoff.next,
        handoff: null,
        viewer: handoff.to,
        view: match && viewFor(match, handoff.to),
        strike: null,
        phase: 'aim',
        ...(handoff.next === 'deploy' ? { deploying: handoff.to } : {}),
      });
    },

    fireAt: (cell) => {
      const { view, mode, phase, screen, strike, uplink } = get();
      if (!view || screen !== 'battle' || phase !== 'aim' || strike || view.winner !== null) return;
      if (view.turn !== view.viewer || view.enemy.cells[cell] !== 'unknown') return;
      if (mode !== 'online') shoot(view.viewer, cell);
      // The weapon flies at once; what it hit is up to the server.
      else if (uplink?.send({ type: 'fire', cell })) arrival = Date.now() + launch(view.viewer, cell);
    },

    playAgain: () => {
      const { mode, uplink, startDeployment } = get();
      if (mode === 'online') uplink?.send({ type: 'rematch' });
      else startDeployment();
    },

    promptQuit: (quitPrompt) => set({ quitPrompt }),
    quitToMenu: () => {
      const { uplink } = get();
      forgetReports();
      uplink?.leave();
      set({ ...CLEARED, screen: 'menu', uplink: null, ...(uplink ? { names: DEFAULT_NAMES } : {}) });
    },

    boardRoom: (uplink) => {
      forgetReports();
      set({ ...CLEARED, mode: 'online', uplink });
    },
    receive: (update) => {
      if (update.sync) {
        forgetReports();
        set({ strike: null, phase: 'aim' });
      }
      inbox.push(update);
      if (!showing) showNext();
    },
    loseRoom: () => {
      forgetReports();
      if (get().screen === 'result') set({ uplink: null });
      else set({ ...CLEARED, screen: 'modes', mode: 'online', uplink: null, names: DEFAULT_NAMES });
    },
  };
});

/** Name shown for a player in the current mode. */
export const playerName = (state: Pick<GameState, 'mode' | 'names'>, player: PlayerIndex): string =>
  state.mode === 'single' ? (player === COMPUTER ? 'Enemy' : 'You') : state.names[player];
