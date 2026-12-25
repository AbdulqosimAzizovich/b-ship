import type { HTMLAttributes } from 'react';
import { BOARD_SIZE, SHIPS, type Placement } from '@/engine';
import { cn } from '@/lib/cn';
import { ShipSilhouette, type ShipTone } from './ShipSilhouette';

interface ShipOnBoardProps extends HTMLAttributes<HTMLDivElement> {
  placement: Placement;
  tone?: ShipTone;
}

/** Positions a ship drawing over the cells it occupies. */
export function ShipOnBoard({ placement, tone, className, style, ...rest }: ShipOnBoardProps) {
  const { ship, row, col, orientation } = placement;
  const percent = (cells: number) => `${(cells / BOARD_SIZE) * 100}%`;
  const length = SHIPS[ship].length;
  return (
    <div
      className={cn('absolute', className)}
      style={{
        left: percent(col),
        top: percent(row),
        width: percent(orientation === 'horizontal' ? length : 1),
        height: percent(orientation === 'horizontal' ? 1 : length),
        ...style,
      }}
      {...rest}
    >
      <ShipSilhouette ship={ship} orientation={orientation} tone={tone} className="size-full" />
    </div>
  );
}
