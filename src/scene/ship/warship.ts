import type { BufferGeometry } from 'three';
import { createRng } from '@/engine/rng';
import { Builder, Kind, type Corner, type Finish, type Point } from './Builder';

/* A 105 m corvette, drawn in metres. The bow is +x, starboard is +z and y = 0 is the waterline. */

const HULL: Finish = { kind: Kind.hull, colour: [0.2, 0.23, 0.25] };
const PAINT: Finish = { kind: Kind.paint, colour: [0.27, 0.305, 0.33] };
const TRIM: Finish = { kind: Kind.paint, colour: [0.16, 0.185, 0.2] };
const PALE: Finish = { kind: Kind.paint, colour: [0.55, 0.585, 0.6] };
const DECK: Finish = { kind: Kind.deck, colour: [0.095, 0.11, 0.12] };
const DARK: Finish = { kind: Kind.dark, colour: [0.018, 0.021, 0.025] };
const RESCUE: Finish = { kind: Kind.paint, colour: [0.55, 0.12, 0.025] };
const BRIDGE_GLASS: Finish = { kind: Kind.glass, colour: [0.2, 0.135, 0.07] };
const CABIN_LIGHT: Finish = { kind: Kind.lamp, colour: [1.5, 0.98, 0.46] };

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (from: number, to: number, x: number) => {
  const t = clamp((x - from) / (to - from));
  return t * t * (3 - 2 * t);
};

const KEEL = -4.6;
/** Height of the main deck at a share of the length from stern to bow. */
const deckHeight = (u: number) => 5.2 + 0.4 * u + 3.1 * ease(0.5, 1, u) ** 1.5;
const stemAt = (y: number) => (y >= 0 ? 44 + 8.5 * (y / 8.7) ** 0.9 : 44 + y * 0.5);
const sternAt = (y: number) => -52.5 + Math.max(0, 5.2 - y) * 0.18;

/** Half the width of the hull. The bow flares outward as it rises, which throws the sea aside. */
function halfBeam(u: number, y: number): number {
  const water = 6.7 * (1 - 0.16 * clamp(1 - u / 0.4) ** 2) * (1 - clamp((u - 0.42) / 0.58) ** 1.75);
  if (y < 0) return water * Math.max(0, 1 - (y / KEEL) ** 2.8) ** 0.6;
  const deck = 7.2 * (1 - 0.12 * clamp(1 - u / 0.35) ** 2) * (1 - clamp((u - 0.56) / 0.44) ** 2.7);
  return mix(water, deck, (y / deckHeight(u)) ** mix(1, 1.8, ease(0.55, 1, u)));
}

const hullPoint = (u: number, y: number, side: 1 | -1): Point => [mix(sternAt(y), stemAt(y), u), y, side * halfBeam(u, y)];
/** Share of the length at which the deck edge reaches a given x. */
const shareAt = (x: number) => clamp((x + 52.5) / (stemAt(8) + 52.5));

/** Floor plan with cut corners: `wide` is half the width, `nose` and `tail` the bevels at each end. */
function plan(aft: number, fore: number, wide: number, nose: number, tail = 0.8): Corner[] {
  return [
    [fore, -(wide - nose)], [fore, wide - nose], [fore - nose * 1.7, wide], [aft + tail, wide],
    [aft, wide - tail], [aft, -(wide - tail)], [aft + tail, -wide], [fore - nose * 1.7, -wide],
  ];
}

