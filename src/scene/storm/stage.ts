import type { Mood } from '@/weather/weather';
import type { Berth } from './shipMotion';

/** Where everything stands for one screen shape. Metres and radians; the viewer looks along -z. */
export interface Stage {
  /** Vertical field of view in degrees. */
  readonly fov: number;
  /** Height of the horizon as a share of the screen, from the top. */
  readonly horizon: number;
  /** Height of the camera above calm water. */
  readonly eye: number;
  readonly ship: Berth;
  /** Place of the sun on screen, as shares of width and height from the top left. */
  readonly sun: readonly [number, number];
  /** How tightly the glow is drawn around the sun; 1 is natural for a wide view. */
  readonly glare: number;
  /** Strength of the rays between the clouds. */
  readonly rays: number;
}

/** The bow faces left and a little towards the viewer. */
const HEADING = Math.PI + 0.46;

export function stageFor(mood: Mood, portrait: boolean): Stage {
  const horizon = portrait ? 0.35 : 0.44;
  // The sun stands over the ship, away from the letters. VICTORY is one long line, so there the ship makes room.
  if (portrait) return { fov: 30, horizon, eye: 13.5, ship: { x: mood === 'victory' ? 40 : 26, z: -330, heading: HEADING }, sun: [0.76, 0.1], glare: 6, rays: 0.6 };
  // In defeat the mast stands in the gap between the two words of the title.
  return { fov: 30, horizon, eye: 12.4, ship: { x: mood === 'defeat' ? 8 : 42, z: -208, heading: HEADING }, sun: [0.52, 0.12], glare: 1.3, rays: 1 };
}
