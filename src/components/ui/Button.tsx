import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { audio } from '@/audio/audioEngine';
import { cn } from '@/lib/cn';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-cyan text-abyss font-semibold hover:bg-ice disabled:bg-tactical disabled:text-mute',
  secondary:
    'border border-line-strong bg-ocean/70 text-ink hover:border-ice hover:bg-tactical disabled:border-line disabled:text-mute disabled:bg-transparent',
  ghost: 'text-mute hover:text-ink hover:bg-ice/8 disabled:opacity-50',
  danger: 'bg-danger text-abyss font-semibold hover:bg-[#ff7583] disabled:opacity-50',
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  icon?: ReactNode;
  /** Square button; pass an aria-label. */
  iconOnly?: boolean;
  /** Skip the default click sound when the action plays its own. */
  silent?: boolean;
}

export function Button({ variant = 'secondary', icon, iconOnly, silent, className, children, onClick, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      className={cn(
        'inline-flex min-h-11 shrink-0 items-center justify-center gap-2.5 rounded-control text-[0.9375rem] whitespace-nowrap [&_svg]:shrink-0',
        'transition-[background-color,border-color,color,transform] active:scale-[0.98] disabled:active:scale-100',
        iconOnly ? 'w-11' : 'px-5',
        VARIANTS[variant],
        className,
      )}
      onClick={(event) => {
        if (!silent) audio.play('click');
        onClick?.(event);
      }}
      {...rest}
    >
      {icon}
      {children}
    </button>
  );
}
