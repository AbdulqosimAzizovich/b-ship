import { AnimatePresence, motion } from 'framer-motion';
import { Unplug } from 'lucide-react';
import { useOnline } from '@/online/onlineStore';
import { RETURN_MINUTES } from '@/online/protocol';
import { useGame } from '@/state/gameStore';

/** Says why an online match stands still: this player or the opponent has lost the connection. */
export function OnlineNotice() {
  const seated = useGame((state) => state.uplink !== null);
  const text = useOnline(({ link, room }) => {
    if (link === 'lost') return 'Connection lost. Reconnecting.';
    if (room?.rival?.state !== 'away') return null;
    return `${room.rival.name} lost the connection and has ${RETURN_MINUTES} minutes to return.`;
  });
  return (
    <AnimatePresence>
      {seated && text && (
        <motion.p
          key={text}
          role="status"
          className="fixed inset-x-4 bottom-4 z-40 mx-auto flex w-fit items-center gap-3 rounded-panel border border-warn/60 bg-panel px-5 py-3 font-medium shadow-panel"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 16 }}
          transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
        >
          <Unplug aria-hidden className="size-5 shrink-0 text-warn" />
          {text}
        </motion.p>
      )}
    </AnimatePresence>
  );
}
