import { motion } from 'framer-motion';
import { ArrowLeftRight } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { opponentOf, shotsByTurn } from '@/engine';
import { shotText } from '@/lib/shotText';
import { useGame } from '@/state/gameStore';

/** Opaque cover between turns. It renders names and public results only, never a board. */
export function Handoff() {
  const handoff = useGame((state) => state.handoff);
  const names = useGame((state) => state.names);
  const match = useGame((state) => state.match);
  const accept = useGame((state) => state.acceptHandoff);
  const promptQuit = useGame((state) => state.promptQuit);
  if (!handoff) return null;

  const to = names[handoff.to];
  const from = names[opponentOf(handoff.to)];
  const lastTurn = shotsByTurn(match?.boards[handoff.to].shots ?? []).at(-1);

  return (
    <motion.main
      className="fixed inset-0 z-30 flex flex-col items-center justify-center gap-8 overflow-y-auto bg-abyss p-6 text-center"
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.12 } }}
    >
      <motion.div
        aria-hidden
        className="flex size-20 items-center justify-center rounded-panel border border-line-strong bg-panel text-cyan short:hidden"
        initial={{ rotate: -90 }}
        animate={{ rotate: 0 }}
        transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
      >
        <ArrowLeftRight className="size-9" />
      </motion.div>
      <div className="grid gap-4">
        <h1 className="display max-w-[18ch] text-[clamp(1.75rem,6vw,4rem)] leading-[1.05] break-words uppercase">Pass device to {to}</h1>
        <p className="mx-auto max-w-[46ch] text-lg text-ink/85">
          {lastTurn
            ? `${from} fired ${lastTurn.length === 1 ? 'once' : `${lastTurn.length} times`}: ${lastTurn.map(shotText).join(', ')}.`
            : `${from}, look away. ${to} is up next.`}
        </p>
      </div>
      <div className="flex w-full max-w-xs flex-col gap-3">
        <Button variant="primary" className="min-h-14 text-base" onClick={accept}>
          {handoff.next === 'deploy' ? `${to}: deploy fleet` : `${to}: ready`}
        </Button>
        <Button variant="ghost" onClick={() => promptQuit(true)}>Leave match</Button>
      </div>
    </motion.main>
  );
}
