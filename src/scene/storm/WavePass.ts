import {
  HalfFloatType, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, RepeatWrapping, Vector2, Vector4, WebGLRenderTarget,
  type Texture, type WebGLRenderer,
} from 'three';
import { Pass } from './pass';
import { BANDS, RIPPLE_TWIN, WAVES_PER_BAND, type WaveField } from './waves';

/** Sums one band of waves over its patch, and remembers where crests have recently broken into foam. */
const waveShader = /* glsl */ `
  in vec2 vUv;
  layout(location = 0) out vec4 displacement; // offset in metres, foam
  layout(location = 1) out vec4 surface;      // slope x, slope z, slope squared, folding
  uniform vec4 uWaves[WAVES];
  uniform float uSize, uChop, uFade, uFold, uGain;
  uniform sampler2D uBefore;
  void main() {
    vec2 p = vUv * uSize;
    vec3 move = vec3(0.0);
    vec2 slope = vec2(0.0);
    vec3 squeeze = vec3(0.0); // xx, zz, xz
    for (int i = 0; i < WAVES; i++) {
      vec4 w = uWaves[i];
      float angle = dot(w.xy, p) + w.w;
      float k = length(w.xy);
      vec2 dir = w.xy / k;
      float c = cos(angle) * w.z, s = sin(angle) * w.z;
      move += vec3(-dir.x * s, c, -dir.y * s);
      slope -= w.xy * s;
      squeeze -= vec3(dir.x * dir.x, dir.y * dir.y, dir.x * dir.y) * (k * c);
    }
    move.xz *= uChop;
    squeeze *= uChop;
    // Below 1 the surface is being squeezed together; near 0 the crest folds over and breaks.
    float fold = (1.0 + squeeze.x) * (1.0 + squeeze.y) - squeeze.z * squeeze.z;
    vec2 tilt = vec2((1.0 + squeeze.y) * slope.x - squeeze.z * slope.y, (1.0 + squeeze.x) * slope.y - squeeze.z * slope.x) / max(fold, 0.35);
    float old = texture(uBefore, vUv).a;
    float breaking = clamp((uFold - fold) * uGain, 0.0, 1.0);
    displacement = vec4(move, max(old * uFade, breaking));
    surface = vec4(tilt, dot(tilt, tilt), fold);
  }
`;

/** Fold value at which crests turn white, how sharply, and how long foam lingers in seconds. */
const BREAKING = [
  { fold: 0.79, gain: 6, life: 6.5 },
  { fold: 0.7, gain: 5, life: 2.6 },
  { fold: 0.2, gain: 1, life: 0.3 },
] as const;

export class WavePass {
  private readonly targets: readonly (readonly [WebGLRenderTarget, WebGLRenderTarget])[];
  private readonly pass: Pass;
  private readonly own = {
    uWaves: { value: [] as Vector4[] }, uSize: { value: 1 }, uChop: { value: 1 }, uFade: { value: 0 }, uFold: { value: 0 }, uGain: { value: 1 },
    uBefore: { value: null as Texture | null },
  };
  private readonly vectors: readonly Vector4[][];
  private current = 0;

  /** Read by the water, the ship's reflection and the spray. */
  readonly uniforms = {
    uMove: { value: [] as Texture[] }, uSurface: { value: [] as Texture[] },
    uPatch: { value: BANDS.map(({ size }) => 1 / size) },
    uShift: { value: BANDS.map(() => new Vector2()) },
    uTwin: { value: new Vector4(...RIPPLE_TWIN) },
    uTwinShift: { value: new Vector2() },
  };

  constructor(resolution: number, anisotropy: number) {
    const make = () => {
      const target = new WebGLRenderTarget(resolution, resolution, {
        count: 2, type: HalfFloatType, format: RGBAFormat, depthBuffer: false, generateMipmaps: true,
        minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, wrapS: RepeatWrapping, wrapT: RepeatWrapping,
      });
      target.textures[1]!.anisotropy = anisotropy;
      return target;
    };
    this.targets = BANDS.map(() => [make(), make()] as const);
    this.vectors = BANDS.map(() => Array.from({ length: WAVES_PER_BAND }, () => new Vector4()));
    this.pass = new Pass(waveShader, this.own, { WAVES: WAVES_PER_BAND });
  }

  get parts() {
    return this.pass.parts;
  }

  render(gl: WebGLRenderer, field: WaveField, dt: number): void {
    const next = 1 - this.current;
    BANDS.forEach(({ size, chop }, band) => {
      const numbers = field.uniforms[band]!;
      const vectors = this.vectors[band]!;
      vectors.forEach((vector, i) => vector.fromArray(numbers, i * 4));
      const { fold, gain, life } = BREAKING[band]!;
      this.own.uWaves.value = vectors;
      this.own.uSize.value = size;
      this.own.uChop.value = chop;
      this.own.uFold.value = fold;
      this.own.uGain.value = gain;
      this.own.uFade.value = Math.exp(-dt / life);
      this.own.uBefore.value = this.targets[band]![this.current]!.textures[0]!;
      this.pass.render(gl, this.targets[band]![next]!);
      const [x, y] = field.shift(band);
      this.uniforms.uShift.value[band]!.set(x, y);
    });
    this.uniforms.uTwinShift.value.fromArray(field.shiftTwin());
    this.uniforms.uMove.value = this.targets.map((pair) => pair[next]!.textures[0]!);
    this.uniforms.uSurface.value = this.targets.map((pair) => pair[next]!.textures[1]!);
    this.current = next;
  }

  dispose(): void {
    this.targets.flat().forEach((target) => target.dispose());
    this.pass.dispose();
  }
}
