import { describe, expect, it } from 'vitest';
import { Pacer } from './pacer';

/** Runs the pacer against a machine whose frame time depends on the size of the picture. */
function run(cost: (scale: number) => number, frames = 1500): Pacer {
  const pacer = new Pacer();
  let now = 1;
  for (let i = 0; i < frames; i++) {
    now += cost(pacer.scale);
    pacer.due(now, 10.5);
  }
  return pacer;
}

describe('pacer', () => {
  it('leaves a fast machine alone', () => {
    expect(run(() => 16.7).scale).toBe(1);
  });

  it('shrinks the picture until a slow graphics chip keeps up', () => {
    const pacer = run((scale) => Math.max(16.7, 26 * scale * scale));
    expect(pacer.scale).toBeLessThan(0.86);
    expect(26 * pacer.scale ** 2).toBeLessThan(18.2);
    expect(pacer.hopeless).toBe(false);
  });

  it('keeps the full picture on a display that only refreshes 30 times a second', () => {
    const pacer = run(() => 33.3);
    expect(pacer.scale).toBeCloseTo(1, 10);
    expect(pacer.hopeless).toBe(false);
  });

  it('gives up movement when nothing helps enough', () => {
    expect(run((scale) => 400 * scale * scale).hopeless).toBe(true);
  });

  it('holds very fast displays to a sensible rate', () => {
    const pacer = new Pacer();
    let drawn = 0;
    for (let i = 1; i <= 240; i++) if (pacer.due((i * 1000) / 240, 10.5)) drawn++;
    expect(drawn).toBeGreaterThan(70);
    expect(drawn).toBeLessThan(96);
  });
});
