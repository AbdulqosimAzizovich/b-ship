import {
  BufferAttribute, CustomBlending, DoubleSide, DynamicDrawUsage, GLSL3, InstancedBufferAttribute, InstancedBufferGeometry,
  MaxEquation, Mesh, ShaderMaterial, Vector2, Vector3,
} from 'three';
import { createRng, type Rng } from '@/engine/rng';
import type { Strike } from '@/weather/weather';
import { ATMOSPHERE, COMMON, type Atmosphere } from './atmosphere';

/** Height at which channels leave the cloud, in metres. */
export const CLOUD_BASE = 640;
const CAPACITY = 720;
/** Numbers per piece of channel: start, end, start and end width, order of branching, distance along the bolt. */
const SIZE = 10;

/** Splits a line again and again, pushing each new middle aside: the crooked path of a spark. */
function crookedPath(from: Vector3, to: Vector3, splits: number, wander: number, rng: Rng): Vector3[] {
  let path = [from, to];
  let reach = from.distanceTo(to) * wander;
  for (let i = 0; i < splits; i++) {
    path = path.flatMap((point, j) => {
      const next = path[j + 1];
      if (!next) return [point];
      const middle = point.clone().lerp(next, 0.35 + rng() * 0.3);
      middle.x += (rng() - 0.5) * 2 * reach;
      middle.y += (rng() - 0.5) * 0.7 * reach;
      middle.z += (rng() - 0.5) * 2 * reach;
      return [point, middle];
    });
    reach *= 0.56;
  }
  return path;
}

/** Writes the channel of one strike into `out` and returns the number of pieces. */
export function traceBolt(seed: number, foot: Vector3, out: Float32Array): number {
  const rng = createRng(seed);
  let count = 0;
  const write = (path: Vector3[], width: number, order: number, begin: number, length: number) => {
    for (let i = 0; i < path.length - 1 && count < CAPACITY; i++, count++) {
      const [a, b] = [path[i]!, path[i + 1]!];
      // Branches thin out towards their tips; the trunk keeps its strength down to the sea.
      const thin = (step: number) => width * (order === 0 ? 1 : 1 - 0.85 * (step / (path.length - 1)));
      out.set([a.x, a.y, a.z, b.x, b.y, b.z, thin(i), thin(i + 1), order, begin + (length * i) / (path.length - 1)], count * SIZE);
    }
  };

  const top = foot.clone().add(new Vector3((rng() - 0.5) * 420, CLOUD_BASE + 160, (rng() - 0.5) * 260));
  const trunk = crookedPath(top, foot, 7, 0.085, rng);
  write(trunk, 1, 0, 0, 1);

  const fork = (path: Vector3[], from: number, to: number, scale: number, order: number, begin: number) => {
    const at = Math.floor((from + rng() * (to - from)) * (path.length - 2)) + 1;
    const root = path[at]!;
    const heading = path[Math.min(path.length - 1, at + 3)]!.clone().sub(root).normalize();
    const side = rng() < 0.5 ? -1 : 1;
    heading.x += side * (0.55 + rng() * 0.75);
    heading.z += (rng() - 0.5) * 0.9;
    heading.y -= 0.25;
    const length = scale * (0.4 + rng() * 0.6);
    const tip = root.clone().addScaledVector(heading.normalize(), length);
    tip.y = Math.max(tip.y, 30);
    const branch = crookedPath(root, tip, order === 1 ? 5 : 4, 0.11, rng);
    const start = begin + (order === 1 ? at / path.length : 0.12);
    write(branch, order === 1 ? 0.55 : 0.32, order, start, 0.4);
    return { branch, start };
  };
  const forks = 5 + Math.floor(rng() * 4);
  for (let i = 0; i < forks; i++) {
    const { branch, start } = fork(trunk, 0.08, 0.78, 330, 1, 0);
    if (rng() < 0.7) fork(branch, 0.2, 0.7, 120, 2, start);
  }
  return count;
}

