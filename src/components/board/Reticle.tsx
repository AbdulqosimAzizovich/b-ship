import { colOf, rowOf, type CellIndex } from '@/engine';
import { cn } from '@/lib/cn';

type ReticleTone = 'hover' | 'locked' | 'incoming';

const TONE: Record<ReticleTone, string> = {
  hover: 'text-ice',
  locked: 'text-cyan',
  incoming: 'text-danger',
};

/** Bracket that marks a cell, with guide bands leading to its coordinates. */
export function Reticle({ cell, tone }: { cell: CellIndex; tone: ReticleTone }) {
  const row = rowOf(cell);
  const col = colOf(cell);
  const move = tone === 'hover' ? 'transition-transform duration-75' : '';
  return (
    <div aria-hidden className={cn('pointer-events-none absolute inset-0 overflow-hidden', TONE[tone])}>
      <div className={cn('absolute inset-x-0 top-0 h-1/10 bg-current opacity-10', move)} style={{ transform: `translateY(${row * 100}%)` }} />
      <div className={cn('absolute inset-y-0 left-0 w-1/10 bg-current opacity-10', move)} style={{ transform: `translateX(${col * 100}%)` }} />
      <div className={cn('absolute top-0 left-0 size-1/10', move)} style={{ transform: `translate(${col * 100}%, ${row * 100}%)` }}>
        <svg
          key={tone === 'hover' ? 'hover' : cell}
          viewBox="0 0 24 24"
          className={cn('size-full', tone !== 'hover' && 'reticle-lock')}
          fill="none"
          stroke="currentColor"
          strokeWidth={tone === 'hover' ? 1.8 : 2.6}
        >
          <path d="M2 8V2H8M16 2H22V8M22 16V22H16M8 22H2V16" />
          {tone !== 'hover' && <path strokeWidth={1.6} d="M12 6V10M12 14V18M6 12H10M14 12H18" />}
        </svg>
      </div>
    </div>
  );
}
