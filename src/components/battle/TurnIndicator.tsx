import { AnimatePresence, motion } from 'framer-motion';
import { cn } from '@/lib/cn';

export type TurnTone = 'own' | 'enemy' | 'success' | 'danger' | 'neutral';

const TONES: Record<TurnTone, string> = {
  own: 'text-cyan',
  enemy: 'text-warn',
  success: 'text-success',
  danger: 'text-[#ff8f9b]',
  neutral: 'text-ink',
};

export interface TurnIndicatorProps {
  /** Player the message is about. A long name gives way, so what happens stays readable. */
  name?: string;
  text: string;
  tone: TurnTone;
}

/** Announces whose turn it is and the result of each shot in one fixed place. */
export function TurnIndicator({ name, text, tone }: TurnIndicatorProps) {
  return (
    <div role="status" className="relative h-9 min-w-0 flex-1 overflow-hidden text-center">
      <AnimatePresence initial={false}>
        <motion.p
          key={`${name ?? ''} ${text}`}
          className={cn('absolute inset-0 flex justify-center text-xl leading-9 font-semibold whitespace-nowrap sm:text-2xl sm:leading-9', TONES[tone])}
          initial={{ y: '100%', opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: '-100%', opacity: 0 }}
          transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
        >
          {name && <span className="truncate">{name}</span>}
          {/* The space belongs to the text, because a flex row drops one between its parts. */}
          <span className="shrink-0 whitespace-pre">{name ? ` ${text}` : text}</span>
        </motion.p>
      </AnimatePresence>
    </div>
  );
}
