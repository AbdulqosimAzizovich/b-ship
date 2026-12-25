import { createRng } from '@/engine/rng';
import type { Strike } from '@/weather/weather';
import type { Stereo } from './noise';

/** Seconds of sound one clap may last. */
const LENGTH = 9;
/** Speed of sound for the roll of a clap, a little hurried so claps do not run into each other. */
const SPEED = 343 * 1.5;
/** Seconds of quiet before the first shock wave, room for the side branches to tear the air. */
const LEAD = 0.06;
/** Height in metres where the channel leaves the clear air and spreads out inside the cloud. */
const CLOUD = 900;
/** Seconds per step of the loudness curve that carries the low roll. */
const GRAIN = 0.02;

const clamp = (x: number) => Math.min(1, Math.max(0, x));
/** Share by which a one-pole filter moves towards its input per sample. */
const pole = (hz: number, rate: number) => 1 - Math.exp((-2 * Math.PI * hz) / rate);

/**
 * Thunder worked out from the lightning itself. The channel is a crooked line kilometres long:
 * every piece of it cracks at once, but the nearer pieces are heard first. Pieces at a similar
 * distance arrive together as a clap, the rest string out into a roll, and the air swallows the
 * high notes of whatever comes from far away.
 */
export function createThunder({ distance, bearing, kind, power, seed }: Strike, rate: number): Stereo {
  const rng = createRng(seed ^ 0x51ed);
  const size = Math.floor(rate * LENGTH);
  const ears: Stereo = [new Float32Array(size), new Float32Array(size)];
  const roll = new Float32Array(Math.ceil(LENGTH / GRAIN) + 1);

  // Walk along the channel: up from the sea, then far through the inside of the cloud.
  const pieces: { reach: number; side: number; force: number }[] = [];
  let x = Math.sin(bearing) * distance;
  let y = kind === 'bolt' ? 0 : CLOUD + 400;
  let z = Math.cos(bearing) * distance;
  const drift = rng() * Math.PI * 2;
  let [dx, dy, dz] = kind === 'bolt' ? [0, 1, 0] : [Math.cos(drift), 0, Math.sin(drift)];
  for (let i = 0; i < 420; i++) {
    const inside = y > CLOUD;
    dx = dx * 0.66 + (rng() - 0.5) * 1.3 + (inside ? Math.cos(drift) * 0.26 : 0);
    dy = dy * 0.66 + (rng() - 0.5) * 1.1 + (inside ? (CLOUD + 600 - y) / 2500 : 0.36);
    dz = dz * 0.66 + (rng() - 0.5) * 1.3 + (inside ? Math.sin(drift) * 0.26 : 0);
    const long = Math.hypot(dx, dy, dz) || 1;
    const step = inside ? 14 + rng() * 18 : 9 + rng() * 9;
    x += (dx / long) * step;
    y = Math.max(0, y + (dy / long) * step);
    z += (dz / long) * step;
    const reach = Math.hypot(x, y, z);
    // A piece seen side-on is louder than one pointing at the listener.
    const facing = Math.sqrt(Math.max(0, 1 - ((x * dx + y * dy + z * dz) / (reach * long)) ** 2));
    pieces.push({ reach, side: x / reach, force: (0.25 + 0.75 * facing) * (inside && kind === 'bolt' ? 0.6 : 1) * (distance / reach) });
  }
  const nearest = Math.min(...pieces.map(({ reach }) => reach));

  /** Adds one shock wave: a sudden rise, a straight fall through zero, and a sudden return. */
  const crack = (at: number, seconds: number, force: number, side: number) => {
    const from = Math.floor(at * rate);
    const span = Math.max(4, Math.floor(seconds * rate));
    const turn = (clamp(side * 0.4 + 0.5) * Math.PI) / 2;
    const left = Math.cos(turn) * force;
    const right = Math.sin(turn) * force;
    for (let i = 0; i < span && from + i < size; i++) {
      const value = 1 - (2 * i) / span;
      ears[0][from + i]! += value * left;
      ears[1][from + i]! += value * right;
    }
  };
  for (const { reach, side, force } of pieces) {
    const at = LEAD + (reach - nearest) / SPEED;
    if (at >= LENGTH - 0.05) continue;
    // Short waves sound sharp, long ones deep; most are short.
    crack(at, 0.0025 + 0.013 * rng() ** 1.8, force * (0.4 + rng() * 0.6), side);
    roll[Math.floor(at / GRAIN)]! += force * force;
  }
  // Close by, side branches tear the air just before the main clap.
  const close = kind === 'bolt' ? clamp((1700 - distance) / 900) : 0;
  for (let i = 0; i < 260 * close; i++) crack(LEAD * rng() + rng() ** 2 * 0.22, 0.0004 + rng() * 0.0016, (0.4 + rng()) * 1.3 * close, rng() * 1.6 - 0.8);

  // Air absorbs high notes with distance, and what arrives later has come from farther away.
  for (const ear of ears) {
    let one = 0;
    let two = 0;
    let k = 0;
    for (let i = 0; i < size; i++) {
      if (i % 256 === 0) k = pole(330 + 9500 * Math.exp(-(distance + (i / rate) * SPEED) / 760), rate);
      one += (ear[i]! - one) * k;
      two += (one - two) * k;
      ear[i] = two;
    }
  }

  // The low roll underneath: noise that swells wherever many pieces arrive together and then hangs in the air.
  const k = pole(130 + 260 * Math.exp(-distance / 1700), rate);
  const swell = pole(6, rate);
  const fall = pole(0.16, rate);
  const floor = pole(42, rate);
  for (const ear of ears) {
    let level = 0;
    let brown = 0;
    let low = 0;
    let lower = 0;
    let slow = 0;
    for (let i = 0; i < size; i++) {
      const wanted = Math.sqrt(roll[Math.floor(i / rate / GRAIN)]!);
      level += (wanted - level) * (wanted > level ? swell : fall);
      brown = brown * 0.995 + (rng() * 2 - 1) * 0.1;
      low += (brown - low) * k;
      lower += (low - lower) * k;
      const value = ear[i]! + lower * level * 1.5;
      // Notes too deep for any speaker would only use up its strength.
      slow += (value - slow) * floor;
      ear[i] = value - slow;
    }
  }

  // Loudness falls with distance; a gentle clip gives near claps their weight.
  let peak = 1e-6;
  for (const ear of ears) for (const value of ear) peak = Math.max(peak, Math.abs(value));
  const loud = (power * Math.min(1, (1000 / distance) ** 0.7)) / Math.tanh(3);
  const fade = Math.floor(rate * 2.5);
  for (const ear of ears) {
    for (let i = 0; i < size; i++) {
      const tail = i > size - fade ? ((size - i) / fade) ** 2 : 1;
      ear[i] = Math.tanh((ear[i]! / peak) * 3) * loud * tail;
    }
  }
  return ears;
}
