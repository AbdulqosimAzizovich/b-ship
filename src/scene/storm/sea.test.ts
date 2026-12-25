import { describe, expect, it } from 'vitest';
import { ShipMotion } from './shipMotion';
import { BANDS, WaveField, WAVES_PER_BAND } from './waves';

const STILL = { x: 0, z: 0 };
const deviation = (values: number[]) => {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return Math.sqrt(values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length);
};

describe('wave field', () => {
  it('draws distinct waves inside each band', () => {
    const field = new WaveField();
    field.bands.forEach(({ waves }, band) => {
      const lengths = Array.from({ length: WAVES_PER_BAND }, (_, i) => (2 * Math.PI) / Math.hypot(waves[i * 4]!, waves[i * 4 + 1]!));
      expect(Math.min(...lengths)).toBeGreaterThanOrEqual(BANDS[band]!.shortest * 0.999);
      expect(Math.max(...lengths)).toBeLessThanOrEqual(BANDS[band]!.longest * 1.001);
      expect(new Set(lengths.map((_, i) => `${waves[i * 4]},${waves[i * 4 + 1]}`)).size).toBe(WAVES_PER_BAND);
    });
  });
  it('repeats seamlessly after one patch', () => {
    const field = new WaveField();
    field.update(12.3, 1, 1, STILL);
    const { size } = BANDS[0]!;
    expect(field.sample(17 + size, -40 - size).height).toBeCloseTo(field.sample(17, -40).height, 4);
  });
  it('has gale-sized waves in the storm and a low swell in the calm', () => {
    const field = new WaveField();
    const heights = (sea: number) => {
      field.update(5, sea, sea, STILL);
      return Array.from({ length: 1500 }, (_, i) => field.sample((i % 50) * 31, Math.floor(i / 50) * 37).height);
    };
    expect(4 * deviation(heights(1))).toBeGreaterThan(5);
    expect(4 * deviation(heights(1))).toBeLessThan(8);
    expect(4 * deviation(heights(0))).toBeLessThan(2.6);
  });
});

describe('ship motion', () => {
  const ride = (sea: number, seconds = 240) => {
    const field = new WaveField();
    const ship = new ShipMotion();
    const poses = [];
    const slams = [];
    for (let t = 0; t < seconds; t += 1 / 30) {
      field.update(t, sea, sea, { x: -4 * t, z: 1.6 * t });
      ship.update(1 / 30, field, { x: 60, z: -190, heading: Math.PI + 0.42 });
      poses.push(ship.pose);
      slams.push(ship.slam);
    }
    return { poses: poses.slice(600), slams: slams.slice(600) };
  };
  const degrees = (values: number[]) => (Math.max(...values.map(Math.abs)) * 180) / Math.PI;

  it('pitches and rolls hard in the storm without capsizing', () => {
    const { poses, slams } = ride(1);
    expect(degrees(poses.map(({ pitch }) => pitch))).toBeGreaterThan(3);
    expect(degrees(poses.map(({ pitch }) => pitch))).toBeLessThan(14);
    expect(degrees(poses.map(({ roll }) => roll))).toBeGreaterThan(5);
    expect(degrees(poses.map(({ roll }) => roll))).toBeLessThan(28);
    expect(Math.max(...slams)).toBeGreaterThan(2.5);
  });
  it('only sways gently in the calm', () => {
    const { poses } = ride(0.12);
    expect(degrees(poses.map(({ pitch }) => pitch))).toBeLessThan(5);
    expect(Math.max(...poses.map(({ heave }) => Math.abs(heave)))).toBeLessThan(2.4);
  });
  it('stays smooth when frames arrive late', () => {
    const field = new WaveField();
    const ship = new ShipMotion();
    for (let t = 0; t < 30; t += 0.4) {
      field.update(t, 1, 1, STILL);
      ship.update(0.4, field, { x: 0, z: -190, heading: 0 });
      expect(Math.abs(ship.pose.roll)).toBeLessThan(0.6);
      expect(Math.abs(ship.pose.heave)).toBeLessThan(9);
    }
  });
});
