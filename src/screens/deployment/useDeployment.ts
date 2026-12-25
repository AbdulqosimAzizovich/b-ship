import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { audio } from '@/audio/audioEngine';
import {
  BOARD_SIZE, FLEETS, SHIPS, colOf, countOf, createRng, placeShip, randomFleet, randomSeed, rotatePlacement, rowOf,
  shipAt, validatePlacement, type CellIndex, type FleetKind, type Orientation, type Placement, type PlacementCheck,
  type ShipClass,
} from '@/engine';
import { useGame } from '@/state/gameStore';

/** Pointer travel in px before a press becomes a drag. */
const DRAG_THRESHOLD = 5;

/** The ship in hand: one lying on the chart, or the next of its class still in port. */
export interface HeldShip {
  ship: ShipClass;
  from: Placement | null;
}

export interface DragState extends HeldShip {
  orientation: Orientation;
  /** Cell size in px, so the carried ship matches the board. */
  cell: number;
  /** Where the pointer holds the ship, in cells from the bow end and across the beam. */
  grab: { along: number; across: number };
  /** Raises the ship above a fingertip. */
  lift: number;
}

export interface Preview {
  placement: Placement;
  check: PlacementCheck;
}

const flip = (orientation: Orientation): Orientation => (orientation === 'horizontal' ? 'vertical' : 'horizontal');
const without = (fleet: readonly Placement[], ship: Placement | null) => fleet.filter((other) => other !== ship);

export function explain(check: PlacementCheck): string {
  if (check.valid) return '';
  if (check.reason === 'out-of-bounds') return 'That position runs off the chart.';
  const other = SHIPS[check.blockedBy].name;
  return check.reason === 'overlap' ? `A ${other} is already there.` : `Too close to a ${other}. Leave one clear cell.`;
}

/** Another ship of the same class if one is left in port, otherwise the largest one there. */
function nextInPort(fleet: readonly Placement[], kind: FleetKind, same?: ShipClass): HeldShip | null {
  const classes = FLEETS[kind].filter(({ ship, count }) => countOf(fleet, ship) < count).map(({ ship }) => ship);
  const ship = classes.find((id) => id === same) ?? classes[0];
  return ship ? { ship, from: null } : null;
}

