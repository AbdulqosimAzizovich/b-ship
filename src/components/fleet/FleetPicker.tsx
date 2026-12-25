import { useId } from 'react';
import { audio } from '@/audio/audioEngine';
import type { FleetKind } from '@/engine';
import { cn } from '@/lib/cn';
import { FLEET_TEXT } from '@/lib/fleetText';
import { useSettings } from '@/state/settingsStore';
import { FleetPyramid } from './FleetPyramid';

const KINDS: readonly FleetKind[] = ['patrol', 'carrier'];

/** Chooses the ships of the next match. Both sides sail the same ones. */
export function FleetPicker() {
  const id = useId();
  const fleet = useSettings((state) => state.fleet);
  const update = useSettings((state) => state.update);
  return (
    <fieldset>
      <legend className="mb-3 text-lg font-semibold">Ten ships on each side</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        {KINDS.map((kind) => (
          <label
            key={kind}
            className={cn(
              'flex cursor-pointer flex-col gap-3 rounded-control border p-4 transition-colors',
              'has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ice',
              fleet === kind ? 'border-cyan bg-tactical' : 'border-line bg-abyss/40 hover:border-line-strong',
            )}
          >
            <input
              type="radio"
              name={id}
              className="sr-only"
              checked={fleet === kind}
              onChange={() => {
                audio.play('click');
                update({ fleet: kind });
              }}
            />
            <span>
              <span className="block font-semibold">{FLEET_TEXT[kind].name}</span>
              <span className={cn('block text-sm', fleet === kind ? 'text-ink/85' : 'text-mute')}>{FLEET_TEXT[kind].text}</span>
            </span>
            <span className="@container mt-auto block">
              <span className="block [--unit:min(1.5rem,calc(100cqw/9.7))]">
                <FleetPyramid kind={kind} />
              </span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
