import { Check } from 'lucide-react';
import type { PointerEvent } from 'react';
import { SisterShips } from '@/components/fleet/SisterShips';
import { SHIPS, type Placement, type ShipClass, type Squadron } from '@/engine';
import { cn } from '@/lib/cn';
import { cellsText } from '@/lib/fleetText';

interface DockCardProps {
  squadron: Squadron;
  /** How many of them are already on the chart. */
  placed: number;
  current: boolean;
  disabled: boolean;
  onChoose: (ship: ShipClass) => void;
  onPress: (event: PointerEvent<HTMLElement>, ship: ShipClass, from: Placement | null) => void;
}

/** One class of ships in port. Ships that have sailed go dark. The list sets `--longest`, its widest row in cells. */
export function DockCard({ squadron: { ship, count }, placed, current, disabled, onChoose, onPress }: DockCardProps) {
  const { name, length } = SHIPS[ship];
  const left = count - placed;
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={current}
      onPointerDown={left > 0 ? (event) => onPress(event, ship, null) : undefined}
      onClick={() => onChoose(ship)}
      className={cn(
        '@container relative grid h-full min-h-14 w-full touch-none grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 rounded-control border px-3 py-1.5 text-left transition-colors max-sm:px-2.5',
        'lg:grid-cols-[5.5rem_1fr_auto] lg:grid-rows-[auto_auto] lg:gap-y-0',
        left > 0 && !disabled && 'cursor-grab',
        current ? 'border-cyan bg-tactical' : 'border-line bg-panel/80 enabled:hover:border-line-strong',
      )}
    >
      <span className="text-sm leading-tight font-medium whitespace-nowrap lg:self-end">{name}</span>
      <span className={cn('text-xs leading-tight lg:row-start-2 lg:self-start max-lg:sr-only', current ? 'text-ink/85' : 'text-mute')}>{cellsText(length)}</span>
      <span className={cn('data justify-self-end text-xs whitespace-nowrap lg:order-last lg:row-span-2 lg:w-12 lg:text-right', left === 0 ? 'text-success' : current ? 'text-ink' : 'text-mute')}>
        {left > 0 ? `${left} left` : <><Check aria-hidden className="ml-auto size-4" /><span className="sr-only">all placed</span></>}
      </span>
      <span className="col-span-2 lg:col-span-1 lg:col-start-2 lg:row-span-2 lg:row-start-1 [--unit:min(1.35rem,calc((100cqw-1.5rem)/var(--longest)))] lg:[--unit:1.4rem]">
        <SisterShips ship={ship} tones={Array.from({ length: count }, (_, i) => (i < left ? 'own' : 'lost'))} />
      </span>
    </button>
  );
}
