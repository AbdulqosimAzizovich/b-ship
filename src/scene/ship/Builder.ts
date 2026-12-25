import { BufferAttribute, BufferGeometry, Vector3 } from 'three';

/** How a surface is painted; the ship's shader draws each kind differently. */
export const Kind = { hull: 0, paint: 1, deck: 2, dark: 3, glass: 4, lamp: 5 } as const;
export type Kind = (typeof Kind)[keyof typeof Kind];

export interface Finish {
  readonly kind: Kind;
  /** Linear red, green and blue. */
  readonly colour: readonly [number, number, number];
}

export type Point = readonly [x: number, y: number, z: number];
/** Corner of a floor plan: metres forward and to starboard. */
export type Corner = readonly [x: number, z: number];

/** Longest edge in metres. Shading is stored per corner, so large plates are divided. */
const PLATE = 2.4;
/** Thinnest bar in metres: about one pixel at the distance the ship is seen from, so wires stay whole. */
const WIRE = 0.075;

const lerp = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Collects plates, tubes and domes into one mesh. The bow is +x, up is +y, starboard is +z. */
export class Builder {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly colour: number[] = [];
  private readonly kind: number[] = [];

  private corner(p: Point, n: Point, { colour, kind }: Finish): void {
    this.position.push(...p);
    this.normal.push(...n);
    this.colour.push(...colour);
    this.kind.push(kind);
  }

  /** Flat four-sided plate. Corners run counter-clockwise seen from outside. */
  plate(a: Point, b: Point, c: Point, d: Point, finish: Finish): void {
    const u = new Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    const v = new Vector3(d[0] - b[0], d[1] - b[1], d[2] - b[2]);
    const n = u.cross(v).normalize();
    const normal: Point = [n.x, n.y, n.z];
    const across = Math.max(1, Math.ceil(Math.max(distance(a, b), distance(d, c)) / PLATE));
    const up = Math.max(1, Math.ceil(Math.max(distance(a, d), distance(b, c)) / PLATE));
    const at = (i: number, j: number) => lerp(lerp(a, b, i / across), lerp(d, c, i / across), j / up);
    for (let i = 0; i < across; i++) {
      for (let j = 0; j < up; j++) {
        const [p, q, r, s] = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
        for (const point of [p, q, r, p, r, s]) this.corner(point, normal, finish);
      }
    }
  }

