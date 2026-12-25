import type { ReactNode, Ref } from 'react';
import { COLUMN_LABELS, colOf, rowOf, type CellIndex } from '@/engine';
import type { BoardSlot } from '@/fx/fxBus';
import { cn } from '@/lib/cn';
import { ChartWater } from './ChartWater';

interface BoardFrameProps {
  /** Picks the sea chart, so each side of the battle has its own waters. */
  chart: number;
  slot?: BoardSlot;
  /** Coordinates to highlight. */
  active?: CellIndex | null;
  /** Brightens the frame while this board is in play. */
  live?: boolean;
  fieldRef?: Ref<HTMLDivElement>;
  className?: string;
  children: ReactNode;
}

/** 10x10 field with A-J and 1-10 along its edges. Size it by setting a width. */
export function BoardFrame({ chart, slot, active = null, live = true, fieldRef, className, children }: BoardFrameProps) {
  const label = (lit: boolean) => cn('flex items-center justify-center transition-colors', lit ? 'text-cyan' : 'text-mute');
  return (
    <div
      className={cn(
        'data grid content-start grid-cols-[var(--gutter)_minmax(0,1fr)] grid-rows-[var(--gutter)_auto] text-[clamp(0.625rem,0.8vw,0.8125rem)] select-none',
        className,
      )}
    >
      <div aria-hidden className="col-start-2 grid grid-cols-10">
        {COLUMN_LABELS.map((name, col) => (
          <span key={name} className={label(active !== null && colOf(active) === col)}>
            {name}
          </span>
        ))}
      </div>
      <div aria-hidden className="col-start-1 row-start-2 grid grid-rows-10">
        {COLUMN_LABELS.map((name, row) => (
          <span key={name} className={label(active !== null && rowOf(active) === row)}>
            {row + 1}
          </span>
        ))}
      </div>
      <div
        ref={fieldRef}
        data-slot={slot}
        className={cn(
          'relative col-start-2 row-start-2 aspect-square overflow-hidden rounded-control outline-1 transition-[outline-color,filter] duration-300',
          live ? 'outline-line-strong' : 'outline-line brightness-[0.8] saturate-[0.85]',
        )}
      >
        <ChartWater seed={chart} />
        <div
          aria-hidden
          className="absolute inset-0 bg-[linear-gradient(to_right,rgb(138_234_255/0.16)_1px,transparent_1px),linear-gradient(to_bottom,rgb(138_234_255/0.16)_1px,transparent_1px)] bg-[size:10%_10%] bg-[position:-0.5px_-0.5px]"
        />
        {children}
      </div>
    </div>
  );
}
