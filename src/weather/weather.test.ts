import { describe, expect, it } from 'vitest';
import { CALM, CYCLE, flashLevel, strikesBetween, strikesOf, thunderDelay, weatherAt, blend } from './weather';

const samples = (from: number, to: number, step = 0.25) =>
  Array.from({ length: Math.ceil((to - from) / step) }, (_, i) => from + i * step);

describe('weather cycle', () => {
  it('goes from storm to calm and back to the same storm', () => {
    expect(weatherAt('cycle', 20)).toEqual({ wind: 1, rain: 1, sea: 1, sun: 0 });
    const calm = weatherAt('cycle', (CALM.from + CALM.to) / 2);
    expect(calm.rain).toBe(0);
    expect(calm.wind).toBe(0);
    expect(calm.sun).toBe(1);
    expect(weatherAt('cycle', CYCLE + 20)).toEqual(weatherAt('cycle', 20));
  });
  it('never jumps, not even where the cycle repeats', () => {
    for (const t of samples(0, CYCLE + 2, 0.1)) {
      const now = weatherAt('cycle', t);
      const next = weatherAt('cycle', t + 0.1);
      for (const key of ['wind', 'rain', 'sea', 'sun'] as const) {
        expect(now[key]).toBeGreaterThanOrEqual(0);
        expect(now[key]).toBeLessThanOrEqual(1);
        expect(Math.abs(next[key] - now[key])).toBeLessThan(0.03);
      }
    }
  });
  it('lets the sea lag behind the wind', () => {
    const settling = weatherAt('cycle', 57);
    expect(settling.sea).toBeGreaterThan(settling.wind);
  });
});

describe('lightning', () => {
  it('stays away during the calm and fills the storm', () => {
    for (let cycle = 0; cycle < 20; cycle++) {
      const times = strikesOf(cycle).map(({ at }) => at - cycle * CYCLE);
      expect(times.filter((t) => t > CALM.from - 8 && t < CALM.to)).toEqual([]);
      expect(times.filter((t) => t < 46).length).toBeGreaterThanOrEqual(6);
    }
  });
  it('returns every strike exactly once, however time is sliced', () => {
    const whole = strikesBetween('cycle', 0, CYCLE * 3);
    const sliced = samples(0, CYCLE * 3, 0.4).flatMap((t) => strikesBetween('cycle', t, t + 0.4));
    expect(sliced.length).toBe(whole.length);
    expect(new Set(sliced.map(({ at }) => at)).size).toBe(whole.length);
  });
  it('never flashes more than three times in any second', () => {
    const levels = samples(0, CYCLE, 1 / 120).map((t) =>
      strikesOf(0).reduce((sum, strike) => sum + flashLevel(t - strike.at) * strike.power, 0),
    );
    const peaks = levels.flatMap((level, i) =>
      level > 0.1 && level > (levels[i - 1] ?? 0) && level >= (levels[i + 1] ?? 0) ? [i / 120] : [],
    );
    expect(peaks.length).toBeGreaterThan(10);
    for (const start of peaks) expect(peaks.filter((t) => t >= start && t < start + 1).length).toBeLessThanOrEqual(3);
  });
  it('lets thunder follow the flash, later for distant strikes', () => {
    const [near, far] = [...strikesOf(0)].sort((a, b) => a.distance - b.distance).filter((_, i, all) => i === 0 || i === all.length - 1);
    expect(thunderDelay(near!)).toBeGreaterThan(0.5);
    expect(thunderDelay(far!)).toBeGreaterThan(thunderDelay(near!));
  });
  it('is absent from the victory sky', () => {
    expect(strikesBetween('victory', 0, 500)).toEqual([]);
  });
});

describe('a change of mood', () => {
  it('turns one weather into another without a jump', () => {
    const gale = weatherAt('defeat', 0);
    const calm = weatherAt('victory', 0);
    expect(blend(gale, calm, 0)).toEqual(gale);
    expect(blend(gale, calm, 1)).toEqual(calm);
    const half = blend(gale, calm, 0.5);
    expect(half.wind).toBeCloseTo((gale.wind + calm.wind) / 2, 10);
    expect(half.sun).toBeCloseTo(0.5, 10);
  });
});
