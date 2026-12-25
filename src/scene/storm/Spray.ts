import {
  BufferAttribute, DoubleSide, DynamicDrawUsage, GLSL3, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial,
  type IUniform, type Texture,
} from 'three';
import { createRng } from '@/engine/rng';
import { ATMOSPHERE, COMMON, type Atmosphere } from './atmosphere';
import type { Uniforms } from './pass';
import type { Berth } from './shipMotion';
import { WIND, type WaveField } from './waves';

const CORNERS = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]);

function quads(count: number): InstancedBufferGeometry {
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(CORNERS, 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.instanceCount = count;
  return geometry;
}

/** A puff is small and soft, so its light is worked out once per corner instead of once per pixel. */
const SPRAY_LIGHT = /* glsl */ `
  vec3 sprayLight(vec3 world) {
    vec3 v = normalize(cameraPosition - world);
    vec3 light = skyDome(vec3(0.0, 0.8, 0.2)) * 1.15 + FLASH * flashOn(world, vec3(0.0, 1.0, 0.0)) * 0.7
               + uSunTint * (0.10 + 0.5 * pow(max(dot(uSunDir, -v), 0.0), 6.0));
    return throughAir(vec3(0.80, 0.85, 0.87) * light, world);
  }
`;

/** Water dust: grainy like flung droplets when young, soft like mist when old. Lit by sky, flash and sun. */
const sprayFragment = /* glsl */ `
  in vec2 vCorner;
  in vec3 vLook; // strength, age 0..1, seed
  in vec3 vLight;
  out vec4 result;
  uniform sampler2D uFoam;
  void main() {
    float r = length(vCorner);
    if (r > 1.0) discard;
    float turn = vLook.z * 40.0;
    vec2 at = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * vCorner * (0.13 + 0.07 * fract(vLook.z * 7.0)) + vec2(vLook.z * 13.7, vLook.z * 29.3);
    vec4 grain = texture(uFoam, at);
    float body = 1.0 - smoothstep(0.1, 1.0, r);
    float torn = smoothstep(0.5, 1.2, body + (grain.g - 0.45) * mix(1.9, 0.7, vLook.y) + (grain.r - 0.3) * 0.7);
    float cover = torn * vLook.x;
    result = vec4(vLight * cover, cover);
  }
`;

const bowVertex = /* glsl */ `
  in vec4 place; // centre in metres, radius
  in vec4 look;  // strength, age, seed, direction of flight on screen
  out vec2 vCorner;
  out vec3 vLook;
  out vec3 vLight;
  ${COMMON}
  ${ATMOSPHERE}
  ${SPRAY_LIGHT}
  void main() {
    // Water in flight is drawn out along its path; once it slows it billows into round mist.
    float stretch = mix(2.3, 1.1, smoothstep(0.0, 0.6, look.y));
    vec2 c = position.xy;
    vec2 q = mat2(cos(look.w), sin(look.w), -sin(look.w), cos(look.w)) * (c * vec2(stretch, 1.0 / sqrt(stretch)));
    vec4 view = viewMatrix * vec4(place.xyz, 1.0);
    view.xy += q * place.w;
    vCorner = c;
    vLook = look.xyz;
    vLight = sprayLight(place.xyz + vec3(0.0, q.y * place.w, 0.0));
    // Spent drops collapse to a point outside the picture.
    gl_Position = look.x > 0.0 ? projectionMatrix * view : vec4(2.0, 2.0, 2.0, 1.0);
  }
`;

const DROPS = 420;
/** place xyz, velocity xyz, age, life, size, growth, seed, strength */
const FIELDS = 12;

/** White water flung up by the bow. The harder the hull drives into a wave, the higher it flies. */
export class BowSpray {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly drops = new Float32Array(DROPS * FIELDS);
  private readonly place: InstancedBufferAttribute;
  private readonly look: InstancedBufferAttribute;
  private readonly rng = createRng(90210);
  private next = 0;
  private due = 0;

  constructor(air: Atmosphere, foam: IUniform<Texture | null>) {
    const geometry = quads(DROPS);
    const attribute = (name: string) => {
      const made = new InstancedBufferAttribute(new Float32Array(DROPS * 4), 4);
      made.setUsage(DynamicDrawUsage);
      geometry.setAttribute(name, made);
      return made;
    };
    this.place = attribute('place');
    this.look = attribute('look');
    const material = new ShaderMaterial({
      glslVersion: GLSL3, vertexShader: bowVertex, fragmentShader: sprayFragment, uniforms: { ...air, uFoam: foam },
      transparent: true, premultipliedAlpha: true, depthWrite: false, side: DoubleSide,
    });
    this.mesh = new Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 18;
    this.clear();
  }

  clear(): void {
    this.drops.fill(0);
    for (let i = 0; i < DROPS; i++) this.drops[i * FIELDS + 6] = 9;
  }

  /** `slam` is the speed in m/s at which the bow drives down into the water; `wind` is relative to the ship. */
  update(dt: number, field: WaveField, berth: Berth, slam: number, wind: { x: number; z: number }): void {
    const { drops, rng } = this;
    const bow = { x: Math.cos(berth.heading), z: -Math.sin(berth.heading) };
    const starboard = { x: Math.sin(berth.heading), z: Math.cos(berth.heading) };
    const blow = Math.hypot(wind.x, wind.z) / 20;
    this.due += dt * (150 + 40 * blow) * Math.max(0, slam - 0.9);
    const born = Math.min(28, Math.floor(this.due));
    this.due -= Math.floor(this.due);
    const height = born > 0 ? field.sample(berth.x + bow.x * 42, berth.z + bow.z * 42).height : 0;
    for (let i = 0; i < born; i++) {
      const at = this.next * FIELDS;
      this.next = (this.next + 1) % DROPS;
      const side = rng() < 0.5 ? -1 : 1;
      const back = rng() ** 1.6 * 24;
      const along = 45.5 - back;
      const beam = 6.7 * (1 - Math.min(1, Math.max(0, (along - 4) / 43)) ** 2.3) + 0.4;
      const force = Math.max(0, slam) * (1 - (back / 24) * 0.65);
      const out = 1.6 + force * (0.5 + rng() * 1.1);
      const up = 1.2 + force * (0.75 + rng() * 1.35);
      const slip = 2 + rng() * 2;
      drops.set([
        berth.x + bow.x * along + starboard.x * side * beam, height + rng() * 0.8, berth.z + bow.z * along + starboard.z * side * beam,
        starboard.x * side * out - bow.x * slip, up, starboard.z * side * out - bow.z * slip,
        0, 1 + rng() * 0.8 + force * 0.13, 0.5 + rng() * 0.5 + force * 0.06, 1 + rng() * 1.1 + force * 0.14, rng(),
        Math.min(0.85, 0.06 + force * 0.17),
      ], at);
    }

    for (let i = 0; i < DROPS; i++) {
      const at = i * FIELDS;
      const age = (drops[at + 6]! += dt);
      const life = drops[at + 7]!;
      if (age >= life) {
        this.place.setW(i, 0);
        this.look.setX(i, 0);
        continue;
      }
      // Heavy water falls first; the finer it gets, the more the wind owns it.
      const share = age / life;
      const drag = (0.5 + 1.9 * share) * dt;
      drops[at + 3] = drops[at + 3]! + (wind.x - drops[at + 3]!) * drag;
      drops[at + 4] = drops[at + 4]! - drops[at + 4]! * drag - 9.81 * (1 - 0.45 * share) * dt;
      drops[at + 5] = drops[at + 5]! + (wind.z - drops[at + 5]!) * drag;
      for (let k = 0; k < 3; k++) drops[at + k] = drops[at + k]! + drops[at + 3 + k]! * dt;
      const size = drops[at + 8]! + drops[at + 9]! * age;
      this.place.setXYZW(i, drops[at]!, drops[at + 1]!, drops[at + 2]!, size);
      const fade = Math.min(1, age / 0.09) * (1 - share) ** 1.3;
      this.look.setXYZW(i, drops[at + 11]! * fade, share, drops[at + 10]!, Math.atan2(drops[at + 4]!, drops[at + 3]!));
    }
    this.place.needsUpdate = true;
    this.look.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

const crestVertex = /* glsl */ `
  in vec4 seed;
  uniform sampler2D uMove[3];
  uniform sampler2D uSurface[3];
  uniform float uPatch[3];
  uniform vec2 uShift[3];
  uniform float uFan;
  out vec2 vCorner;
  out vec3 vLook;
  out vec3 vLight;
  ${COMMON}
  ${ATMOSPHERE}
  ${SPRAY_LIGHT}
  void main() {
    // Each puff tries a few places on the water and settles on the crest that is breaking hardest.
    float beat = uTime / (0.7 + 0.5 * seed.z) + seed.w * 31.0;
    float round_ = floor(beat), age = fract(beat);
    vec2 best = vec2(0.0);
    float fold = 9.0;
    for (int i = 0; i < 4; i++) {
      vec2 pick = fract(seed.xy + vec2(0.754877, 0.569840) * (round_ * 4.0 + float(i)) + seed.zw * float(i) * 0.31);
      float r = 42.0 * pow(13.0, pick.x), a = (pick.y * 2.0 - 1.0) * uFan;
      vec2 rest = r * vec2(sin(a), -cos(a));
      float f = min(textureLod(uSurface[0], rest * uPatch[0] + uShift[0], 1.0).a,
                    textureLod(uSurface[1], rest * uPatch[1] + uShift[1], 2.0).a + 0.12);
      if (f < fold) { fold = f; best = rest; }
    }
    float torn = smoothstep(0.74, 0.42, fold) * smoothstep(0.35, 0.95, uWind);
    vec3 at = vec3(best.x, 0.0, best.y) + textureLod(uMove[0], best * uPatch[0] + uShift[0], 1.0).xyz
            + textureLod(uMove[1], best * uPatch[1] + uShift[1], 1.0).xyz;
    vec2 blow = vec2(${WIND.x.toFixed(4)}, ${WIND.z.toFixed(4)}) * uWind;
    at += vec3(blow.x, 0.0, blow.y) * age * (6.0 + 6.0 * seed.x);
    at.y += 0.3 + 2.6 * age * (1.0 - 0.55 * age) * (0.5 + seed.y);
    float size = (1.2 + 2.6 * age) * (0.7 + 0.8 * seed.z);
    float turn = seed.x * 6.2832;
    vec2 q = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * position.xy;
    vec4 view = viewMatrix * vec4(at, 1.0);
    // Drawn out along the wind.
    view.xy += q * size * vec2(1.7, 0.75);
    float near = smoothstep(24.0, 60.0, -view.z);
    vCorner = position.xy;
    vLook = vec3(0.24 * torn * near * sin(3.14159 * sqrt(age)), 0.1 + 0.7 * age, seed.x);
    if (torn * near > 0.01) {
      // Thin and thick puffs, brighter on top: together they keep the shape of torn water.
      vLight = sprayLight(at + vec3(0.0, q.y * size, 0.0)) * (0.72 + 0.4 * seed.w + 0.22 * q.y);
      gl_Position = projectionMatrix * view;
    } else {
      vLight = vec3(0.0);
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    }
  }
`;

/** Spindrift: spray the wind tears off breaking crests. It lives on the GPU, beside the waves it reads. */
export class Spindrift {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;

  constructor(air: Atmosphere, waves: Uniforms, foam: IUniform<Texture | null>, fan: IUniform<number>, count: number) {
    const geometry = quads(count);
    const rng = createRng(513);
    geometry.setAttribute('seed', new InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, () => rng()), 4));
    const material = new ShaderMaterial({
      glslVersion: GLSL3, vertexShader: crestVertex, fragmentShader: sprayFragment,
      uniforms: { ...air, ...waves, uFoam: foam, uFan: fan },
      transparent: true, premultipliedAlpha: true, depthWrite: false, side: DoubleSide,
    });
    this.mesh = new Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 17;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
