import { memo, useCallback, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { BOARD_SIZE, CELL_COUNT, cellLabel, colOf, rowOf, toIndex, type CellIndex, type PublicCell } from '@/engine';
import { cn } from '@/lib/cn';
import { Mark } from './Mark';

const CELLS = Array.from({ length: CELL_COUNT }, (_, index) => index);

interface CellProps {
  index: CellIndex;
  label: string;
  state: PublicCell;
  dimmed: boolean;
  enabled: boolean;
  tabbable: boolean;
}

const Cell = memo(function Cell({ index, label, state, dimmed, enabled, tabbable }: CellProps) {
  return (
    <button
      type="button"
      data-cell={index}
      aria-label={label}
      aria-disabled={!enabled}
      tabIndex={tabbable ? 0 : -1}
      className={cn('relative focus-visible:z-10 focus-visible:-outline-offset-2', enabled ? 'cursor-crosshair' : 'cursor-default')}
    >
      {dimmed && <span className="absolute inset-0 bg-abyss/50" />}
      <Mark state={state} />
    </button>
  );
});

interface CellGridProps {
  label: string;
  /** Extra words after the coordinate, for assistive technology. */
  describe: (cell: CellIndex) => string;
  states?: readonly PublicCell[];
  dimmed?: ReadonlySet<CellIndex>;
  isEnabled: (cell: CellIndex) => boolean;
  onActivate: (cell: CellIndex) => void;
  /** Cell under the mouse or keyboard focus. */
  onPoint: (cell: CellIndex | null) => void;
}

const STEP: Record<string, readonly [number, number]> = {
  ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1],
};

const cellFrom = (target: EventTarget | null): CellIndex | null => {
  const cell = (target as HTMLElement | null)?.closest?.<HTMLElement>('[data-cell]');
  return cell ? Number(cell.dataset.cell) : null;
};

/** 100 focusable cells with a single tab stop and arrow-key movement. */
export function CellGrid({ label, describe, states, dimmed, isEnabled, onActivate, onPoint }: CellGridProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [focusCell, setFocusCell] = useState<CellIndex>(0);

  const onKeyDown = (event: KeyboardEvent) => {
    const step = STEP[event.key];
    const from = cellFrom(event.target);
    if (!step || from === null) return;
    event.preventDefault();
    const clamp = (value: number) => Math.min(BOARD_SIZE - 1, Math.max(0, value));
    const next = toIndex(clamp(rowOf(from) + step[0]), clamp(colOf(from) + step[1]));
    ref.current?.querySelector<HTMLElement>(`[data-cell="${next}"]`)?.focus();
  };

  const onPointerOver = useCallback(
    (event: PointerEvent) => {
      // Touch has no hover; a tap must not leave a stale highlight behind.
      if (event.pointerType !== 'touch') onPoint(cellFrom(event.target));
    },
    [onPoint],
  );

  return (
    <div
      ref={ref}
      role="group"
      aria-label={label}
      className="absolute inset-0 grid grid-cols-10 grid-rows-10"
      onKeyDown={onKeyDown}
      onPointerOver={onPointerOver}
      onPointerLeave={() => onPoint(null)}
      onFocus={(event) => {
        const cell = cellFrom(event.target);
        if (cell === null) return;
        setFocusCell(cell);
        if ((event.target as HTMLElement).matches(':focus-visible')) onPoint(cell);
      }}
      onBlur={() => onPoint(null)}
      onClick={(event) => {
        const cell = cellFrom(event.target);
        if (cell !== null && isEnabled(cell)) onActivate(cell);
      }}
    >
      {CELLS.map((index) => {
        const extra = describe(index);
        return (
          <Cell
            key={index}
            index={index}
            label={extra ? `${cellLabel(index)}, ${extra}` : cellLabel(index)}
            state={states?.[index] ?? 'unknown'}
            dimmed={dimmed?.has(index) ?? false}
            enabled={isEnabled(index)}
            tabbable={index === focusCell}
          />
        );
      })}
    </div>
  );
}
