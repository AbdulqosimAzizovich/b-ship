import type { CellIndex, ShotOutcome } from '@/engine';

/** Which board on screen an effect belongs to. */
export type BoardSlot = 'target' | 'home';

export type FxEvent =
  | { type: 'launch'; slot: BoardSlot; cell: CellIndex; durationMs: number }
  | { type: 'impact'; slot: BoardSlot; cell: CellIndex; outcome: ShotOutcome; wreck: readonly CellIndex[] };

type Listener = (event: FxEvent) => void;
const listeners = new Set<Listener>();

export const emitFx = (event: FxEvent): void => listeners.forEach((listener) => listener(event));

export const onFx = (listener: Listener): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
