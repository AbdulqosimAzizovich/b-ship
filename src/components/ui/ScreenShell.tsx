import { motion } from 'framer-motion';
import { ArrowLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { useGame } from '@/state/gameStore';
import { cn } from '@/lib/cn';
import { Button } from './Button';

/** Shared entrance and exit for full screens. */
export function Screen({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <motion.main
      className={cn('relative min-h-dvh', className)}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0, transition: { duration: 0.35, ease: [0.16, 1, 0.3, 1] } }}
      exit={{ opacity: 0, transition: { duration: 0.14 } }}
    >
      {children}
    </motion.main>
  );
}

interface PageShellProps {
  title: string;
  /** What has to happen on the way back to the main menu, if anything. */
  onBack?: () => void;
  className?: string;
  children: ReactNode;
}

/** Page with a heading and a way back to the main menu. */
export function PageShell({ title, onBack, className, children }: PageShellProps) {
  const navigate = useGame((state) => state.navigate);
  return (
    <Screen className="mx-auto w-full max-w-6xl px-5 py-6 sm:px-8 sm:py-10">
      <header className="mb-8 flex items-center gap-4">
        <Button variant="secondary" iconOnly aria-label="Back to main menu" onClick={onBack ?? (() => navigate('menu'))} icon={<ArrowLeft className="size-5" />} />
        <h1 className="display text-3xl sm:text-4xl">{title}</h1>
      </header>
      <div className={className}>{children}</div>
    </Screen>
  );
}
