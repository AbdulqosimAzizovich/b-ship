import { createRng, type Rng } from '@/engine/rng';

const G = 9.81;
const TAU = Math.PI * 2;

/** Waves run right and towards the viewer, so breaking faces are seen from the front. */
export const WIND = { x: Math.cos(0.4), z: Math.sin(0.4) } as const;

interface BandSpec {
  /** Side of the square patch of sea in metres. It repeats seamlessly. */
  readonly size: number;
  readonly shortest: number;
  readonly longest: number;
  /** Significant wave height at the height of the storm, in metres. */
  readonly height: number;
  /** Share of that height left in the calm: swell outlives the wind, ripples follow it. */
  readonly calm: number;
  /** How far water swings sideways. Values above 1 give the sharp crests of a gale. */
  readonly chop: number;
}

/** Swell, wind waves and ripples. Sizes share no factor, so the repeats never line up. */
export const BANDS: readonly BandSpec[] = [
  { size: 439, shortest: 27, longest: 260, height: 6.6, calm: 0.3, chop: 1.35 },
  { size: 83, shortest: 2.8, longest: 27, height: 1.7, calm: 0.18, chop: 1.15 },
  { size: 11.3, shortest: 0.24, longest: 2.8, height: 0.18, calm: 0.42, chop: 1 },
];
export const WAVES_PER_BAND = 48;

/** Turns scene metres into the second ripple patch: a rotation of 0.75 rad and a stretch of 1.7. */
export const RIPPLE_TWIN = ((turn, scale) => [
  Math.cos(turn) * scale, -Math.sin(turn) * scale, Math.sin(turn) * scale, Math.cos(turn) * scale,
] as const)(0.75, 1 / (11.3 * 1.7));

/** Wind-sea spectrum (JONSWAP): energy at angular frequency w for the given peak. */
function jonswap(w: number, peak: number): number {
  const sigma = w <= peak ? 0.07 : 0.09;
  const ridge = 3.3 ** Math.exp(-((w - peak) ** 2) / (2 * sigma ** 2 * peak ** 2));
  return w ** -5 * Math.exp(-1.25 * (peak / w) ** 4) * ridge;
}

interface Band {
  readonly spec: BandSpec;
  /** Wave vector x and z, amplitude in metres, starting phase; four numbers per wave. */
  readonly waves: Float64Array;
  readonly speed: Float64Array;
}

/** Draws waves from the spectrum on the patch's own frequency grid, which is what makes it tile. */
function createBand(spec: BandSpec, peak: number, rng: Rng): Band {
  const step = TAU / spec.size;
  const reach = Math.ceil(spec.size / spec.shortest);
  const candidates: { kx: number; kz: number; energy: number }[] = [];
  for (let m = -reach; m <= reach; m++) {
    for (let n = -reach; n <= reach; n++) {
      const k = Math.hypot(m, n) * step;
      if (k < TAU / spec.longest || k > TAU / spec.shortest) continue;
      const along = (m * step * WIND.x + n * step * WIND.z) / k;
      if (along <= 0) continue;
      const w = Math.sqrt(G * k);
      const spread = along ** (w < peak * 1.4 ? 7 : 2.5);
      const energy = (jonswap(w, peak) * spread * (G / (2 * w))) / k;
      candidates.push({ kx: m * step, kz: n * step, energy });
    }
  }
  // A weighted draw: strong waves are likely, but every part of the spectrum gets a chance.
  const chosen = candidates
    .map((wave) => ({ ...wave, order: Math.log(Math.max(rng(), 1e-12)) / wave.energy }))
    .sort((a, b) => b.order - a.order)
    .slice(0, WAVES_PER_BAND);
  const weight = chosen.map(({ energy }) => Math.sqrt(energy));
  const total = weight.reduce((sum, value) => sum + value, 0);
  const variance = (spec.height / 4) ** 2;

  const waves = new Float64Array(WAVES_PER_BAND * 4);
  const speed = new Float64Array(WAVES_PER_BAND);
  chosen.forEach(({ kx, kz }, i) => {
    waves.set([kx, kz, Math.sqrt((2 * variance * weight[i]!) / total), rng() * TAU], i * 4);
    speed[i] = Math.sqrt(G * Math.hypot(kx, kz));
  });
  return { spec, waves, speed };
}

