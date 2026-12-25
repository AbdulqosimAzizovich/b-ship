/** Proof of a seat in a room. */
export interface SeatTicket {
  readonly code: string;
  readonly token: string;
}

const KEY = 'battleship-seat';

const read = (storage: Storage): SeatTicket | null => {
  try {
    const { code, token } = JSON.parse(storage.getItem(KEY) ?? '{}') as Partial<SeatTicket>;
    return code && token ? { code, token } : null;
  } catch {
    return null;
  }
};

/*
 * The tab's own storage survives a reload and nothing else, so two tabs can hold two seats.
 * A copy for the whole browser lets a player who closed the tab return through the invitation.
 */
export const seats = {
  /** The seat this tab held before it was reloaded. */
  ofTab: (): SeatTicket | null => read(sessionStorage),
  /** The last seat taken in this browser, if it was in the given room. */
  inRoom: (code: string): SeatTicket | null => {
    const last = read(localStorage);
    return last?.code === code ? last : null;
  },
  keep: (ticket: SeatTicket): void => {
    for (const storage of [sessionStorage, localStorage]) storage.setItem(KEY, JSON.stringify(ticket));
  },
  /** Forgets this tab's seat. `everywhere` also gives up the way back. */
  drop: (everywhere: boolean): void => {
    sessionStorage.removeItem(KEY);
    if (everywhere) localStorage.removeItem(KEY);
  },
};