function addHull(b: Builder): void {
  const stations = Array.from({ length: 57 }, (_, i) => 1 - (1 - i / 56) ** 1.25);
  const below = [1, 0.8, 0.55, 0.3, 0.12, 0].map((share) => KEEL * share);
  for (const side of [1, -1] as const) {
    const grid = stations.map((u) => [
      ...below.map((y) => hullPoint(u, y, side)),
      ...Array.from({ length: 9 }, (_, j) => hullPoint(u, (deckHeight(u) * (j + 1)) / 9, side)),
    ]);
    b.surface(grid, HULL, side === -1);

    // Raised plating around the bow keeps some of the sea off the deck.
    const bow = stations.filter((u) => u > 0.78);
    const rise = (u: number) => 1.15 * ease(0.78, 0.84, u);
    b.surface(bow.map((u) => [0, 0.5, 1].map((t) => hullPoint(u, deckHeight(u) + rise(u) * t, side))), HULL, side === -1);
    b.surface(bow.map((u) => [0, 1].map((t): Point => {
      const [x, y, z] = hullPoint(u, deckHeight(u) + rise(u) * t, side);
      return [x - 0.12, y, z - side * Math.min(0.16, Math.abs(z))];
    })), TRIM, side === 1);
  }

  const levels = [...below, ...Array.from({ length: 5 }, (_, i) => (deckHeight(0) * (i + 1)) / 5)];
  for (let i = 0; i < levels.length - 1; i++) {
    const [low, high] = [levels[i]!, levels[i + 1]!];
    b.plate(hullPoint(0, low, -1), hullPoint(0, low, 1), hullPoint(0, high, 1), hullPoint(0, high, -1), HULL);
  }

  for (let i = 0; i < stations.length - 1; i++) {
    const [u, v] = [stations[i]!, stations[i + 1]!];
    const edge = (share: number, across: number): Point => {
      const [x, y, z] = hullPoint(share, deckHeight(share), 1);
      return [x, y + 0.14 * (1 - across * across), z * across];
    };
    for (const [near, far] of [[1, 0.5], [0.5, 0], [0, -0.5], [-0.5, -1]] as const) {
      b.plate(edge(u, near), edge(v, near), edge(v, far), edge(u, far), DECK);
    }
  }
}

/** Seven-bar digits laid onto the curved side of the hull. */
function addHullNumber(b: Builder, digits: string, at: number): void {
  const BARS: Record<string, string> = { '2': 'abged', '7': 'abc', '5': 'afgcd' };
  const [w, h, t] = [1.75, 2.9, 0.42];
  const shapes: Record<string, readonly [number, number, number, number]> = {
    a: [0, h - t, w, t], d: [0, 0, w, t], g: [0, h / 2 - t / 2, w, t],
    f: [0, h / 2, t, h / 2], e: [0, 0, t, h / 2], b: [w - t, h / 2, t, h / 2], c: [w - t, 0, t, h / 2],
  };
  const base = 3.1;
  for (const side of [1, -1] as const) for (const [shift, out, finish] of [[0.16, 0.05, DARK], [0, 0.09, PALE]] as const) {
    [...digits].forEach((digit, index) => {
      for (const bar of BARS[digit] ?? '') {
        const [x, y, length, height] = shapes[bar]!;
        // Read left to right from outside, so port and starboard run opposite ways.
        const point = (dx: number, dy: number): Point => {
          const along = at + side * (x + dx + index * (w + 0.65) + shift) + (side === 1 ? 0 : digits.length * (w + 0.65));
          const up = base + y + dy - shift;
          const u = clamp((along - sternAt(up)) / (stemAt(up) - sternAt(up)));
          const [px, py, pz] = hullPoint(u, up, side);
          return [px, py, pz + side * out];
        };
        b.plate(point(0, 0), point(length, 0), point(length, height), point(0, height), finish);
      }
    });
  }
}

/** Dark panes with frames between them, wrapped around part of a sloped wall. */
function addWindows(b: Builder, floor: readonly Corner[], low: number, roof: readonly Corner[], high: number, edges: readonly number[]): void {
  for (const edge of edges) {
    const next = (edge + 1) % floor.length;
    const at = (t: number, up: number): Point => {
      const x = mix(mix(floor[edge]![0], floor[next]![0], t), mix(roof[edge]![0], roof[next]![0], t), up);
      const z = mix(mix(floor[edge]![1], floor[next]![1], t), mix(roof[edge]![1], roof[next]![1], t), up);
      return [x, mix(low, high, up), z];
    };
    const [a, c] = [at(0, 0.5), at(1, 0.5)];
    const [dx, dz] = [c[0] - a[0], c[2] - a[2]];
    const length = Math.hypot(dx, dz);
    const out = (p: Point): Point => [p[0] + (dz / length) * 0.05, p[1], p[2] - (dx / length) * 0.05];
    const panes = Math.max(1, Math.round(length / 1.35));
    for (let i = 0; i < panes; i++) {
      const [from, to] = [(i + 0.07) / panes, (i + 0.93) / panes];
      b.plate(out(at(to, 0.08)), out(at(from, 0.08)), out(at(from, 0.92)), out(at(to, 0.92)), BRIDGE_GLASS);
    }
  }
}