export interface SurfacePoint {
  height: number;
  slopeX: number;
  slopeZ: number;
}

/**
 * The sea as a sum of waves. The shaders draw exactly these numbers, and `sample` evaluates
 * the same sum in JavaScript, so the ship rides the water that is on screen.
 */
export class WaveField {
  readonly bands: readonly Band[];
  /** Per band: wave vector, current amplitude and phase, ready for the shader. */
  readonly uniforms: readonly Float32Array[];
  /** Distance the ship has covered over the water, in metres. */
  private travel = { x: 0, z: 0 };

  constructor(seed = 11) {
    const rng = createRng(seed);
    const peak = TAU / 9.2;
    this.bands = BANDS.map((spec) => createBand(spec, peak, rng));
    this.uniforms = this.bands.map(() => new Float32Array(WAVES_PER_BAND * 4));
    this.update(0, 1, 1, { x: 0, z: 0 });
  }

  update(time: number, sea: number, wind: number, travel: { x: number; z: number }): void {
    this.travel = travel;
    this.bands.forEach(({ spec, waves, speed }, band) => {
      const strength = spec.calm + (1 - spec.calm) * (band === 2 ? wind : sea);
      const out = this.uniforms[band]!;
      for (let i = 0; i < WAVES_PER_BAND; i++) {
        out[i * 4] = waves[i * 4]!;
        out[i * 4 + 1] = waves[i * 4 + 1]!;
        out[i * 4 + 2] = waves[i * 4 + 2]! * strength;
        // Wrapped here in double precision; a raw angle would wear out the shader's floats.
        out[i * 4 + 3] = (waves[i * 4 + 3]! - speed[i]! * time) % TAU;
      }
    });
  }

  /** Offset of a band's patch, as a fraction of its size. */
  shift(band: number): readonly [number, number] {
    const { size } = BANDS[band]!;
    return [(this.travel.x / size) % 1, (this.travel.z / size) % 1];
  }

  /** The ripples are drawn twice, turned and stretched the second time, which hides their repeat. */
  shiftTwin(): readonly [number, number] {
    const [xx, xz, zx, zz] = RIPPLE_TWIN;
    return [(this.travel.x * xx + this.travel.z * xz) % 1, (this.travel.x * zx + this.travel.z * zz) % 1];
  }

  /** Water surface at a fixed point of the scene, from the swell and optionally the wind waves. */
  sample(x: number, z: number, bands = 1): SurfacePoint {
    const px = x + this.travel.x;
    const pz = z + this.travel.z;
    let x0 = px;
    let z0 = pz;
    // Water swings sideways too, so step back to where the water now at this point came from.
    for (let i = 0; i < 2; i++) {
      const moved = this.sum(x0, z0, bands);
      x0 = px - moved.dx;
      z0 = pz - moved.dz;
    }
    const { height, slopeX, slopeZ } = this.sum(x0, z0, bands);
    return { height, slopeX, slopeZ };
  }

  private sum(x: number, z: number, bands: number) {
    let height = 0;
    let dx = 0;
    let dz = 0;
    let slopeX = 0;
    let slopeZ = 0;
    for (let band = 0; band < bands; band++) {
      const waves = this.uniforms[band]!;
      const { chop } = BANDS[band]!;
      for (let i = 0; i < waves.length; i += 4) {
        const kx = waves[i]!;
        const kz = waves[i + 1]!;
        const amplitude = waves[i + 2]!;
        const angle = kx * x + kz * z + waves[i + 3]!;
        const sine = Math.sin(angle) * amplitude;
        const k = Math.hypot(kx, kz);
        height += Math.cos(angle) * amplitude;
        dx -= (kx / k) * sine * chop;
        dz -= (kz / k) * sine * chop;
        slopeX -= kx * sine;
        slopeZ -= kz * sine;
      }
    }
    return { height, dx, dz, slopeX, slopeZ };
  }
}
