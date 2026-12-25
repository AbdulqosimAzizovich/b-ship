import { memo } from 'react';
import type { Shot } from '@/engine';
import { shotText } from '@/lib/shotText';

interface BattleLogProps {
  /** Each side's shots grouped by turn, oldest first. */
  own: readonly (readonly Shot[])[];
  incoming: readonly (readonly Shot[])[];
  ownName: string;
  enemyName: string;
}

export const BattleLog = memo(function BattleLog({ own, incoming, ownName, enemyName }: BattleLogProps) {
  const rounds = Math.max(own.length, incoming.length);
  return (
    <section aria-labelledby="log-title" className="panel flex min-h-0 flex-col overflow-hidden max-lg:h-64">
      <h2 id="log-title" className="sr-only">Battle log</h2>
      <div className="data grid grid-cols-[1.5rem_1fr_1fr] gap-x-2 border-b border-line px-4 py-2 text-xs text-mute">
        <span>#</span>
        <span className="truncate">{ownName}</span>
        <span className="truncate">{enemyName}</span>
      </div>
      {/* Focusable so keyboard users can scroll it. */}
      <ol tabIndex={0} aria-label="Shots by turn, newest first" className="data min-h-0 flex-1 overflow-y-auto px-4 py-1.5 text-xs">
        {rounds === 0 && <li className="py-1 text-mute">No shots fired yet.</li>}
        {Array.from({ length: rounds }, (_, i) => rounds - 1 - i).map((round) => (
          <li key={round} className="grid grid-cols-[1.5rem_1fr_1fr] gap-x-2 py-1">
            <span className="text-mute">{round + 1}</span>
            {[own[round], incoming[round]].map((shots, side) => (
              <ul key={side} className="min-w-0">
                {[...(shots ?? [])].reverse().map((shot) => (
                  <li key={shot.cell} className={shot.outcome === 'miss' ? 'text-mute' : side === 0 ? 'text-success' : 'text-[#ff8f9b]'}>
                    {shotText(shot)}
                  </li>
                ))}
              </ul>
            ))}
          </li>
        ))}
      </ol>
    </section>
  );
});
