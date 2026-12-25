import { ShipSilhouette, type ShipTone } from '@/components/board/ShipSilhouette';
import { SHIPS, type ShipClass } from '@/engine';
import { cn } from '@/lib/cn';

interface SisterShipsProps {
  ship: ShipClass;
  /** One entry per ship. */
  tones: readonly ShipTone[];
  className?: string;
}

/** Width of a row of sister ships in cells, gaps included. */
export const rowSpan = (ship: ShipClass, count: number): number => SHIPS[ship].length * count + (count - 1) * 0.2;

/** Ships of one class side by side. The parent sets `--unit`, the width of one cell, so classes compare at a glance. */
export function SisterShips({ ship, tones, className }: SisterShipsProps) {
  return (
    <span aria-hidden className={cn('flex gap-[calc(var(--unit)*0.2)]', className)}>
      {tones.map((tone, i) => (
        <span key={i} className="block shrink-0" style={{ width: `calc(var(--unit) * ${SHIPS[ship].length})` }}>
          <ShipSilhouette ship={ship} tone={tone} className="block h-auto w-full" />
        </span>
      ))}
    </span>
  );
}