  /** Smooth surface from a grid of points; `inside` turns it over. */
  surface(grid: readonly (readonly Point[])[], finish: Finish, inside = false): void {
    const rows = grid.length;
    const columns = grid[0]!.length;
    const normals = grid.map((row, i) =>
      row.map((_, j): Point => {
        const left = grid[Math.max(0, i - 1)]![j]!;
        const right = grid[Math.min(rows - 1, i + 1)]![j]!;
        const below = row[Math.max(0, j - 1)]!;
        const above = row[Math.min(columns - 1, j + 1)]!;
        const n = new Vector3(right[0] - left[0], right[1] - left[1], right[2] - left[2])
          .cross(new Vector3(above[0] - below[0], above[1] - below[1], above[2] - below[2])).normalize();
        return inside ? [-n.x, -n.y, -n.z] : [n.x, n.y, n.z];
      }),
    );
    for (let i = 0; i < rows - 1; i++) {
      for (let j = 0; j < columns - 1; j++) {
        const quad = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j], [i + 1, j + 1], [i, j + 1]] as const;
        for (const [r, c] of inside ? [...quad].reverse() : quad) this.corner(grid[r]![c]!, normals[r]![c]!, finish);
      }
    }
  }

  /** Solid between two floor plans with the same number of corners, such as a sloped deckhouse. */
  block(floor: readonly Corner[], low: number, roof: readonly Corner[], high: number, sides: Finish, top: Finish | null = sides): void {
    const count = floor.length;
    const centre = roof.reduce(([x, z], corner) => [x + corner[0] / count, z + corner[1] / count] as const, [0, 0] as Corner);
    const area = floor.reduce((sum, [x, z], i) => {
      const [nx, nz] = floor[(i + 1) % count]!;
      return sum + (x * nz - nx * z);
    }, 0);
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count;
      const [p, q] = area > 0 ? [j, i] : [i, j];
      this.plate(
        [floor[p]![0], low, floor[p]![1]], [floor[q]![0], low, floor[q]![1]],
        [roof[q]![0], high, roof[q]![1]], [roof[p]![0], high, roof[p]![1]], sides,
      );
      if (top) {
        const mid: Point = [centre[0], high, centre[1]];
        this.plate([roof[p]![0], high, roof[p]![1]], [roof[q]![0], high, roof[q]![1]], mid, mid, top);
      }
    }
  }

  /** Upright box given by its centre, footprint and height. */
  box(x: number, y: number, z: number, length: number, height: number, width: number, finish: Finish): void {
    const plan: Corner[] = [[x - length / 2, z - width / 2], [x + length / 2, z - width / 2], [x + length / 2, z + width / 2], [x - length / 2, z + width / 2]];
    this.block(plan, y, plan, y + height, finish);
  }

  /** Round bar between two points, tapering if the radii differ. */
  tube(from: Point, to: Point, r0: number, r1: number, finish: Finish, sides = 6): void {
    const axis = new Vector3(to[0] - from[0], to[1] - from[1], to[2] - from[2]).normalize();
    const u = new Vector3(axis.y, axis.z, axis.x).cross(axis).normalize();
    const v = axis.clone().cross(u);
    const ring = (centre: Point, r: number): Point[] =>
      Array.from({ length: sides + 1 }, (_, i) => {
        const angle = (i / sides) * Math.PI * 2;
        const c = Math.cos(angle) * r;
        const s = Math.sin(angle) * r;
        return [centre[0] + u.x * c + v.x * s, centre[1] + u.y * c + v.y * s, centre[2] + u.z * c + v.z * s];
      });
    const low = ring(from, Math.max(r0, WIRE));
    const high = ring(to, Math.max(r1, WIRE));
    for (let i = 0; i < sides; i++) {
      for (const [ringPoints, centre, k] of [[low, from, i], [low, from, i + 1], [high, to, i + 1], [low, from, i], [high, to, i + 1], [high, to, i]] as const) {
        const p = ringPoints[k]!;
        const n = new Vector3(p[0] - centre[0], p[1] - centre[1], p[2] - centre[2]).normalize();
        this.corner(p, [n.x, n.y, n.z], finish);
      }
      if (r1 > 0.12) this.plate(high[i]!, high[i + 1]!, to, to, finish);
    }
  }

  /** Radar dome; `flat` below 1 squashes it. */
  dome(x: number, y: number, z: number, radius: number, finish: Finish, flat = 1): void {
    const rows = Array.from({ length: 13 }, (_, i) =>
      Array.from({ length: 9 }, (_, j): Point => {
        const around = (i / 12) * Math.PI * 2;
        const up = (j / 8 - 0.5) * Math.PI;
        return [x + Math.cos(around) * Math.cos(up) * radius, y + Math.sin(up) * radius * flat, z - Math.sin(around) * Math.cos(up) * radius];
      }),
    );
    this.surface(rows, finish);
  }

  /** Bars of a guard rail along a path of deck points. */
  rail(path: readonly Point[], height: number, finish: Finish): void {
    path.forEach((p, i) => {
      this.tube(p, [p[0], p[1] + height, p[2]], 0.045, 0.045, finish, 3);
      const next = path[i + 1];
      if (next) for (const share of [0.55, 1]) {
        this.tube([p[0], p[1] + height * share, p[2]], [next[0], next[1] + height * share, next[2]], 0.035, 0.035, finish, 3);
      }
    });
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    const position = new Float32Array(this.position);
    const normal = new Float32Array(this.normal);
    const count = position.length / 3;
    const shade = bakeShade(position, normal);
    const paint = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      paint.set([this.colour[i * 3]!, this.colour[i * 3 + 1]!, this.colour[i * 3 + 2]!, this.kind[i]!], i * 4);
    }
    geometry.setAttribute('position', new BufferAttribute(position, 3));
    geometry.setAttribute('normal', new BufferAttribute(normal, 3));
    geometry.setAttribute('paint', new BufferAttribute(paint, 4));
    geometry.setAttribute('shade', new BufferAttribute(shade, 1));
    return geometry;
  }
}

const CELL = 0.7;
const REACH = 15;