const vertexShader = /* glsl */ `
  in vec3 from;
  in vec3 to;
  in vec4 look; // widths at both ends, order of branching, distance along the bolt
  uniform vec2 uScreen;
  uniform float uThick;
  out float vAcross;
  out vec3 vLook;
  out vec3 vAt;
  void main() {
    vec4 a = projectionMatrix * viewMatrix * vec4(from, 1.0);
    vec4 b = projectionMatrix * viewMatrix * vec4(to, 1.0);
    vec2 line = (b.xy / b.w - a.xy / a.w) * uScreen;
    vec2 along = length(line) > 1e-4 ? normalize(line) : vec2(0.0, 1.0);
    float width = max(uThick * mix(look.x, look.y, position.y), 0.9);
    gl_Position = mix(a, b, position.y);
    // Pieces overlap a little, which hides the joints.
    vec2 pixels = vec2(-along.y, along.x) * position.x * width * 1.6 + along * (position.y - 0.5) * width;
    gl_Position.xy += pixels * 2.0 / uScreen * gl_Position.w;
    vAcross = position.x * 1.6;
    vLook = vec3(look.z, look.w, mix(look.x, look.y, position.y));
    vAt = mix(from, to, position.y);
  }
`;
const fragmentShader = /* glsl */ `
  in float vAcross;
  in vec3 vLook;
  in vec3 vAt;
  out vec4 result;
  uniform vec3 uGlow; // trunk, branches, and how far the leader has come
  ${COMMON}
  ${ATMOSPHERE}
  void main() {
    if (vLook.y > uGlow.z) discard;
    // A branch fades towards its tip as its current drains away.
    float power = vLook.x < 0.5 ? uGlow.x : uGlow.y * vLook.z * vLook.z * 2.2;
    float far = length(vAt - cameraPosition);
    // The channel begins inside the cloud and is seen through rain.
    power *= exp(-far * uFog * 0.5) * smoothstep(${(CLOUD_BASE + 150).toFixed(1)}, ${(CLOUD_BASE - 120).toFixed(1)}, vAt.y);
    vec3 hue = mix(vec3(1.0, 0.62, 0.72), vec3(0.74, 0.84, 1.0), sat(power * 0.5));
    result = vec4(hue * power * exp(-vAcross * vAcross * 2.2), 0.0);
  }
`;

/** Visible lightning channels: one trunk with branches per strike, drawn as thin glowing ribbons. */
export class Lightning {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  readonly own = { uScreen: { value: new Vector2(1, 1) }, uThick: { value: 2 }, uGlow: { value: new Vector3() } };
  private readonly data = new Float32Array(CAPACITY * SIZE);
  private readonly places: readonly InstancedBufferAttribute[];
  private seed = -1;

  constructor(air: Atmosphere) {
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const attribute = (name: string, size: number) => {
      const made = new InstancedBufferAttribute(new Float32Array(CAPACITY * size), size);
      made.setUsage(DynamicDrawUsage);
      geometry.setAttribute(name, made);
      return made;
    };
    this.places = [attribute('from', 3), attribute('to', 3), attribute('look', 4)];
    const material = new ShaderMaterial({
      glslVersion: GLSL3, vertexShader, fragmentShader, uniforms: { ...air, ...this.own },
      // The brighter value wins, so crossing pieces do not pile up into beads.
      blending: CustomBlending, blendEquation: MaxEquation, transparent: true, depthWrite: false, side: DoubleSide,
    });
    this.mesh = new Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 15;
    this.mesh.visible = false;
  }

  /** Shows a strike at a given age in seconds; a negative age is the faint leader feeling its way down. */
  show(strike: Strike | undefined, foot: Vector3, age: number, height: number): void {
    const { uGlow, uThick } = this.own;
    this.mesh.visible = strike?.kind === 'bolt' && age < 0.75;
    if (!strike || !this.mesh.visible) return;
    if (strike.seed !== this.seed) {
      this.seed = strike.seed;
      this.mesh.geometry.instanceCount = traceBolt(strike.seed, foot, this.data);
      this.places.forEach((place, i) => {
        const offset = [0, 3, 6][i]!;
        for (let piece = 0; piece < CAPACITY; piece++) {
          for (let k = 0; k < place.itemSize; k++) place.array[piece * place.itemSize + k] = this.data[piece * SIZE + offset + k]!;
        }
        place.needsUpdate = true;
      });
    }
    const beat = (start: number, power: number, decay: number) => (age < start ? 0 : power * Math.exp(-(age - start) / decay));
    const first = beat(0, 1, 0.07);
    // Later strokes run down the trunk alone; the channel then cools to a dull pink.
    const trunk = age < 0 ? 0.045 : Math.max(first, beat(0.2, 0.85, 0.09)) + beat(0, 0.035, 0.3);
    const branches = age < 0 ? 0.04 : first + beat(0, 0.012, 0.2);
    uGlow.value.set(trunk * 42 * strike.power, branches * 42 * strike.power, age < 0 ? 1 + age / LEADER : 9);
    uThick.value = (Math.min(2.1, 0.6 + 1150 / strike.distance) * height) / 900;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

/** Seconds the leader needs to reach the sea before the bright stroke. */
export const LEADER = 0.075;
