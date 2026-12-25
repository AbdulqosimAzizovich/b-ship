import { memo, type CSSProperties } from 'react';
import type { ShipTone } from '@/components/board/ShipSilhouette';
import { SisterShips, rowSpan } from '@/components/fleet/SisterShips';
import { SHIPS } from '@/engine';
import { cn } from '@/lib/cn';
import type { Condition, SquadronState } from '@/lib/squadrons';

const TONES: Record<Condition, ShipTone> = { afloat: 'own', damaged: 'damaged', sunk: 'wreck' };

interface FleetStatusProps {
  label: string;
  squadrons: readonly SquadronState[];
  /** strip: classes side by side. list: one class per row. */
  layout: 'strip' | 'list';
}

/** Every ship of a fleet, drawn to scale and coloured by its condition. */
export const FleetStatus = memo(function FleetStatus({ label, squadrons, layout }: FleetStatusProps) {
  const strip = layout === 'strip';
  const spans = squadrons.map(({ ship, ships }) => rowSpan(ship, ships.length));
  // The strip leaves a cell between classes; the list has to fit its longest row.
  const cells = strip ? spans.reduce((sum, span) => sum + span + 1, -1) : Math.max(...spans);
  return (
    <div className="@container">
      <ul
        aria-label={label}
        className={strip ? 'flex justify-between' : 'grid content-start gap-1.5'}
        style={{ '--unit': `min(${strip ? '1.75rem' : '1.5rem'}, calc(100cqw / ${cells.toFixed(1)}))` } as CSSProperties}
      >
        {squadrons.map(({ ship, ships }) => {
          const { name } = SHIPS[ship];
          const afloat = ships.filter((condition) => condition !== 'sunk').length;
          const damaged = ships.filter((condition) => condition === 'damaged').length;
          return (
            <li
              key={ship}
              aria-label={`${name}: ${afloat} of ${ships.length} afloat${damaged > 0 ? `, ${damaged} damaged` : ''}`}
              className="min-w-0"
            >
              <span className={cn('flex items-baseline justify-between gap-2 text-[0.8125rem] leading-tight', strip && 'max-sm:hidden')}>
                <span className={cn('truncate transition-colors', afloat === 0 ? 'text-mute line-through' : 'text-ink')}>{name}</span>
                {!strip && (
                  <span className={cn('data text-xs', afloat === 0 ? 'text-[#ff8f9b]' : damaged > 0 ? 'text-warn' : 'text-mute')}>
                    {afloat === 0 ? 'Sunk' : `${afloat}/${ships.length}`}
                  </span>
                )}
              </span>
              <SisterShips ship={ship} tones={ships.map((condition) => TONES[condition])} />
            </li>
          );
        })}
      </ul>
    </div>
  );
});
