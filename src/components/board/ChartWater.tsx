import { memo, useEffect, useRef } from 'react';
import { createRng } from '@/engine';

const SIZE = 440;
const LATTICE = 24;
const BANDS = 6;
/** Shallow to deep, blended from the ocean and tactical palette colours. */
const SHALLOW = [24, 66, 98] as const;
const DEEP = [9, 24, 40] as const;

/** Paints a depth chart: banded soundings with contour lines, like a paper sea chart. */
function paintChart(context: CanvasRenderingContext2D, seed: number): void {
  const rng = createRng(seed);
  const lattice = Array.from({ length: LATTICE * LATTICE }, rng);
  const at = (x: number, y: number) => lattice[(y % LATTICE) * LATTICE + (x % LATTICE)]!;
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const noise = (x: number, y: number) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const u = smooth(x - ix);
    const v = smooth(y - iy);
    const top = at(ix, iy) * (1 - u) + at(ix + 1, iy) * u;
    const bottom = at(ix, iy + 1) * (1 - u) + at(ix + 1, iy + 1) * u;
    return top * (1 - v) + bottom * v;
  };

  const depth = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const px = (x / SIZE) * 3.2;
      const py = (y / SIZE) * 3.2;
      const value = noise(px, py) * 0.62 + noise(px * 2.1 + 5, py * 2.1 + 9) * 0.27 + noise(px * 4.6, py * 4.6) * 0.11;
      depth[y * SIZE + x] = Math.min(0.999, Math.max(0, (value - 0.2) / 0.6)) * BANDS;
    }
  }

  const image = context.createImageData(SIZE, SIZE);
  for (let i = 0; i < depth.length; i++) {
    const value = depth[i]!;
    const band = Math.floor(value);
    // Distance to the nearest band edge in pixels gives an anti-aliased contour.
    const dx = i % SIZE < SIZE - 1 ? depth[i + 1]! - value : 0;
    const dy = i + SIZE < depth.length ? depth[i + SIZE]! - value : 0;
    const edge = Math.abs(value - Math.round(value)) / (Math.hypot(dx, dy) + 1e-4);
    // Clamped areas are flat, so they have no contour.
    const contour = value > 0.01 && value < BANDS - 0.02 ? Math.max(0, 1.15 - edge) * 21 : 0;
    const t = (band + (value - band) * 0.35) / BANDS;
    for (let c = 0; c < 3; c++) {
      image.data[i * 4 + c] = SHALLOW[c]! + (DEEP[c]! - SHALLOW[c]!) * t + contour * (c === 0 ? 0.5 : 1);
    }
    image.data[i * 4 + 3] = 255;
  }
  context.putImageData(image, 0, 0);
}

export const ChartWater = memo(function ChartWater({ seed }: { seed: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const context = ref.current?.getContext('2d');
    if (context) paintChart(context, seed);
  }, [seed]);
  return <canvas ref={ref} aria-hidden width={SIZE} height={SIZE} className="absolute inset-0 size-full" />;
});
