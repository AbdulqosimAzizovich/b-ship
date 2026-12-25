import {
  BufferAttribute, DoubleSide, DynamicDrawUsage, GLSL3, InstancedBufferAttribute, InstancedBufferGeometry, Matrix4, Mesh,
  ShaderMaterial, Vector3, type IUniform,
} from 'three';
import { createRng } from '@/engine/rng';
import { ATMOSPHERE, COMMON, type Atmosphere } from './atmosphere';

const vertexShader = /* glsl */ `
  in vec4 place; // centre in metres, radius
  in vec4 look;  // strength, age 0..1, seed, 1 for flame and 0 for smoke
  out vec2 vCorner;
  out vec4 vLook;
  out vec3 vLight;
  ${COMMON}
  ${ATMOSPHERE}
  void main() {
    float turn = look.w > 0.5 ? (look.z - 0.5) * 0.9 : look.z * 6.2832 + look.y * 1.4;
    vec2 q = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * position.xy;
    vec4 view = viewMatrix * vec4(place.xyz, 1.0);
    view.xy += q * place.w * (look.w > 0.5 ? vec2(0.8, 1.25) : vec2(1.0));
    vCorner = position.xy;
    vLook = look;
    vec3 at = place.xyz + vec3(0.0, q.y * place.w, 0.0);
    // Smoke is dark, lit a little from above, and glows from below while it is young.
    vLight = skyDome(vec3(0.0, 0.5 + 0.5 * q.y, 0.3)) * 0.13 + FLASH * flashOn(at, vec3(0.0, 1.0, 0.0)) * 0.10
           + vec3(1.0, 0.34, 0.08) * 0.9 * exp(-look.y * 11.0) * (0.6 - 0.4 * q.y);
    vLight = throughAir(vLight, at);
    gl_Position = look.x > 0.0 ? projectionMatrix * view : vec4(2.0, 2.0, 2.0, 1.0);
  }
`;
const fragmentShader = /* glsl */ `
  in vec2 vCorner;
  in vec4 vLook;
  in vec3 vLight;
  out vec4 result;
  uniform highp sampler3D uNoise;
  void main() {
    float r = length(vCorner);
    if (r > 1.0) discard;
    bool flame = vLook.w > 0.5;
    float body = 1.0 - smoothstep(0.0, 1.0, r);
    // Whatever the noise adds, a puff must be gone before its edge.
    float rim = smoothstep(1.0, 0.5, r);
    vec4 n = texture(uNoise, vec3(vCorner * (flame ? 0.10 : 0.13) + vLook.z * vec2(3.7, 8.1) - vec2(0.0, flame ? vLook.y * 0.35 : 0.0), vLook.z * 5.3 + vLook.y * 0.16));
    if (flame) {
      float heat = body * 1.5 + (n.r - 0.62) * 2.4 - vLook.y * 0.9;
      float glow = smoothstep(0.1, 0.9, heat) * rim * vLook.x;
      vec3 colour = mix(vec3(0.75, 0.07, 0.01), vec3(1.0, 0.36, 0.05), smoothstep(0.1, 0.7, heat));
      colour = mix(colour, vec3(1.0, 0.78, 0.36), smoothstep(0.7, 1.35, heat));
      result = vec4(colour * glow * (1.2 + 5.0 * smoothstep(0.4, 1.4, heat)), glow * 0.35);
    } else {
      float fine = texture(uNoise, vec3(vCorner * 0.37 + vLook.z * vec2(9.1, 2.3), vLook.z * 3.1 + vLook.y * 0.3)).r;
      float cover = smoothstep(0.1, 0.75, body + (n.r - 0.62) * 1.5 + (fine - 0.62) * 0.9) * rim * vLook.x;
      result = vec4(vLight * (0.55 + 0.9 * n.g) * cover, cover);
    }
  }
`;

const POOL = 300;
/** place xyz, velocity xyz, age, life, size, growth, seed, flame */
const FIELDS = 12;

