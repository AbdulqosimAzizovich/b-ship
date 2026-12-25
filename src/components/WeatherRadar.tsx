import { useEffect, useState } from 'react';
import { cn } from '@/lib/cn';
import { strikesBetween, type Strike } from '@/weather/weather';
import { weatherClock } from '@/weather/weatherClock';

/** Metres from the middle of the scope to its edge. */
const RANGE = 4000;
/** Seconds an echo stays on the scope; matches the fade in the stylesheet. */
const MEMORY = 14;

/** Lightning of the storm outside, plotted by its true bearing and range. The wedge marks what the screen shows. */
export function WeatherRadar({ className }: { className?: string }) {
  const [strikes, setStrikes] = useState<readonly Strike[]>([]);
  useEffect(() => {
    const look = () => {
      const now = weatherClock.now();
      const found = strikesBetween(weatherClock.mood, now - MEMORY, now);
      setStrikes((shown) => (shown.length === found.length && shown.at(-1)?.at === found.at(-1)?.at ? shown : found));
    };
    look();
    const timer = window.setInterval(look, 200);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div
      role="img"
      aria-label="Weather radar showing lightning around the ship"
      className={cn('relative aspect-square shrink-0 overflow-hidden rounded-full border border-line-strong bg-abyss/55', className)}
    >
      <svg viewBox="0 0 100 100" className="absolute inset-0 size-full text-ice" fill="none" stroke="currentColor" strokeWidth="0.7">
        <path fill="currentColor" stroke="none" opacity="0.07" d="M50 50L31.5 3.5A50 50 0 0 1 68.5 3.5Z" />
        <g opacity="0.24">
          <circle cx="50" cy="50" r="16.5" />
          <circle cx="50" cy="50" r="33" />
          <path d="M50 2V98M2 50H98" />
        </g>
      </svg>
      <div className="radar-sweep absolute inset-0 rounded-full" />
      {strikes.map(({ at, bearing, distance, kind }) => {
        const reach = Math.min(distance / RANGE, 0.94) * 50;
        return (
          <span
            key={at}
            className={cn('strike-echo absolute rounded-full', kind === 'bolt' ? 'size-1.5 bg-warn' : 'size-1 bg-ice')}
            style={{ left: `${50 + Math.sin(bearing) * reach}%`, top: `${50 - Math.cos(bearing) * reach}%` }}
          />
        );
      })}
      <span className="absolute top-1/2 left-1/2 size-1 -translate-1/2 rounded-full bg-cyan" />
    </div>
  );
}
