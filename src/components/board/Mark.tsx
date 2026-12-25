import { memo } from 'react';
import type { PublicCell } from '@/engine';

/** Slanting lines that run past the cell on every side, so they join up with those next door. */
const HATCH = 'M-1 5L5 -1M-1 13L13 -1M-1 21L21 -1M3 25L25 3M11 25L25 11M19 25L25 19';

/**
 * Result drawn inside a cell. Shape carries the meaning as well as colour:
 * a ring is water, a solid diamond is damage, a cross is a wreck, hatching is water closed to fire.
 */
export const Mark = memo(function Mark({ state }: { state: PublicCell }) {
  if (state === 'unknown') return null;
  if (state === 'closed') {
    return (
      <svg aria-hidden viewBox="0 0 24 24" className="close-in pointer-events-none absolute inset-0 size-full">
        <path d={HATCH} className="stroke-mute" strokeOpacity="0.55" />
      </svg>
    );
  }
  if (state === 'miss') {
    return (
      <svg aria-hidden viewBox="0 0 24 24" className="mark-in pointer-events-none absolute inset-0 size-full">
        <circle cx="12" cy="12" r="5" fill="none" stroke="#8aeaff" strokeOpacity="0.75" strokeWidth="1.4" />
        <circle cx="12" cy="12" r="1.4" fill="#8aeaff" />
      </svg>
    );
  }
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="mark-in pointer-events-none absolute inset-0 size-full">
      <rect width="24" height="24" fill="#ff5364" fillOpacity={state === 'hit' ? 0.3 : 0.2} />
      {state === 'hit' ? (
        <>
          <path stroke="#ff8f9b" strokeWidth="1.5" d="M12 3V7M12 17V21M3 12H7M17 12H21" />
          <path fill="#ff5364" d="M12 6.8L17.2 12L12 17.2L6.8 12Z" />
          <path className="ember" fill="#ffe3b8" d="M12 9.6L14.4 12L12 14.4L9.6 12Z" />
        </>
      ) : (
        <path stroke="#ffd0d5" strokeWidth="2" strokeLinecap="square" d="M7.5 7.5L16.5 16.5M16.5 7.5L7.5 16.5" />
      )}
    </svg>
  );
});