function addForedeck(b: Builder): void {
  const deck = (x: number) => deckHeight(shareAt(x)) + 0.1;
  // Vertical launch cells.
  const silo = plan(20.6, 27.4, 2.9, 0.3, 0.3);
  b.block(silo, deck(23) - 0.3, silo, deck(23) + 0.95, PAINT, TRIM);
  for (let i = 0; i < 6; i++) for (const z of [-1.9, -0.65, 0.65, 1.9]) b.box(21.4 + i * 1.05, deck(23) + 0.95, z, 0.86, 0.08, 1.02, PAINT);

  // The main gun, trained ahead.
  const y = deck(33.5);
  b.tube([33.5, y - 0.2, 0], [33.5, y + 0.45, 0], 2.15, 2.05, TRIM, 14);
  b.block(plan(30.9, 35.7, 1.75, 0.8, 0.7), y + 0.45, plan(31.7, 34.1, 1.05, 0.5, 0.5), y + 2.75, PAINT);
  b.tube([34.6, y + 1.65, 0], [36.4, y + 1.83, 0], 0.27, 0.22, TRIM, 8);
  b.tube([36.2, y + 1.81, 0], [41.4, y + 2.32, 0], 0.13, 0.095, DARK, 8);

  // Breakwater, winches, bollards and the jackstaff.
  for (const side of [1, -1]) {
    b.plate([38.4, deck(38), side * 4.1], [40.6, deck(40), 0], [40.5, deck(40) + 0.95, 0], [38.3, deck(38) + 0.95, side * 4.1], TRIM);
    b.plate([40.6, deck(40), 0], [38.4, deck(38), side * 4.1], [38.3, deck(38) + 0.95, side * 4.1], [40.5, deck(40) + 0.95, 0], TRIM);
    b.tube([43.4, deck(43), side * 0.95], [43.4, deck(43) + 0.95, side * 0.95], 0.5, 0.42, TRIM, 10);
    for (const x of [29.2, 45.6]) for (const dx of [0, 0.6]) b.tube([x + dx, deck(x), side * (x > 40 ? 2.1 : 4.9)], [x + dx, deck(x) + 0.55, side * (x > 40 ? 2.1 : 4.9)], 0.15, 0.18, DARK, 6);
    // Anchor in its recess.
    const u = 0.93;
    const [ax, ay, az] = hullPoint(u, 5.4, side as 1 | -1);
    b.box(ax, ay - 0.9, az + side * 0.02, 1.3, 1.6, 0.3, DARK);
    b.tube([ax, ay - 0.2, az + side * 0.24], [ax, ay - 1.35, az + side * 0.2], 0.12, 0.12, TRIM, 6);
    b.tube([ax - 0.6, ay - 1.0, az + side * 0.2], [ax + 0.6, ay - 1.0, az + side * 0.2], 0.13, 0.13, TRIM, 6);
  }
  b.tube([50.6, deck(50), 0], [51.1, deck(50) + 3.6, 0], 0.07, 0.04, PALE, 5);
}

