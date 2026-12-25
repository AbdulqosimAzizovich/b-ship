import { motion } from 'framer-motion';
import { ChevronRight } from 'lucide-react';
import { audio } from '@/audio/audioEngine';
import { WeatherRadar } from '@/components/WeatherRadar';
import { FLEET_SIZE } from '@/engine';
import { cn } from '@/lib/cn';
import { useGame, type GameMode, type Screen } from '@/state/gameStore';
import { useSettings } from '@/state/settingsStore';

const ITEMS: readonly { label: string; to: Screen; mode?: GameMode }[] = [
  { label: 'Single Player', to: 'modes', mode: 'single' },
  { label: 'Local Multiplayer', to: 'modes', mode: 'local' },
  { label: 'Online Multiplayer', to: 'modes', mode: 'online' },
  { label: 'How to Play', to: 'how-to-play' },
  { label: 'Settings', to: 'settings' },
];

export function MainMenu() {
  const navigate = useGame((state) => state.navigate);
  const chooseMode = useGame((state) => state.chooseMode);
  const record = useSettings((state) => state.record);

  return (
    <motion.main
      className="relative flex min-h-dvh flex-col justify-end gap-8 p-5 portrait:max-lg:gap-6 portrait:max-lg:pt-[39dvh] sm:p-8 lg:flex-row lg:items-end lg:justify-between lg:p-12 short:flex-col short:items-stretch short:gap-3 short:p-5"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: { duration: 0.6, delay: 0.35 } }}
      exit={{ opacity: 0, transition: { duration: 0.2 } }}
    >
      <div className="w-full max-w-md short:max-w-none">
        <p className="mb-6 portrait:max-lg:mb-4 short:mb-3 text-lg font-medium tracking-[0.14em] text-ice uppercase max-xs:text-[0.9375rem]">
          Tactical Naval Warfare
        </p>
        <nav aria-label="Main menu" className="overflow-hidden rounded-panel border border-line-strong bg-abyss/70 short:grid short:grid-cols-5">
          {ITEMS.map(({ label, to, mode }, index) => (
            <button
              key={label}
              type="button"
              className={cn(
                'group flex min-h-14 w-full portrait:max-lg:min-h-13 items-center justify-between px-5 text-left text-lg font-semibold uppercase transition-colors short:min-h-12 short:justify-center short:px-2 short:text-base',
                'focus-visible:-outline-offset-3',
                index === 0
                  ? 'bg-cyan text-abyss hover:bg-ice focus-visible:outline-abyss'
                  : 'border-t border-line text-ink hover:bg-tactical',
              )}
              onClick={() => {
                audio.play('click');
                if (mode) chooseMode(mode);
                navigate(to);
              }}
            >
              {label}
              <ChevronRight
                aria-hidden
                className={cn('size-5 transition-transform group-hover:translate-x-1 short:hidden', index > 0 && 'text-cyan')}
              />
            </button>
          ))}
        </nav>
      </div>

      <div className="flex items-center justify-between gap-7 lg:justify-end short:justify-start">
        <WeatherRadar className="order-last w-19 lg:order-first lg:w-26 short:hidden" />
        <dl className="data grid grid-cols-[auto_auto] justify-start gap-x-6 gap-y-1.5 text-[0.8125rem] uppercase lg:text-right short:grid-cols-[repeat(6,auto)] short:text-left">
          <dt className="text-mute">System</dt>
          <dd className="flex items-center gap-2 text-success lg:justify-end">
            <span aria-hidden className="size-1.5 rounded-full bg-success" />
            Online
          </dd>
          <dt className="text-mute">Fleet status</dt>
          <dd>
            {FLEET_SIZE} ships ready
            {record.wins + record.losses > 0 && `, ${record.wins}W ${record.losses}L`}
          </dd>
          <dt className="text-mute">Version</dt>
          <dd>{__APP_VERSION__}</dd>
        </dl>
      </div>
    </motion.main>
  );
}
