import { describe, expect, it } from 'vitest';
import type { Strike } from '@/weather/weather';
import { createNoise, createPatter, type Stereo } from './noise';
import { createThunder } from './thunder';

const RATE = 12000;
const strike = (distance: number, kind: Strike['kind']): Strike => ({ at: 0, bearing: 0.1, distance, kind, power: 1, seed: 77 });

const energy = (samples: Float32Array) => samples.reduce((sum, value) => sum + value * value, 0);
const peak = ([left, right]: Stereo) => Math.max(...[left, right].map((ear) => ear.reduce((top, value) => Math.max(top, Math.abs(value)), 0)));
/** Share of the energy that sits in fast changes: higher means a sharper sound. */
const sharpness = (samples: Float32Array) => energy(samples.map((value, i) => value - (samples[i - 1] ?? value))) / energy(samples);

describe('thunder', () => {
  it('is the same every time for the same strike', () => {
    expect(createThunder(strike(1200, 'bolt'), RATE)).toEqual(createThunder(strike(1200, 'bolt'), RATE));
  });

  it('never leaves the range a loudspeaker can play', () => {
    for (const each of [strike(800, 'bolt'), strike(2300, 'bolt'), strike(1000, 'sheet'), strike(5200, 'sheet')]) {
      const sound = createThunder(each, RATE);
      expect(sound.every((ear) => ear.every(Number.isFinite))).toBe(true);
      expect(peak(sound)).toBeLessThanOrEqual(1.01);
      expect(peak(sound)).toBeGreaterThan(0.15);
    }
  });

  it('cracks close by and rumbles from afar', () => {
    const near = createThunder(strike(850, 'bolt'), RATE);
    const far = createThunder(strike(5200, 'sheet'), RATE);
    expect(peak(near)).toBeGreaterThan(peak(far) * 1.8);
    expect(sharpness(near[0])).toBeGreaterThan(sharpness(far[0]) * 2);
  });

  it('rolls on after the first clap and then dies away', () => {
    const [ear] = createThunder(strike(1500, 'bolt'), RATE);
    const second = (from: number) => energy(ear.subarray(from * RATE, (from + 1) * RATE));
    expect(second(3)).toBeGreaterThan(second(0) * 0.002);
    expect(second(8)).toBeLessThan(second(0) * 0.001);
  });
});

describe('loops of noise and rain', () => {
  it('join end to start without a click', () => {
    for (const sound of [createNoise(RATE, 'brown', 3), createNoise(RATE, 'pink', 4), createPatter(RATE)]) {
      for (const ear of sound) {
        let typical = 0;
        for (let i = 1; i < ear.length; i++) typical += (ear[i]! - ear[i - 1]!) ** 2;
        const seam = Math.abs(ear[0]! - ear.at(-1)!);
        expect(seam).toBeLessThan(6 * Math.sqrt(typical / ear.length));
      }
    }
  });

  it('sound different in each ear', () => {
    const [left, right] = createNoise(RATE, 'pink', 9);
    const shared = left.reduce((sum, value, i) => sum + value * right[i]!, 0) / Math.sqrt(energy(left) * energy(right));
    expect(Math.abs(shared)).toBeLessThan(0.1);
  });
});