function addBridge(b: Builder): void {
  const base = 5.4;
  // Main deckhouse, flush with the hull sides.
  b.block(plan(-8.4, 19.2, 7.05, 3.6, 1), base, plan(-8, 17.2, 6.45, 3.3, 1), 9.5, PAINT, DECK);
  // Bridge.
  const floor = plan(-1.5, 15.6, 6.1, 3.1, 0.9);
  const sill = plan(-1.4, 14.95, 5.83, 3, 0.9);
  const lintel = plan(-1.35, 14.6, 5.62, 2.95, 0.9);
  b.block(floor, 9.5, sill, 11.55, PAINT, null);
  b.block(sill, 11.55, lintel, 12.75, DARK, null);
  addWindows(b, sill, 11.55, lintel, 12.75, [0, 1, 7]);
  b.block(plan(-1.6, 15.2, 6, 3.1, 0.9), 12.75, plan(-1.6, 15.1, 5.95, 3.1, 0.9), 13.2, PAINT, DECK);
  // Wing platforms where the lookouts stand.
  for (const side of [1, -1]) {
    b.box(9.5, 11.1, side * 6.5, 3.4, 0.16, 1.9, TRIM);
    b.box(9.5, 11.26, side * 7.4, 3.4, 1.05, 0.08, PAINT);
    b.box(11.2, 11.26, side * 6.6, 0.08, 1.05, 1.6, PAINT);
    b.tube([9.5, 9.3, side * 6.3], [9.5, 11.1, side * 7.1], 0.09, 0.09, TRIM, 5);
  }

  // Tapered mast carrying four flat radar faces.
  b.block(plan(-1, 9.4, 4.1, 1.5, 1.2), 13.2, plan(0, 8.1, 3.4, 1.3, 1), 16.4, PAINT, DECK);
  const low = plan(1.1, 7.5, 2.75, 1.25, 1.1);
  const high = plan(2.6, 5.6, 1.35, 0.7, 0.6);
  b.block(low, 16.4, high, 24.6, PAINT);
  for (const [dx, dz, x, z] of [[1, 0, 6.72, 0], [0, -1, 4.2, -2.16], [0, 1, 4.2, 2.16], [-1, 0, 1.76, 0]] as const) {
    const s = 1.05;
    const flat = (across: number, up: number): Point => {
      const inward = (up / 2) * 0.17;
      return [x + dx * (0.05 - inward) + dz * across * s, 19.6 + up * s, z + dz * (0.05 - inward) - dx * across * s];
    };
    b.plate(flat(-1, -1.15), flat(1, -1.15), flat(1, 1.15), flat(-1, 1.15), TRIM);
  }
  b.block(plan(1.9, 6.4, 2.1, 0.6, 0.5), 24.6, plan(1.9, 6.4, 2.1, 0.6, 0.5), 24.85, TRIM);
  b.dome(5.1, 25.7, 0, 0.85, PALE);
  b.tube([3.1, 24.8, 0], [3.1, 34, 0], 0.2, 0.07, TRIM, 7);
  for (const [y, reach] of [[27.4, 3.5], [30.2, 2]] as const) {
    b.tube([3.1, y, -reach], [3.1, y, reach], 0.08, 0.08, TRIM, 5);
    for (const z of [-reach, -reach * 0.55, reach * 0.55, reach]) b.tube([3.1, y - 0.1, z], [3.1, y + 1.3, z], 0.05, 0.03, TRIM, 4);
  }
  b.box(3.1, 25.9, 0, 0.35, 0.3, 3.4, PALE);
  // Fire control dome, search light and antennas on the bridge roof.
  b.tube([12.6, 13.2, 0], [12.6, 14.2, 0], 0.6, 0.5, PAINT, 10);
  b.dome(12.6, 15, 0, 1.05, PALE);
  for (const side of [1, -1]) {
    b.tube([12.4, 13.2, side * 4], [12.4, 14.1, side * 4], 0.1, 0.1, TRIM, 5);
    b.dome(12.5, 14.35, side * 4, 0.34, DARK);
    b.tube([0, 13.2, side * 5], [-1.2, 21, side * 5.7], 0.07, 0.035, TRIM, 5);
    b.tube([-1, 13.2, side * 4.2], [-2.9, 20, side * 4.6], 0.06, 0.03, TRIM, 5);
    b.dome(-0.2, 14.1, side * 2.9, 0.75, PALE);
  }
}

