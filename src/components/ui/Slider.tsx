import { useId, type CSSProperties } from 'react';

interface SliderProps {
  label: string;
  /** 0..1 */
  value: number;
  onChange: (value: number) => void;
  /** Fires when the user lets go, e.g. to preview a level. */
  onCommit?: () => void;
  disabled?: boolean;
}

export function Slider({ label, value, onChange, onCommit, disabled }: SliderProps) {
  const id = useId();
  const percent = Math.round(value * 100);
  return (
    <div className="grid grid-cols-[9.5rem_1fr_3rem] items-center gap-3 max-xs:grid-cols-[1fr_3rem]">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="range"
        min={0}
        max={100}
        value={percent}
        disabled={disabled}
        className="slider disabled:opacity-40 max-xs:order-3 max-xs:col-span-2"
        style={{ '--fill': `${percent}%` } as CSSProperties}
        onChange={(event) => onChange(Number(event.target.value) / 100)}
        onPointerUp={onCommit}
        onKeyUp={onCommit}
      />
      <output htmlFor={id} className="data text-right text-sm text-mute">
        {percent}
      </output>
    </div>
  );
}
