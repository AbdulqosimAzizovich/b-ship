import { createRng, type Rng } from '@/engine/rng';

/** cycle: storm, short calm, storm again. The other two hold one state for the result screens. */
export type Mood = 'cycle' | 'victory' | 'defeat';

/** Every channel runs from 0 to 1. Picture and sound both read this and nothing else. */
export interface Weather {
  readonly wind: number;
  readonly rain: number;
  /** Wave energy. It trails the wind, as a real sea does. */
  readonly sea: number;
  /** How far the clouds have parted around the sun. */
  readonly sun: number;
}

/** Seconds from one storm to the next. */
export const CYCLE = 96;
/** The quiet stretch inside each cycle: no wind, no rain, no lightning. */
export const CALM = { from: 58, to: 78 } as const;
/** The first visit joins the storm here, so the calm is about half a minute away. */
export const CYCLE_START = 18;

const smooth = (from: number, to: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
/** Full strength, except for a dip that falls over a-b and recovers over c-d. */
const dip = (t: number, a: number, b: number, c: number, d: number) => 1 - smooth(a, b, t) + smooth(c, d, t);

const GALE: Weather = { wind: 1, rain: 1, sea: 1, sun: 0 };
const BREAK: Weather = { wind: 0.12, rain: 0, sea: 0.12, sun: 1 };

export function weatherAt(mood: Mood, time: number): Weather {
  if (mood === 'victory') return BREAK;
  if (mood === 'defeat') return GALE;
  const t = ((time % CYCLE) + CYCLE) % CYCLE;
  return {
    rain: dip(t, 45, 55, 82, 91),
    wind: dip(t, 46, 58, 78, 90),
    sea: dip(t, 47, 64, 79, CYCLE),
    sun: smooth(51, 62, t) - smooth(75, 84, t),
  };
}

/** Weather part of the way from one state to another; `share` runs from 0 to 1. */
export function blend(from: Weather, to: Weather, share: number): Weather {
  const t = smooth(0, 1, share);
  const mix = (key: keyof Weather) => from[key] + (to[key] - from[key]) * t;
  return { wind: mix('wind'), rain: mix('rain'), sea: mix('sea'), sun: mix('sun') };
}

/** Uneven push of the wind, around 1. Shared by the rain's slant, the spray and the howl. */
export const gustAt = (time: number): number =>
  1 + 0.17 * Math.sin(time * 0.43) + 0.12 * Math.sin(time * 0.97 + 1.7) + 0.07 * Math.sin(time * 2.31 + 0.6);

export interface Strike {
  /** Weather time of the first stroke. */
  readonly at: number;
  /** Radians right of the view axis. */
  readonly bearing: number;
  /** Metres from the viewer. */
  readonly distance: number;
  /** bolt: a visible channel down to the sea. sheet: a flash hidden inside the clouds. */
  readonly kind: 'bolt' | 'sheet';
  /** Brightness and loudness, 0..1. */
  readonly power: number;
  readonly seed: number;
}

const between = (rng: Rng, from: number, to: number) => from + rng() * (to - from);

/** Lightning of one cycle, always the same for the same cycle number. */
export function strikesOf(cycle: number, mood: Mood = 'cycle'): readonly Strike[] {
  if (mood === 'victory') return [];
  const rng = createRng(0x57a2 + cycle * 7919);
  const start = cycle * CYCLE;
  const strikes: Strike[] = [];
  const add = (at: number, kind: Strike['kind'], distance: number, power: number) =>
    strikes.push({ at: start + at, kind, distance, power, bearing: between(rng, -0.3, 0.3), seed: Math.floor(rng() * 2 ** 31) });

  const stormEnds = mood === 'defeat' ? CYCLE - 3 : 46;
  for (let t = between(rng, 1.5, 3.5); t < stormEnds; t += between(rng, 3.4, 7.4)) {
    const bolt = rng() < 0.62;
    add(t, bolt ? 'bolt' : 'sheet', between(rng, 800, bolt ? 2300 : 3200), between(rng, bolt ? 0.7 : 0.4, 1));
  }
  if (mood === 'cycle') {
    // The storm announces its return from far away before the first drop falls.
    add(CALM.to + 1.2, 'sheet', 5200, 0.3);
    add(CALM.to + between(rng, 6, 7.5), 'sheet', 3600, 0.5);
    add(CALM.to + between(rng, 11, 13), 'bolt', 2400, 0.8);
  }
  return strikes;
}

/** Strikes whose first stroke falls in the half-open interval (from, to]. */
export function strikesBetween(mood: Mood, from: number, to: number): readonly Strike[] {
  const found: Strike[] = [];
  for (let cycle = Math.floor(from / CYCLE); cycle <= Math.floor(to / CYCLE); cycle++) {
    found.push(...strikesOf(cycle, mood).filter(({ at }) => at > from && at <= to));
  }
  return found;
}

/** Two strokes and an afterglow. Kept to two peaks a second, below the limit for flashing content. */
export function flashLevel(age: number): number {
  if (age < 0 || age > 1.6) return 0;
  const stroke = (start: number, height: number, decay: number) =>
    age < start ? 0 : height * Math.min(1, (age - start) / 0.016) * Math.exp(-(age - start) / decay);
  return Math.max(stroke(0, 1, 0.075), stroke(0.2, 0.72, 0.1)) + stroke(0, 0.14, 0.42);
}

/**
 * Seconds from flash to thunder. Sound is hurried to about three times its real speed,
 * so each clap still belongs to the flash the viewer just saw.
 */
export const thunderDelay = (strike: Strike): number => strike.distance / 1000;
