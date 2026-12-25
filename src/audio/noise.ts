import { createRng } from '@/engine/rng';

/** Left and right samples of one sound. */
export type Stereo = [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>];

export type Shade = 'white' | 'pink' | 'brown';

/** Seconds of noise per loop. Long enough that the ear finds no pattern in it. */
export const LOOP = 7;

/**
 * Seamless noise with two unrelated channels, so it surrounds the listener.
 * Pink and brown carry more weight in the low notes, as wind and surf do.
 */
export function createNoise(rate: number, shade: Shade, seed: number): Stereo {
  const size = Math.floor(rate * LOOP);
  // Extra samples at the end are folded over the start, so the loop has no click.
  const seam = Math.floor(rate * 0.25);
  const channel = (offset: number) => {
    const rng = createRng(seed + offset);
    const raw = new Float32Array(size + seam);
    let a = 0;
    let b = 0;
    let c = 0;
    let brown = 0;
    for (let i = 0; i < raw.length; i++) {
      const white = rng() * 2 - 1;
      if (shade === 'white') raw[i] = white * 0.5;
      else if (shade === 'pink') {
        a = 0.99765 * a + white * 0.099046;
        b = 0.963 * b + white * 0.2965164;
        c = 0.57 * c + white * 1.0526913;
        raw[i] = (a + b + c + white * 0.1848) * 0.12;
      } else {
        brown = brown * 0.9985 + white * 0.035;
        raw[i] = brown * 0.9;
      }
    }
    const out = raw.slice(0, size);
    for (let i = 0; i < seam; i++) {
      const t = i / seam;
      out[i] = raw[i]! * Math.sqrt(t) + raw[size + i]! * Math.sqrt(1 - t);
    }
    return out;
  };
  return [channel(0), channel(1)];
}

/** Thousands of single raindrops: dry ticks on the deck, duller plops on the water. */
export function createPatter(rate: number): Stereo {
  const size = Math.floor(rate * LOOP);
  const out: Stereo = [new Float32Array(size), new Float32Array(size)];
  const rng = createRng(77);
  const drops = Array.from({ length: 24 }, () => {
    const hz = 900 * 6 ** rng();
    const life = 0.0012 + rng() * 0.0045;
    return Float32Array.from({ length: Math.floor(rate * life * 5) }, (_, i) => {
      const t = i / rate;
      return Math.exp(-t / life) * (Math.sin(2 * Math.PI * hz * t * (1 + t * 30)) * 0.7 + (rng() * 2 - 1) * 0.5);
    });
  });
  for (let n = 0; n < 720 * LOOP; n++) {
    const drop = drops[Math.floor(rng() * drops.length)]!;
    const at = Math.floor(rng() * size);
    // Most drops are faint; a few land close by.
    const force = 0.05 + 0.5 * rng() ** 7;
    const pan = rng();
    const left = Math.sqrt(1 - pan) * force;
    const right = Math.sqrt(pan) * force;
    for (let i = 0; i < drop.length; i++) {
      const to = (at + i) % size;
      out[0][to]! += drop[i]! * left;
      out[1][to]! += drop[i]! * right;
    }
  }
  return out;
}
