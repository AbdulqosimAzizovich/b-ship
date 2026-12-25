import { motion } from 'framer-motion';
import { useId } from 'react';
import { audio } from '@/audio/audioEngine';
import { cn } from '@/lib/cn';

interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  className?: string;
}

/** Single choice from a short list, built on native radio inputs. */
export function Segmented<T extends string>({ label, value, options, onChange, className }: SegmentedProps<T>) {
  const id = useId();
  return (
    <fieldset className={cn('flex rounded-control border border-line bg-abyss/70 p-1', className)}>
      <legend className="sr-only">{label}</legend>
      {options.map((option) => (
        <label
          key={option.value}
          className={cn(
            'relative flex min-h-10 flex-1 cursor-pointer items-center justify-center px-4 text-[0.9375rem] transition-colors',
            'has-focus-visible:outline-2 has-focus-visible:outline-ice rounded-[3px]',
            option.value === value ? 'text-ink' : 'text-mute hover:text-ink',
          )}
        >
          <input
            type="radio"
            name={id}
            className="sr-only"
            checked={option.value === value}
            onChange={() => {
              audio.play('click');
              onChange(option.value);
            }}
          />
          {option.value === value && (
            <motion.span
              layoutId={id}
              className="absolute inset-0 rounded-[3px] border border-line-strong bg-tactical"
              transition={{ type: 'spring', duration: 0.32, bounce: 0 }}
            />
          )}
          <span className="relative">{option.label}</span>
        </label>
      ))}
    </fieldset>
  );
}
