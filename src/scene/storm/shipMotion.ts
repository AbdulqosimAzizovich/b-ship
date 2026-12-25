import type { WaveField } from './waves';

/** Sections along the hull, in metres from amidships, where the water pushes on it. */
const SECTIONS = [-45, -30, -15, 0, 15, 30, 45] as const;
const HALF_BEAM = 6;
/** Largest physics step. Longer gaps are divided, so a slow frame cannot shake the ship. */
const STEP = 1 / 45;

interface Spring {
  value: number;
  velocity: number;
}

/** Pulls a value towards its target with the ship's own rhythm. */
function settle(spring: Spring, target: number, period: number, damping: number, dt: number): void {
  const w = (Math.PI * 2) / period;
  spring.velocity += (w * w * (target - spring.value) - 2 * damping * w * spring.velocity) * dt;
  spring.value += spring.velocity * dt;
}

export interface Berth {
  readonly x: number;
  readonly z: number;
  /** Radians; the bow points along (cos, -sin) in the scene's x and z. */
  readonly heading: number;
}

export interface ShipPose {
  /** Rise of the hull in metres. */
  readonly heave: number;
  /** Radians, positive with the bow up. */
  readonly pitch: number;
  /** Radians, positive when leaning to starboard. */
  readonly roll: number;
}

/**
 * Heave, pitch and roll of the hull. Buoyancy is read from the wave field at 14 points and
 * drives three damped springs with a small warship's natural periods, so the ship lags the
 * water, overshoots, and rolls on after a big wave the way a real hull does.
 */
export class ShipMotion {
  private heave: Spring = { value: 0, velocity: 0 };
  private pitch: Spring = { value: 0, velocity: 0 };
  private roll: Spring = { value: 0, velocity: 0 };
  /** Metres of water above the bow's resting waterline, at the previous step. */
  private bowDepth = 0;
  /** Speed at which the bow is currently driving into the sea, in m/s. */
  slam = 0;

  get pose(): ShipPose {
    return { heave: this.heave.value, pitch: this.pitch.value, roll: this.roll.value };
  }

  update(dt: number, field: WaveField, { x, z, heading }: Berth): void {
    const steps = Math.min(6, Math.max(1, Math.ceil(dt / STEP)));
    const h = Math.min(dt / steps, STEP);
    const ax = Math.cos(heading);
    const az = -Math.sin(heading);

    let lift = 0;
    let trim = 0;
    let lean = 0;
    let reach = 0;
    for (const along of SECTIONS) {
      const port = field.sample(x + ax * along + az * HALF_BEAM, z + az * along - ax * HALF_BEAM).height;
      const starboard = field.sample(x + ax * along - az * HALF_BEAM, z + az * along + ax * HALF_BEAM).height;
      lift += (port + starboard) / 2;
      trim += ((port + starboard) / 2) * along;
      lean += (port - starboard) / (2 * HALF_BEAM);
      reach += along * along;
    }
    const count = SECTIONS.length;
    for (let i = 0; i < steps; i++) {
      settle(this.heave, lift / count, 6.4, 0.34, h);
      settle(this.pitch, Math.atan(trim / reach) * 1.1, 5.6, 0.27, h);
      settle(this.roll, Math.atan(lean / count) * 1.15, 8.6, 0.13, h);
    }

    const water = field.sample(x + ax * 46, z + az * 46).height;
    const depth = water - (this.heave.value + Math.sin(this.pitch.value) * 46);
    this.slam = dt > 0 && depth > 0.3 ? Math.max(0, (depth - this.bowDepth) / dt) : 0;
    this.bowDepth = depth;
  }
}
