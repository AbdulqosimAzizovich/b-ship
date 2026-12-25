import { useId, type InputHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
}

export function TextField({ label, className, ...input }: TextFieldProps) {
  const id = useId();
  return (
    <div className="grid content-start gap-1.5">
      <label htmlFor={id} className="text-sm text-mute">{label}</label>
      <input
        id={id}
        autoComplete="off"
        className={cn(
          'min-h-12 w-full rounded-control border border-line-strong bg-abyss/70 px-4 text-ink placeholder:text-mute hover:border-ice',
          className,
        )}
        {...input}
      />
    </div>
  );
}
