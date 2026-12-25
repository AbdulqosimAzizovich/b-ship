import { Segmented } from '@/components/ui/Segmented';
import { Slider } from '@/components/ui/Slider';
import { Switch } from '@/components/ui/Switch';
import { audio } from '@/audio/audioEngine';
import { useSettings } from '@/state/settingsStore';

/** Audio, controls and motion. `rules` is hidden mid-match, where changing them has no effect. */
export function SettingsForm({ rules = false }: { rules?: boolean }) {
  const { master, music, sfx, muted, effects, confirmShots, noTouching, update } = useSettings();
  const preview = () => audio.play('lock');
  return (
    <div className="divide-y divide-line [&>section]:py-6 [&>section:first-child]:pt-0 [&>section:last-child]:pb-0">
      <section aria-label="Audio" className="grid gap-2">
        <h2 className="mb-1 text-lg font-semibold">Audio</h2>
        <Slider label="Master volume" value={master} disabled={muted} onChange={(value) => update({ master: value })} onCommit={preview} />
        <Slider label="Music" value={music} disabled={muted} onChange={(value) => update({ music: value })} />
        <Slider label="Sound effects" value={sfx} disabled={muted} onChange={(value) => update({ sfx: value })} onCommit={preview} />
        <Switch label="Mute all sound" checked={muted} onChange={(value) => update({ muted: value })} />
      </section>
      <section aria-label="Controls and effects" className="grid gap-3">
        <h2 className="text-lg font-semibold">Controls and effects</h2>
        <Switch
          label="Confirm each shot"
          hint="Select a cell first, then fire. Helps avoid mis-taps on small screens."
          checked={confirmShots}
          onChange={(value) => update({ confirmShots: value })}
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span>
            <span className="block">Visual effects</span>
            <span className="block text-sm text-mute">Reduced turns off particles, camera motion and loops.</span>
          </span>
          <Segmented
            label="Visual effects"
            value={effects}
            options={[{ value: 'full', label: 'Full' }, { value: 'reduced', label: 'Reduced' }]}
            onChange={(value) => update({ effects: value })}
          />
        </div>
      </section>
      {rules && (
        <section aria-label="Rules" className="grid gap-2">
          <h2 className="text-lg font-semibold">Rules</h2>
          <Switch
            label="Ships may not touch"
            hint="Traditional spacing: at least one cell of open water around every ship, corners included. Once a ship sinks, that water is closed to fire. Applies from the next match."
            checked={noTouching}
            onChange={(value) => update({ noTouching: value })}
          />
        </section>
      )}
    </div>
  );
}
