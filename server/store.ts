import type { PlayerIndex } from '../src/engine';
import type { Charter, Seat } from './room';

/**
 * Memory shared by several servers, for hosts that run more than one. A single server needs none.
 * It may be slow, fail or forget: every server keeps its own copy and mends what it left there.
 */
export interface Store {
  /** Resolves to nothing when there is nothing under the key, or when the store cannot tell. */
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<unknown>;
}

/** A seat as the servers share it. It brings the terms of the room along, so any one copy is enough to open it. */
export interface Copy {
  readonly charter: Charter;
  /** Null as long as nobody has sat there. */
  readonly seat: Seat | null;
}

const keyOf = (code: string, index: PlayerIndex) => `${code}:${index}`;

export const readCopy = async (store: Store, code: string, index: PlayerIndex): Promise<Copy | null> =>
  ((await store.get(keyOf(code, index))) as Copy | null | undefined) ?? null;

export const writeCopy = (store: Store, index: PlayerIndex, copy: Copy): Promise<unknown> =>
  store.set(keyOf(copy.charter.code, index), copy);

/** Pauses before each attempt, in milliseconds. */
const PATIENT = [0, 0, 300, 900];
/** For work that others are waiting behind. */
export const BRISK = [0, 0, 0];

/** Tries until it works, within reason. Tells whether it did. */
export async function insist(attempt: () => Promise<boolean>, pauses = PATIENT): Promise<boolean> {
  for (const pause of pauses) {
    if (pause) await new Promise((resolve) => setTimeout(resolve, pause));
    if (await attempt().catch(() => false)) return true;
  }
  return false;
}
