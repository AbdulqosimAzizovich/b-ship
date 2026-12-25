import { audio } from '@/audio/audioEngine';
import { cn } from '@/lib/cn';

interface SwitchProps {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

export function Switch({ label, hint, checked, onChange }: SwitchProps) {
  return (
    <label className="group flex min-h-11 cursor-pointer items-center justify-between gap-6 py-1.5">
      <span>
        <span className="block">{label}</span>
        {hint && <span className="block max-w-[52ch] text-sm text-mute">{hint}</span>}
      </span>
      <input
        type="checkbox"
        role="switch"
        className="peer sr-only"
        checked={checked}
        onChange={(event) => {
          onChange(event.target.checked);
          audio.play('click');
        }}
      />
      <span
        aria-hidden
        className={cn(
          'relative h-6 w-11 shrink-0 rounded-control border transition-colors',
          'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ice',
          checked ? 'border-cyan bg-cyan/25' : 'border-line-strong bg-abyss',
        )}
      >
        <span
          className={cn(
            'absolute top-[3px] left-[3px] size-4 rounded-[2px] transition-[transform,background-color]',
            checked ? 'translate-x-5 bg-cyan' : 'bg-mute',
          )}
        />
      </span>
    </label>
  );
}
