import { memo, useMemo, type CSSProperties } from 'react';
import { anchorOf, closedWaters, colOf, rowOf, type MatchRules, type Placement, type PublicBoardView } from '@/engine';
import { ClosedWaters } from './ClosedWaters';
import { Mark } from './Mark';
import { ShipOnBoard } from './ShipOnBoard';

interface OpenWatersProps {
  ships: readonly Placement[];
  /** What the opponent's shots have done here. */
  view: PublicBoardView;
  rules: MatchRules;
  /** Brings the ships still afloat into sight one after another, for eyes that see them for the first time. */
  surfacing?: boolean;
}

/** Waters without secrets: every ship is in sight, whether it was hit or not. */
export const OpenWaters = memo(function OpenWaters({ ships, view, rules, surfacing = false }: OpenWatersProps) {
  const closed = useMemo(() => closedWaters(view.sunkShips, rules), [view, rules]);
  const wrecks = new Set(view.sunkShips.map(anchorOf));
  return (
    <>
      <ClosedWaters cells={closed} />
      {ships.map((placement, i) => {
        const sunk = wrecks.has(anchorOf(placement));
        return (
          <ShipOnBoard
            key={anchorOf(placement)}
            placement={placement}
            tone={sunk ? 'wreck' : 'own'}
            className={surfacing && !sunk ? 'surface' : ''}
            style={{ '--place': i } as CSSProperties}
          />
        );
      })}
      {view.cells.map((state, cell) => state !== 'unknown' && (
        <div key={cell} className="absolute size-1/10" style={{ left: `${colOf(cell) * 10}%`, top: `${rowOf(cell) * 10}%` }}>
          <Mark state={state} />
        </div>
      ))}
    </>
  );
});
