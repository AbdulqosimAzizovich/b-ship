import {
  ClampToEdgeWrapping, ConstantAlphaFactor, CustomBlending, HalfFloatType, LinearFilter, LinearMipmapLinearFilter,
  OneMinusConstantAlphaFactor, RGBAFormat, RepeatWrapping, WebGL3DRenderTarget, WebGLRenderTarget, type WebGLRenderer,
} from 'three';
import { COMMON, type Atmosphere } from './atmosphere';
import { Pass } from './pass';

/** Tiling cloud noise: billowing Perlin-Worley shapes in red, finer cells in the other channels. */
const noiseShader = /* glsl */ `
  in vec2 vUv;
  out vec4 result;
  uniform float uSlice;

  vec3 hash3(vec3 p) {
    uvec3 q = uvec3(ivec3(p)) * uvec3(1597334673u, 3812015801u, 2798796415u);
    q = (q.x ^ q.y ^ q.z) * uvec3(1597334673u, 3812015801u, 2798796415u);
    return vec3(q) * (1.0 / 4294967295.0);
  }
  float cells(vec3 p, float period) {
    p *= period;
    vec3 id = floor(p), f = fract(p);
    float near = 1.0;
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
      vec3 o = vec3(x, y, z);
      vec3 d = o + hash3(mod(id + o, period)) - f;
      near = min(near, dot(d, d));
    }
    return 1.0 - sqrt(near);
  }
  float gradient(vec3 p, float period) {
    p *= period;
    vec3 id = floor(p), f = fract(p);
    vec3 w = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    float sum = 0.0;
    for (int i = 0; i < 8; i++) {
      vec3 o = vec3(i & 1, (i >> 1) & 1, (i >> 2) & 1);
      vec3 g = hash3(mod(id + o, period)) * 2.0 - 1.0;
      vec3 k = mix(1.0 - w, w, o);
      sum += dot(g, f - o) * k.x * k.y * k.z;
    }
    return sum;
  }
  void main() {
    vec3 p = vec3(vUv, uSlice);
    float billow = 0.0, size = 1.0, period = 4.0;
    for (int i = 0; i < 5; i++) { billow += gradient(p, period) * size; size *= 0.55; period *= 2.0; }
    billow = clamp(billow * 0.62 + 0.5, 0.0, 1.0);
    float a = cells(p, 5.0), b = cells(p, 10.0), c = cells(p, 20.0), d = cells(p, 40.0);
    float worley = a * 0.625 + b * 0.25 + c * 0.125;
    result = vec4(mix(worley, 1.0, billow) * 0.75 + (billow - 0.5) * 0.9, worley, b * 0.6 + c * 0.4, c * 0.6 + d * 0.4);
  }
`;

/**
 * Marches through a cloud deck between 450 and 1900 m. Light is stored apart from colour, as
 * (overhead light, side light, distance in km, see-through), so lightning can light the clouds
 * within one frame while the shapes themselves are averaged over many.
 */
const cloudShader = /* glsl */ `
  in vec2 vUv;
  out vec4 result;
  uniform highp sampler3D uNoise;
  uniform vec3 uWindow, uSunDir;
  uniform vec2 uDrift;
  uniform float uFrame, uSun, uRain;
  ${COMMON}
  const float FLOOR = 430.0, TOP = 1900.0, PLANET = 1.3e6, DENSITY = 0.03;

  float shell(float rise, float height) {
    float b = PLANET * rise;
    return sqrt(b * b + 2.0 * PLANET * height + height * height) - b;
  }

  float density(vec3 p, float detail) {
    vec3 q = vec3(p.x - uDrift.x, p.y, p.z - uDrift.y);
    vec4 wide = texture(uNoise, vec3(q.x, 900.0, q.z) / 14500.0);
    // The underside sags in lumps instead of ending in a flat sheet.
    vec4 mid = texture(uNoise, vec3(q.x, 400.0, q.z) / 4700.0);
    float base = FLOOR + 380.0 * wide.g * wide.g + 330.0 * mid.g * mid.g;
    float h = (p.y - base) / (TOP - base);
    if (h <= 0.0 || h >= 1.0) return 0.0;
    float cover = mix(0.80, 0.74, uSun) + (wide.r - 0.5) * 0.42;
    // The break in the clouds: a ragged tunnel towards the sun.
    vec3 d = normalize(p);
    float off = length((d - uSunDir * dot(d, uSunDir)) * vec3(0.62, 1.0, 0.62));
    float ragged = texture(uNoise, q / 5200.0).g;
    cover -= uSun * smoothstep(0.17, 0.0, off + (ragged - 0.42) * 0.34 * smoothstep(0.0, 0.07, off)) * 0.9;
    vec4 n = texture(uNoise, q / vec3(3100.0, 2400.0, 3100.0));
    float shape = n.r * smoothstep(0.0, 0.1, h) * smoothstep(1.0, 0.45, h);
    float body = sat((shape - (1.0 - cover)) / max(cover, 0.05));
    if (body <= 0.0) return 0.0;
    float fine = texture(uNoise, q / 760.0).b;
    float erode = mix(fine, 1.0 - fine, sat(h * 6.0)) * 0.36 * detail;
    return sat((body - erode) / (1.0 - erode));
  }

  void main() {
    float side = (vUv.x * 2.0 - 1.0) * uWindow.x;
    float up = max(mix(uWindow.y, uWindow.z, vUv.y), 0.004);
    vec3 d = vec3(sin(side) * cos(up), sin(up), -cos(side) * cos(up));
    float enter = shell(d.y, FLOOR);
    float span = min(shell(d.y, TOP) - enter, 11000.0);
    float shake = fract(dither(gl_FragCoord.xy) + uFrame * 0.61803399);

    float clear = 1.0, above = 0.0, beside = 0.0, depth = 0.0, weight = 0.0;
    float before = 0.0;
    for (int i = 0; i < STEPS; i++) {
      float s = (float(i) + shake) / float(STEPS);
      float along = span * s * sqrt(s);
      float stride = span * 1.5 * sqrt(s) / float(STEPS);
      vec3 p = d * (enter + along);
      // The planet curves away under a distant cloud.
      p.y = length(vec2(p.y + PLANET, length(p.xz))) - PLANET;
      float here = density(p, 1.0);
      if (here > 0.004) {
        float overhead = density(p + vec3(0, 110, 0), 0.4) * 160.0 + density(p + vec3(0, 330, 0), 0.0) * 300.0;
        float across = density(p + uSunDir * 90.0, 0.5) * 150.0 + density(p + uSunDir * 330.0, 0.0) * 380.0;
        float passed = exp(-here * DENSITY * stride);
        float share = clear * (1.0 - passed);
        // Light bounces around inside a cloud, so it fades far more slowly than a straight ray.
        above += share * (exp(-overhead * DENSITY * 0.21) * 0.95 + 0.05);
        beside += share * (exp(-across * DENSITY * 0.24) * 0.9 + 0.02);
        depth += share * (enter + along);
        weight += share;
        clear *= passed;
        if (clear < 0.02) break;
      }
    }
    float far = weight > 0.001 ? depth / weight : enter + span;
    result = vec4(above, beside, far / 1000.0, clear);
  }
`;

