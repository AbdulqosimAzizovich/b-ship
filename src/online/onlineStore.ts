import { create } from 'zustand';
import type { MatchRules } from '@/engine';
import { useGame } from '@/state/gameStore';
import { Connection } from './connection';
import type { ClientMessage, Refusal, RoomView, ServerMessage } from './protocol';
import { seats, type SeatTicket } from './seats';

/** off: not in a room. connecting: asking for a seat. open: seated. lost: seated, but the line is down. */
export type LinkState = 'off' | 'connecting' | 'open' | 'lost';
export type Problem = Refusal | 'unreachable';

interface OnlineState {
  link: LinkState;
  /** Why the last attempt failed or the last room ended. */
  problem: Problem | null;
  /** Latest news from the room. It can run ahead of the shot that is still on screen. */
  room: RoomView | null;
  /** Addresses at which other computers reach this server. */
  origins: readonly string[];

  host: (name: string, rules: MatchRules) => void;
  join: (name: string, code: string) => void;
  /** Returns to the seat this tab held before a reload. */
  resume: (ticket: SeatTicket) => void;
  clearProblem: () => void;
}

export const useOnline = create<OnlineState>()((set, get) => {
  let line: Connection | null = null;
  let ticket: SeatTicket | null = null;

  const hangUp = () => {
    line?.close();
    line = null;
    ticket = null;
  };

  const uplink = {
    send: (message: ClientMessage) => get().link === 'open' && line !== null && line.send(message),
    leave: () => {
      line?.send({ type: 'leave' });
      seats.drop(true);
      hangUp();
      set({ link: 'off', room: null, problem: null });
    },
  };

  const listen = (message: ServerMessage) => {
    switch (message.type) {
      case 'seated': {
        const { code, token, origins } = message;
        ticket = { code, token };
        seats.keep(ticket);
        set({ link: 'open', origins });
        if (!useGame.getState().uplink) useGame.getState().boardRoom(uplink);
        return;
      }
      case 'room':
        set({ room: message.room });
        useGame.getState().receive(message);
        return;
      case 'refused':
        // Another window of this browser may still hold the seat, so only this tab forgets it.
        seats.drop(message.reason !== 'replaced');
        hangUp();
        // Once the result is on screen, a room that closes behind it is no news.
        set({ link: 'off', problem: useGame.getState().screen === 'result' ? null : message.reason });
        if (useGame.getState().uplink) useGame.getState().loseRoom();
        return;
      case 'beat':
    }
  };

  const call = (first: ClientMessage) => {
    hangUp();
    set({ link: 'connecting', problem: null, room: null });
    line = new Connection({
      greeting: () => (ticket ? { type: 'resume', ...ticket } : first),
      message: listen,
      down: () => {
        // A seat is worth calling back for. A first attempt just reports that nobody answered.
        if (ticket) set({ link: 'lost' });
        else set({ link: 'off', problem: 'unreachable' });
        return ticket !== null;
      },
      // A shot on its way would vanish in mid-air.
      quiet: () => ticket !== null && useGame.getState().strike === null,
    });
  };

  return {
    link: 'off',
    problem: null,
    room: null,
    origins: [],
    host: (name, rules) => call({ type: 'create', name, rules }),
    join: (name, code) => {
      const old = seats.inRoom(code);
      call({ type: 'join', name, code, ...(old ? { token: old.token } : {}) });
    },
    resume: (held) => {
      call({ type: 'resume', ...held });
      ticket = held;
      useGame.getState().boardRoom(uplink);
      useGame.getState().navigate('lobby');
    },
    clearProblem: () => set({ problem: null }),
  };
});

// Old trouble is forgotten on the way back to the menu.
useGame.subscribe(({ screen }, previous) => {
  if (screen === 'menu' && previous.screen !== 'menu') useOnline.getState().clearProblem();
});