function addMidships(b: Builder): void {
  // Low deckhouse with two banks of launch tubes pointing outboard.
  b.block(plan(-14, -8, 6.3, 0.4, 0.4), 5.3, plan(-14, -8, 6, 0.4, 0.4), 7.7, PAINT, DECK);
  for (const [x, side] of [[-9.4, -1], [-12.3, 1]] as const) for (const dx of [-0.42, 0.42]) for (const dy of [0, 0.84]) {
    b.tube([x + dx, 8.2 + dy, -side * 2.4], [x + dx, 9.5 + dy, side * 3.4], 0.38, 0.38, TRIM, 9);
  }
  // Funnel: intakes on the sides, blackened uptakes on top.
  const low = plan(-24.2, -13.6, 5.4, 1.6, 1.2);
  const high = plan(-23, -15.4, 3.7, 1.2, 1);
  b.block(low, 5.3, high, 12.9, PAINT, DARK);
  b.block(plan(-22.6, -16.2, 2.9, 0.8, 0.8), 12.9, plan(-22.8, -16.9, 2.5, 0.8, 0.8), 13.9, DARK);
  for (const x of [-18, -21]) b.tube([x, 13.4, 0], [x - 0.35, 14.7, 0], 0.95, 0.88, DARK, 12);
  for (const side of [1, -1]) {
    for (let i = 0; i < 6; i++) {
      const y = 9 + i * 0.42;
      const z = mix(5.4, 3.7, (y - 5.3) / 7.6);
      b.box(-19.4, y, side * z, 4.6, 0.2, 0.22, i % 2 ? TRIM : DARK);
    }
    // Rescue boat under its crane, and life-raft canisters along the rail.
    b.box(-3.6, 5.6, side * 6.98, 7.4, 2.9, 0.14, DARK);
    b.tube([-6.4, 6.7, side * 7.05], [-1.4, 6.7, side * 7.05], 0.52, 0.42, RESCUE, 9);
    b.tube([-1.4, 6.7, side * 7.05], [-0.5, 6.95, side * 7.05], 0.42, 0.05, RESCUE, 9);
    b.box(-4.6, 6.9, side * 7, 1.5, 0.7, 0.6, TRIM);
    b.tube([-0.2, 5.6, side * 6.9], [-0.6, 10.7, side * 7.3], 0.14, 0.1, TRIM, 6);
    for (let i = 0; i < 5; i++) b.tube([-15 - i * 1.75, 6.05, side * 6.25], [-13.75 - i * 1.75, 6.05, side * 6.25], 0.36, 0.36, PALE, 9);
  }
  b.tube([-14.4, 12.6, 0], [-14.9, 21.5, 0], 0.22, 0.08, TRIM, 6);
  b.tube([-14.7, 17.6, -1.8], [-14.7, 17.6, 1.8], 0.06, 0.06, TRIM, 5);
  b.box(-14.7, 18.4, 0, 0.3, 0.26, 2.6, PALE);
}

function addStern(b: Builder): void {
  // Hangar, its door, and the close-in gun on the roof.
  b.block(plan(-36.4, -24, 6.75, 0.6, 0.6), 5.2, plan(-36, -24, 6.1, 0.6, 0.6), 11.4, PAINT, DECK);
  b.plate([-36.34, 5.6, -2.9], [-36.34, 5.6, 2.9], [-36.02, 10.4, 2.9], [-36.02, 10.4, -2.9], TRIM);
  b.tube([-32.4, 11.4, 0], [-32.4, 12.3, 0], 1.15, 1, PAINT, 12);
  b.box(-32.4, 12.3, 0, 1.7, 1, 1.5, PAINT);
  b.tube([-32.4, 13.2, 0], [-32.4, 14.5, 0], 0.62, 0.62, PALE, 12);
  b.dome(-32.4, 14.5, 0, 0.62, PALE);
  b.tube([-32.2, 12.9, 0], [-34.6, 13.3, 0], 0.16, 0.13, DARK, 7);
  for (const side of [1, -1]) {
    b.tube([-26, 11.4, side * 4], [-26, 12.1, side * 4], 0.4, 0.35, PAINT, 8);
    b.dome(-26, 13, side * 4, 1.05, PALE);
    b.tube([-29.4, 11.4, side * 5.4], [-30.4, 18.6, side * 6.2], 0.06, 0.03, TRIM, 5);
    // Safety nets fold down around the flight deck.
    for (let x = -51; x < -37.5; x += 2.7) {
      const edge = halfBeam(shareAt(x), deckHeight(shareAt(x)));
      const y = deckHeight(shareAt(x));
      b.tube([x, y, side * edge], [x, y + 0.35, side * (edge + 1.15)], 0.05, 0.04, TRIM, 4);
      b.tube([x, y + 0.35, side * (edge + 1.15)], [x + 2.7, y + 0.35, side * (edge + 1.15)], 0.045, 0.045, TRIM, 4);
      b.tube([x, y + 0.18, side * (edge + 0.6)], [x + 2.7, y + 0.18, side * (edge + 0.6)], 0.03, 0.03, TRIM, 3);
    }
  }
  b.tube([-51.6, 5.3, 0], [-52.6, 9.4, 0], 0.07, 0.045, PALE, 5);
}