const STRIPS = 3;

export class CloudPass {
  private readonly noise: WebGL3DRenderTarget;
  private readonly target: WebGLRenderTarget;
  private readonly march: Pass;
  /** The noise volume also shapes smoke, so it is shared. */
  readonly own = { uNoise: { value: null as unknown }, uFrame: { value: 0 } };
  private strip = 0;

  constructor(air: Atmosphere, { width, height, steps, detail }: { width: number; height: number; steps: number; detail: number }) {
    this.noise = new WebGL3DRenderTarget(detail, detail, detail, { depthBuffer: false });
    const cube = this.noise.texture;
    cube.wrapS = cube.wrapT = cube.wrapR = RepeatWrapping;
    cube.minFilter = cube.magFilter = LinearFilter;
    this.own.uNoise.value = cube;
    this.target = new WebGLRenderTarget(width, height, {
      type: HalfFloatType, format: RGBAFormat, depthBuffer: false, generateMipmaps: true,
      minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, wrapS: ClampToEdgeWrapping, wrapT: ClampToEdgeWrapping,
    });
    air.uClouds.value = this.target.texture;
    const { uWindow, uSunDir, uDrift, uSun, uRain } = air;
    this.march = new Pass(cloudShader, { ...this.own, uWindow, uSunDir, uDrift, uSun, uRain }, { STEPS: steps }, CustomBlending);
    this.march.material.blendSrc = ConstantAlphaFactor;
    this.march.material.blendDst = OneMinusConstantAlphaFactor;
  }

  get parts() {
    return this.march.parts;
  }

  /** Fills the noise volume on the GPU, a few layers per step so the page stays responsive. */
  *prepare(gl: WebGLRenderer): Generator<void> {
    const slice = { value: 0 };
    const pass = new Pass(noiseShader, { uSlice: slice });
    try {
      for (let layer = 0; layer < this.noise.depth; layer++) {
        slice.value = (layer + 0.5) / this.noise.depth;
        pass.render(gl, this.noise, layer);
        if (layer % 12 === 11) yield;
      }
    } finally {
      pass.dispose();
    }
  }

  /** Averages the sky anew from several noisy looks, for a view that has just changed. */
  renew(gl: WebGLRenderer, looks: number): void {
    this.target.scissorTest = false;
    for (let i = 1; i <= looks; i++, this.own.uFrame.value++) this.look(gl, 1 / i);
  }

  /** Refreshes one strip of the sky. Clouds move slowly, so the rest can wait its turn. */
  render(gl: WebGLRenderer): void {
    const width = Math.ceil(this.target.width / STRIPS);
    this.target.scissorTest = true;
    this.target.scissor.set(this.strip * width, 0, width, this.target.height);
    this.look(gl, 0.13);
    this.strip = (this.strip + 1) % STRIPS;
    // All strips share one noise step, so each of them sees the full sequence.
    if (this.strip === 0) this.own.uFrame.value = (this.own.uFrame.value + 1) % 1024;
  }

  /** `share` is the weight of the new look against the average so far. */
  private look(gl: WebGLRenderer, share: number): void {
    this.march.material.blendAlpha = share;
    this.march.render(gl, this.target);
  }

  dispose(): void {
    this.noise.dispose();
    this.target.dispose();
    this.march.dispose();
  }
}