/**
 * Share of the sky each corner can see. The mesh is poured into a coarse 3D grid and rays are
 * walked through it, so walls darken the decks beside them and overhangs cast soft shade.
 */
function bakeShade(position: Float32Array, normal: Float32Array): Float32Array {
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < position.length; i++) {
    low[i % 3] = Math.min(low[i % 3]!, position[i]!);
    high[i % 3] = Math.max(high[i % 3]!, position[i]!);
  }
  const [nx, ny, nz] = low.map((edge, axis) => Math.ceil((high[axis]! - edge) / CELL) + 1) as [number, number, number];
  const solid = new Uint8Array(nx * ny * nz);
  const cellAt = (x: number, y: number, z: number): number => {
    const i = Math.floor((x - low[0]!) / CELL);
    const j = Math.floor((y - low[1]!) / CELL);
    const k = Math.floor((z - low[2]!) / CELL);
    return i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz ? -1 : i + nx * (j + ny * k);
  };
  for (let t = 0; t < position.length; t += 9) {
    const p = position.subarray(t, t + 9);
    const reach = Math.max(
      Math.hypot(p[3]! - p[0]!, p[4]! - p[1]!, p[5]! - p[2]!), Math.hypot(p[6]! - p[0]!, p[7]! - p[1]!, p[8]! - p[2]!),
    );
    // Rails and wires are too thin to shade anything.
    const area = Math.hypot(
      (p[4]! - p[1]!) * (p[8]! - p[2]!) - (p[5]! - p[2]!) * (p[7]! - p[1]!),
      (p[5]! - p[2]!) * (p[6]! - p[0]!) - (p[3]! - p[0]!) * (p[8]! - p[2]!),
      (p[3]! - p[0]!) * (p[7]! - p[1]!) - (p[4]! - p[1]!) * (p[6]! - p[0]!),
    );
    if (area / Math.max(reach, 1e-6) < 0.15) continue;
    const steps = Math.ceil(reach / (CELL * 0.6));
    for (let i = 0; i <= steps; i++) for (let j = 0; j <= steps - i; j++) {
      const a = i / Math.max(steps, 1);
      const b = j / Math.max(steps, 1);
      const cell = cellAt(
        p[0]! + (p[3]! - p[0]!) * a + (p[6]! - p[0]!) * b,
        p[1]! + (p[4]! - p[1]!) * a + (p[7]! - p[1]!) * b,
        p[2]! + (p[5]! - p[2]!) * a + (p[8]! - p[2]!) * b,
      );
      if (cell >= 0) solid[cell] = 1;
    }
  }

  // Directions spread evenly over a sphere; each corner uses the half above its surface.
  const directions = Array.from({ length: 40 }, (_, i) => {
    const y = 1 - (2 * i + 1) / 40;
    const r = Math.sqrt(1 - y * y);
    return [Math.cos(i * 2.39996) * r, y, Math.sin(i * 2.39996) * r] as const;
  });
  const known = new Map<string, number>();
  const shade = new Float32Array(position.length / 3);
  for (let i = 0; i < shade.length; i++) {
    const [x, y, z] = position.subarray(i * 3, i * 3 + 3) as unknown as [number, number, number];
    const [a, b, c] = normal.subarray(i * 3, i * 3 + 3) as unknown as [number, number, number];
    const key = `${x.toFixed(1)},${y.toFixed(1)},${z.toFixed(1)},${a.toFixed(1)},${b.toFixed(1)},${c.toFixed(1)}`;
    let value = known.get(key);
    if (value === undefined) {
      let seen = 0;
      let total = 0;
      for (const [dx, dy, dz] of directions) {
        const facing = dx * a + dy * b + dz * c;
        if (facing <= 0.08) continue;
        // Light comes mostly from above.
        const weight = facing * (0.55 + 0.45 * dy);
        total += weight;
        let open = 1;
        for (let step = 2; step < REACH; step++) {
          const far = step * CELL;
          const cell = cellAt(x + a * 0.5 + dx * far, y + b * 0.5 + dy * far, z + c * 0.5 + dz * far);
          if (cell >= 0 && solid[cell]) {
            open = (step / REACH) ** 1.5;
            break;
          }
        }
        seen += weight * open;
      }
      value = total > 0 ? seen / total : 1;
      known.set(key, value);
    }
    shade[i] = value;
  }
  return shade;
}