/** Small fittings: vents, lockers, doors, portholes and rails. They give the eye a sense of size. */
function addFittings(b: Builder): void {
  const rng = createRng(77);
  const between = (from: number, to: number) => from + rng() * (to - from);
  const areas = [[-7, 16, 9.5, 5.8], [-23.4, -15, 12.9, 2.6], [-35.4, -24.6, 11.4, 5.4], [-34, 27, 5.45, 6.6], [-1, 14, 13.2, 5.2]] as const;
  for (const [aft, fore, y, wide] of areas) for (let i = 0; i < 16; i++) {
    const [length, height, width] = [between(0.4, 1.5), between(0.35, 1.2), between(0.4, 1.1)];
    b.box(between(aft, fore), y, (rng() < 0.5 ? -1 : 1) * between(wide * 0.62, wide), length, height, width, rng() < 0.3 ? TRIM : PAINT);
  }
  for (const side of [1, -1]) {
    const wall = (y: number) => side * (mix(7.05, 6.45, (y - 5.4) / 4.1) + 0.04);
    for (const x of [1.6, 4.6, 7.6, 10.6]) {
      const lit = rng() < 0.55;
      b.box(x, 7.9, wall(8), 0.5, 0.42, 0.05, lit ? CABIN_LIGHT : DARK);
    }
    for (const x of [-7, 3.2, 12]) {
      b.box(x, 5.75, wall(6.8), 0.95, 2.05, 0.09, TRIM);
      b.box(x, 8.05, wall(8.2), 0.4, 0.14, 0.2, CABIN_LIGHT);
    }
    for (const x of [-25.5, -29, -33]) b.box(x, 8.4, side * 6.45, 0.45, 0.4, 0.06, x === -29 ? CABIN_LIGHT : DARK);

    const along = (from: number, to: number, step: number) =>
      Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i): Point => {
        const u = shareAt(from + i * step);
        const [x, y, z] = hullPoint(u, deckHeight(u), side as 1 | -1);
        return [x, y, z - side * 0.15];
      });
    b.rail(along(-37, -9, 1.9), 1.1, TRIM);
    b.rail(along(20, 30, 1.9), 1.1, TRIM);
    b.rail(Array.from({ length: 9 }, (_, i): Point => [-1.4 + i * 1.35, 13.2, side * 5.75]), 1.05, TRIM);
    b.rail(Array.from({ length: 7 }, (_, i): Point => [-7.6 + i * 1.05, 9.5, side * 6.2]), 1.05, TRIM);
    b.rail(Array.from({ length: 8 }, (_, i): Point => [-35.7 + i * 1.65, 11.4, side * 5.9]), 1.05, TRIM);
  }
}

export interface Lamp {
  readonly at: Point;
  readonly colour: readonly [number, number, number];
  /** Radius of the glow in metres. */
  readonly size: number;
}

/** Navigation lights as the rules of the sea place them: red to port, green to starboard, white aloft and astern. */
export const LAMPS: readonly Lamp[] = [
  { at: [3.1, 34.1, 0], colour: [1, 0.95, 0.85], size: 1.5 },
  { at: [-14.9, 21.6, 0], colour: [1, 0.95, 0.85], size: 1.2 },
  { at: [11.4, 12.4, -7.5], colour: [1, 0.08, 0.05], size: 1.3 },
  { at: [11.4, 12.4, 7.5], colour: [0.08, 1, 0.42], size: 1.3 },
  { at: [-52.6, 9.5, 0], colour: [1, 0.95, 0.85], size: 0.9 },
];

export function buildWarship(): BufferGeometry {
  const builder = new Builder();
  addHull(builder);
  addHullNumber(builder, '27', 34);
  addForedeck(builder);
  addBridge(builder);
  addMidships(builder);
  addStern(builder);
  addFittings(builder);
  return builder.build();
}
