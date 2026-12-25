import {
  BufferAttribute, DoubleSide, GLSL3, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial, Vector2, Vector3,
} from 'three';
import { createRng } from '@/engine/rng';
import { ATMOSPHERE, COMMON, type Atmosphere } from './atmosphere';

const vertexShader = /* glsl */ `
  in vec4 seed;
  uniform vec3 uFallen;   // metres the rain has moved so far
  uniform vec3 uVelocity; // metres per second
  uniform vec2 uScreen;
  uniform float uFocal;
  out float vAcross;
  out float vAlong;
  out float vCover;
  out vec3 vLight;
  ${COMMON}
  ${ATMOSPHERE}
  void main() {
    // Three nested boxes of drops around the viewer: near ones are few and large, far ones many and faint.
    int layer = int(seed.w * 2.999);
    vec3 box = layer == 0 ? vec3(12.0, 8.0, 9.0) : layer == 1 ? vec3(28.0, 18.0, 20.0) : vec3(62.0, 38.0, 42.0);
    float near = layer == 0 ? 1.6 : layer == 1 ? 9.0 : 26.0;
    vec3 p = fract(seed.xyz + uFallen / box) * box;
    p = cameraPosition + vec3(p.x - box.x * 0.5, p.y - box.y * 0.5, -near - p.z);
    float keep = step(fract(seed.w * 91.7), uRain) * smoothstep(0.0, 0.15, uRain);

    // A drop smears over the time the shutter is open.
    vec3 drift = uVelocity * (1.0 + 0.12 * (fract(seed.w * 53.1) - 0.5));
    drift.x += 2.4 * (fract(seed.w * 211.7) - 0.5);
    vec3 q = p - drift * 0.012;
    vec4 a = projectionMatrix * viewMatrix * vec4(q, 1.0), b = projectionMatrix * viewMatrix * vec4(p, 1.0);
    vec2 line = (b.xy / b.w - a.xy / a.w) * uScreen;
    vec2 along = length(line) > 1e-4 ? normalize(line) : vec2(0.0, 1.0);
    float size = (0.0016 + 0.0016 * fract(seed.w * 37.3)) * uFocal / max(-(viewMatrix * vec4(p, 1.0)).z, 0.5);
    float width = max(size, 1.1);
    gl_Position = mix(a, b, position.y);
    gl_Position.xy += vec2(-along.y, along.x) * position.x * width * 2.0 / uScreen * gl_Position.w * keep;
    if (keep <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vAcross = position.x;
    vAlong = position.y;
    // Thinner than a pixel: keep the pixel and lower its strength.
    vCover = keep * size / width * (layer == 0 ? 0.2 : layer == 1 ? 0.42 : 0.6);
    // Each drop is a tiny lens that gathers light from the whole sky.
    vLight = uAmbient * 1.35 + hazeLight(normalize(p - cameraPosition)) * 0.7 + FLASH * uFlash.w * 0.35;
  }
`;
const fragmentShader = /* glsl */ `
  in float vAcross;
  in float vAlong;
  in float vCover;
  in vec3 vLight;
  out vec4 result;
  void main() {
    float across = 1.0 - vAcross * vAcross;
    float shape = across * across * smoothstep(0.0, 0.45, vAlong) * smoothstep(1.0, 0.65, vAlong);
    float cover = shape * vCover;
    result = vec4(vLight * cover, cover);
  }
`;

/** Streaks of falling rain close to the viewer. Farther rain is part of the air itself. */
export class Rain {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  readonly own = {
    uFallen: { value: new Vector3() }, uVelocity: { value: new Vector3() },
    uScreen: { value: new Vector2(1, 1) }, uFocal: { value: 1000 },
  };

  constructor(air: Atmosphere, drops: number) {
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const rng = createRng(4021);
    geometry.setAttribute('seed', new InstancedBufferAttribute(Float32Array.from({ length: drops * 4 }, () => rng()), 4));
    geometry.instanceCount = drops;
    const material = new ShaderMaterial({
      glslVersion: GLSL3, vertexShader, fragmentShader, uniforms: { ...air, ...this.own },
      transparent: true, premultipliedAlpha: true, depthWrite: false, depthTest: false, side: DoubleSide,
    });
    this.mesh = new Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 30;
  }

  /** `wind` is in metres per second along the scene's x and z. */
  update(dt: number, rain: number, wind: { x: number; z: number }): void {
    this.mesh.visible = rain > 0.01;
    const { uVelocity, uFallen } = this.own;
    uVelocity.value.set(wind.x, -9.2, wind.z);
    uFallen.value.addScaledVector(uVelocity.value, dt);
    // Kept small, or the numbers lose precision after hours; each box divides this span exactly.
    uFallen.value.set(uFallen.value.x % (12 * 28 * 62), uFallen.value.y % (8 * 18 * 38), uFallen.value.z % (9 * 20 * 42));
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
