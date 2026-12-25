import { useOnline } from '@/online/onlineStore';
import { cn } from '@/lib/cn';

/** How far the opponent is with their fleet. */
export function RivalStatus() {
  const room = useOnline((state) => state.room);
  if (!room?.rival) return null;
  const { name, state } = room.rival;
  // Both fleets are at sea once the battle begins, while this is still fading out.
  const ready = room.rival.ready || room.stage === 'battle';
  return (
    <p role="status" className="flex items-center justify-center gap-2.5 text-[0.9375rem] text-ink/85">
      <span aria-hidden className={cn('size-2 rounded-full', ready ? 'bg-success' : 'ember bg-warn')} />
      {state === 'gone' ? `${name} has left.` : ready ? `${name} is ready.` : `${name} is placing ships.`}
    </p>
  );
}