/** Selection, pointer dragging, keyboard control and validation for placing one fleet. */
export function useDeployment(locked: boolean) {
  const fleet = useGame((state) => state.fleets[state.deploying]);
  const rules = useGame((state) => state.rules);
  const setFleet = useGame((state) => state.setFleet);

  const [held, setHeld] = useState<HeldShip | null>(() => nextInPort(fleet, rules.fleet));
  const [orientation, setOrientation] = useState<Orientation>('horizontal');
  const [pointed, setPointed] = useState<CellIndex | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [dropCell, setDropCell] = useState<{ row: number; col: number } | null>(null);
  /** The last refusal. Its number restarts the shake when the same one comes twice. */
  const [refusal, setRefusal] = useState<{ text: string; id: number } | null>(null);

  const fieldRef = useRef<HTMLDivElement>(null);
  const carriedRef = useRef<HTMLDivElement>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const stopTracking = useRef<(() => void) | null>(null);
  const live = useRef({ fleet, held, drag, dropCell });
  useEffect(() => {
    live.current = { fleet, held, drag, dropCell };
  });

  const refuse = useCallback((text: string) => {
    audio.play('deny');
    setRefusal((last) => ({ text, id: (last?.id ?? 0) + 1 }));
  }, []);

  /** Puts a ship down, or moves the one that lay at `from`. */
  const commit = useCallback(
    (placement: Placement, from: Placement | null): boolean => {
      const { fleet: current } = live.current;
      const check = validatePlacement(placement, without(current, from), rules);
      if (!check.valid) {
        refuse(explain(check));
        return false;
      }
      const next = placeShip(current, placement, rules, from ?? undefined);
      setFleet(next);
      setRefusal(null);
      setHeld(from ? { ship: placement.ship, from: placement } : nextInPort(next, rules.fleet, placement.ship));
      audio.play('place');
      return true;
    },
    [refuse, rules, setFleet],
  );

  const returnToPort = useCallback(
    (placement: Placement) => {
      setFleet(without(live.current.fleet, placement));
      setHeld({ ship: placement.ship, from: null });
      setRefusal(null);
    },
    [setFleet],
  );

  /** Moves the carried ship with the pointer and works out the cell beneath it. */
  const track = useCallback((state: DragState) => {
    const field = fieldRef.current?.getBoundingClientRect();
    if (!field) return;
    const horizontal = state.orientation === 'horizontal';
    const left = pointer.current.x - (horizontal ? state.grab.along : state.grab.across) * state.cell;
    const top = pointer.current.y - (horizontal ? state.grab.across : state.grab.along) * state.cell - state.lift;
    if (carriedRef.current) carriedRef.current.style.transform = `translate3d(${left}px, ${top}px, 0)`;

    const holdX = pointer.current.x;
    const holdY = pointer.current.y - state.lift;
    const margin = state.cell * 0.6;
    const over =
      holdX > field.left - margin && holdX < field.right + margin && holdY > field.top - margin && holdY < field.bottom + margin;
    const next = over
      ? { row: Math.round((top - field.top) / state.cell), col: Math.round((left - field.left) / state.cell) }
      : null;
    setDropCell((previous) => (previous?.row === next?.row && previous?.col === next?.col ? previous : next));
  }, []);

  useEffect(() => {
    if (drag) track(drag);
  }, [drag, track]);
  useEffect(() => () => stopTracking.current?.(), []);

  /** Follows a press on a ship. `from` is its place on the chart, or null for the next one in port. */
  const beginPress = useCallback(
    (event: ReactPointerEvent<HTMLElement>, ship: ShipClass, from: Placement | null) => {
      if (event.button !== 0 || !fieldRef.current || locked) return;
      stopTracking.current?.();
      const start = { x: event.clientX, y: event.clientY };
      pointer.current = start;
      const cell = fieldRef.current.getBoundingClientRect().width / BOARD_SIZE;
      const box = event.currentTarget.getBoundingClientRect();
      const facing = from?.orientation ?? orientation;
      const grab = from
        ? facing === 'horizontal'
          ? { along: (start.x - box.left) / cell, across: (start.y - box.top) / cell }
          : { along: (start.y - box.top) / cell, across: (start.x - box.left) / cell }
        : { along: SHIPS[ship].length / 2, across: 0.5 };
      const carried: DragState = {
        ship, from, orientation: facing, cell, grab, lift: event.pointerType === 'touch' ? cell * 1.3 : 0,
      };
      const pointerId = event.pointerId;
      let dragging = false;

      const onMove = (move: PointerEvent) => {
        if (move.pointerId !== pointerId) return;
        pointer.current = { x: move.clientX, y: move.clientY };
        if (!dragging) {
          if (Math.hypot(move.clientX - start.x, move.clientY - start.y) < DRAG_THRESHOLD) return;
          dragging = true;
          setHeld({ ship, from });
          live.current.drag = carried;
          setDrag(carried);
          return;
        }
        if (live.current.drag) track(live.current.drag);
      };
      const finish = (up: PointerEvent, cancelled: boolean) => {
        if (up.pointerId !== pointerId) return;
        stopTracking.current?.();
        const { drag: active, dropCell: target } = live.current;
        setDrag(null);
        setDropCell(null);
        if (!dragging || !active || cancelled) return;
        if (target) {
          if (commit({ ship, ...target, orientation: active.orientation }, from)) setOrientation(active.orientation);
        } else if (from) returnToPort(from);
      };
      const onUp = (up: PointerEvent) => finish(up, false);
      const onCancel = (up: PointerEvent) => finish(up, true);
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
      stopTracking.current = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
        stopTracking.current = null;
      };
    },
    [commit, locked, orientation, returnToPort, track],
  );

  const rotate = useCallback(() => {
    const { drag: active, held: hand, fleet: current } = live.current;
    if (active) {
      setDrag({ ...active, orientation: flip(active.orientation) });
      return;
    }
    if (!hand?.from) {
      audio.play('click');
      setOrientation(flip);
      return;
    }
    const rotated = rotatePlacement(hand.from, without(current, hand.from), rules);
    if (rotated) commit(rotated, hand.from);
    else refuse(`No room to turn the ${SHIPS[hand.ship].name} here.`);
  }, [commit, refuse, rules]);

  useEffect(() => {
    if (locked) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const { held: hand } = live.current;
      if (event.key.toLowerCase() === 'r') rotate();
      else if (event.key === 'Delete' && hand?.from) returnToPort(hand.from);
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [locked, returnToPort, rotate]);

  /** Puts the ship in hand on a cell. On a cell with a ship, that ship is picked up instead. */
  const placeAt = useCallback(
    (cell: CellIndex) => {
      const { held: hand, fleet: current } = live.current;
      const there = shipAt(current, cell);
      if (there && there !== hand?.from) {
        setHeld({ ship: there.ship, from: there });
        return;
      }
      if (!hand) return;
      commit({ ship: hand.ship, row: rowOf(cell), col: colOf(cell), orientation: hand.from?.orientation ?? orientation }, hand.from);
    },
    [commit, orientation],
  );

  /** Picks a class from the list: its next ship in port, or else its ships on the chart in turn. */
  const choose = useCallback(
    (ship: ShipClass) => {
      const { held: hand, fleet: current } = live.current;
      const sisters = current.filter((placement) => placement.ship === ship);
      const inPort = FLEETS[rules.fleet].some((squadron) => squadron.ship === ship && squadron.count > sisters.length);
      const next = sisters[(sisters.findIndex((sister) => sister === hand?.from) + 1) % sisters.length];
      setHeld({ ship, from: inPort ? null : (next ?? null) });
    },
    [rules.fleet],
  );

  const randomize = useCallback(() => {
    setFleet(randomFleet(createRng(randomSeed()), rules));
    setHeld(null);
    setRefusal(null);
    audio.play('place');
  }, [rules, setFleet]);

  const reset = useCallback(() => {
    setFleet([]);
    setHeld(nextInPort([], rules.fleet));
    setOrientation('horizontal');
    setRefusal(null);
  }, [rules.fleet, setFleet]);

  const preview = useMemo<Preview | null>(() => {
    const from = drag ? drag.from : (held?.from ?? null);
    let placement: Placement | null = null;
    if (drag) placement = dropCell && { ship: drag.ship, ...dropCell, orientation: drag.orientation };
    else if (held && pointed !== null && !locked) {
      placement = { ship: held.ship, row: rowOf(pointed), col: colOf(pointed), orientation: from?.orientation ?? orientation };
    }
    return placement && { placement, check: validatePlacement(placement, without(fleet, from), rules) };
  }, [drag, dropCell, fleet, held, locked, orientation, pointed, rules]);

  return {
    fleet, held, setHeld, orientation, drag, preview, refusal, fieldRef, carriedRef,
    setPointed, beginPress, rotate, placeAt, choose, randomize, reset,
  };
}