/** Flames and wind-blown smoke from fires on a ship. Sources are given in the ship's own metres. */
export class Fire {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly bits = new Float32Array(POOL * FIELDS);
  private readonly place: InstancedBufferAttribute;
  private readonly look: InstancedBufferAttribute;
  private readonly rng = createRng(6112);
  private readonly from = new Vector3();
  private next = 0;
  private due = 0;

  constructor(air: Atmosphere, noise: IUniform, private readonly sources: readonly (readonly [number, number, number])[], private readonly scale = 1) {
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.instanceCount = POOL;
    const attribute = (name: string) => {
      const made = new InstancedBufferAttribute(new Float32Array(POOL * 4), 4);
      made.setUsage(DynamicDrawUsage);
      geometry.setAttribute(name, made);
      return made;
    };
    this.place = attribute('place');
    this.look = attribute('look');
    this.mesh = new Mesh(geometry, new ShaderMaterial({
      glslVersion: GLSL3, vertexShader, fragmentShader, uniforms: { ...air, uNoise: noise },
      transparent: true, premultipliedAlpha: true, depthWrite: false, side: DoubleSide,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 17;
    this.clear();
  }

  clear(): void {
    this.bits.fill(0);
    for (let i = 0; i < POOL; i++) this.bits[i * FIELDS + 6] = 99;
  }

  update(dt: number, ship: Matrix4, wind: { x: number; z: number }): void {
    const { bits, rng, scale } = this;
    this.due += dt * 78;
    for (; this.due >= 1; this.due--) {
      const at = this.next * FIELDS;
      this.next = (this.next + 1) % POOL;
      const source = this.sources[Math.floor(rng() * this.sources.length)]!;
      const flame = rng() < 0.6;
      this.from.set(source[0] + (rng() - 0.5) * 5, source[1] + rng() * 0.8, source[2] + (rng() - 0.5) * 3.4).applyMatrix4(ship);
      bits.set([
        this.from.x, this.from.y, this.from.z,
        (rng() - 0.5) * 2.4, (flame ? 5 : 6.5) + rng() * 3, (rng() - 0.5) * 2.4,
        0, flame ? 0.45 + rng() * 0.5 : 4.5 + rng() * 3.5, (flame ? 1.5 + rng() * 1.6 : 1.8 + rng() * 1.2) * scale, (flame ? 0.6 : 2.1 + rng() * 1.2) * scale,
        rng(), flame ? 1 : 0,
      ], at);
    }
    for (let i = 0; i < POOL; i++) {
      const at = i * FIELDS;
      const age = (bits[at + 6]! += dt);
      const life = bits[at + 7]!;
      if (age >= life) {
        this.look.setX(i, 0);
        continue;
      }
      const flame = bits[at + 11]! > 0.5;
      const share = age / life;
      // Heat lifts it; the wind bends it over within a second or two.
      const drag = (flame ? 1.3 : 0.55 + share) * dt;
      bits[at + 3] = bits[at + 3]! + (wind.x * 0.75 - bits[at + 3]!) * drag;
      bits[at + 4] = bits[at + 4]! + ((flame ? 6 : 1.6) - bits[at + 4]!) * drag * 0.6;
      bits[at + 5] = bits[at + 5]! + (wind.z * 0.75 - bits[at + 5]!) * drag;
      for (let k = 0; k < 3; k++) bits[at + k] = bits[at + k]! + bits[at + 3 + k]! * dt;
      this.place.setXYZW(i, bits[at]!, bits[at + 1]!, bits[at + 2]!, bits[at + 8]! + bits[at + 9]! * age);
      const fade = flame ? Math.min(1, share * 6) * (1 - share) : Math.min(1, share * 9) * (1 - share) ** 1.4 * 0.72;
      this.look.setXYZW(i, fade, share, bits[at + 10]!, flame ? 1 : 0);
    }
    this.place.needsUpdate = true;
    this.look.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

/** Uneven brightness of a large fire, around 1. */
export const flicker = (time: number): number =>
  0.86 + 0.1 * Math.sin(time * 9.1) + 0.08 * Math.sin(time * 17.3 + 2) + 0.06 * Math.sin(time * 31.7 + 4);
