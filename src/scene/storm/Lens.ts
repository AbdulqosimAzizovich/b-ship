import {
  HalfFloatType, LinearFilter, RGBAFormat, Vector2, Vector3, WebGLRenderTarget, type Texture, type WebGLRenderer,
} from 'three';
import { ATMOSPHERE, COMMON, type Atmosphere } from './atmosphere';
import { Pass } from './pass';

/** Shafts of sunlight: how much open sky lies between each pixel and the sun. */
const raysShader = /* glsl */ `
  in vec2 vUv;
  out vec4 result;
  uniform vec3 uSunAt;   // place of the sun on screen, and the screen's shape
  uniform vec4 uView;    // horizontal and vertical reach of the view, horizon height, unused
  ${COMMON}
  ${ATMOSPHERE}
  void main() {
    vec2 step_ = (uSunAt.xy - vUv);
    float reach = length(step_ * vec2(uSunAt.z, 1.0));
    float shake = dither(gl_FragCoord.xy);
    float light = 0.0, total = 0.0;
    for (int i = 0; i < SAMPLES; i++) {
      float s = (float(i) + shake) / float(SAMPLES);
      vec2 at = vUv + step_ * s;
      vec3 d = normalize(vec3((at.x - 0.5) * uView.x, (at.y - uView.z) * uView.y, -1.0));
      float near = length((uSunAt.xy - at) * vec2(uSunAt.z, 1.0));
      float w = 0.35 + s;
      light += w * smoothstep(0.12, 0.75, textureLod(uClouds, windowUv(d), 0.0).a) * smoothstep(0.0, 0.012, d.y) * exp(-near * 3.2);
      total += w;
    }
    // Cloud above the frame splits the light as well, which keeps the shafts narrow and drifting.
    vec2 away = (vUv - uSunAt.xy) * vec2(uSunAt.z, 1.0);
    float turn = atan(away.x, -away.y);
    float split = 0.55 * valueNoise(vec2(turn * 5.0, uTime * 0.03)) + 0.45 * valueNoise(vec2(turn * 13.0 + 9.0, uTime * 0.05));
    light *= mix(1.0, smoothstep(0.2, 0.72, split) * 1.7, smoothstep(0.02, 0.16, reach));
    result = vec4(vec3(light / total * exp(-reach * 1.1)), 1.0);
  }
`;

/** Each tap already averages four pixels, so five of them cover a quarter-size pixel fully. */
const shrinkShader = /* glsl */ `
  in vec2 vUv;
  out vec4 result;
  uniform sampler2D uImage;
  uniform vec2 uTexel;
  uniform float uKnee;
  vec3 tap(vec2 o) {
    vec3 c = min(textureLod(uImage, vUv + o * uTexel, 0.0).rgb, vec3(40.0));
    float bright = max(c.r, max(c.g, c.b));
    return uKnee > 0.0 ? c * smoothstep(uKnee, uKnee * 3.0, bright) / (1.0 + 0.08 * bright) : c;
  }
  void main() {
    result = vec4((tap(vec2(0.0)) * 2.0 + tap(vec2(-1.5, -1.5)) + tap(vec2(1.5, -1.5)) + tap(vec2(-1.5, 1.5)) + tap(vec2(1.5, 1.5))) / 6.0, 1.0);
  }
`;

const growShader = /* glsl */ `
  in vec2 vUv;
  out vec4 result;
  uniform sampler2D uImage, uWider;
  uniform vec2 uTexel;
  void main() {
    vec3 wide = vec3(0.0);
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++)
      wide += textureLod(uWider, vUv + vec2(x, y) * uTexel, 0.0).rgb * (x == 0 ? 2.0 : 1.0) * (y == 0 ? 2.0 : 1.0) / 16.0;
    result = vec4(textureLod(uImage, vUv, 0.0).rgb + wide * 0.8, 1.0);
  }
`;

const developShader = /* glsl */ `
  in vec2 vUv;
  out vec4 result;
  uniform sampler2D uImage, uGlow, uRays;
  uniform vec3 uShaft;
  uniform float uExposure;
  ${COMMON}
  /* Film response: deep shadows, and highlights that roll off instead of clipping. */
  vec3 film(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
  void main() {
    vec4 image = textureLod(uImage, vUv, 0.0);
    vec3 c = image.rgb + textureLod(uGlow, vUv, 0.0).rgb * 0.085;
    // Shafts light the air in front of things, so near things stay dark against them.
    c += uShaft * textureLod(uRays, vUv, 0.0).r * image.a;
    vec2 q = vUv - 0.5;
    c *= 1.0 - dot(q, q) * 0.55;
    c = film(c * uExposure);
    c = mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
    // Cool shadows tie the picture to the interface colours.
    float light = dot(c, vec3(0.3, 0.59, 0.11));
    c = mix(c, c * vec3(0.86, 1.0, 1.1), (1.0 - light) * 0.5);
    result = vec4(c, dot(c, vec3(0.299, 0.587, 0.114)));
  }
`;

/** Smooths stair steps along edges (after Timothy Lottes' FXAA), then adds film grain at full size. */
const finishShader = /* glsl */ `
  in vec2 vUv;
  out vec4 result;
  uniform sampler2D uPicture;
  uniform vec2 uPixel;
  uniform float uGrain;
  ${COMMON}
  float luma(vec2 at) { return textureLod(uPicture, at, 0.0).a; }
  vec3 smoothed() {
    vec4 middle = textureLod(uPicture, vUv, 0.0);
    float n = luma(vUv + vec2(0, uPixel.y)), s = luma(vUv - vec2(0, uPixel.y));
    float e = luma(vUv + vec2(uPixel.x, 0)), w = luma(vUv - vec2(uPixel.x, 0));
    float low = min(middle.a, min(min(n, s), min(e, w))), high = max(middle.a, max(max(n, s), max(e, w)));
    float range = high - low;
    if (range < max(0.035, high * 0.11)) return middle.rgb;

    float nw = luma(vUv + vec2(-uPixel.x, uPixel.y)), ne = luma(vUv + uPixel);
    float sw = luma(vUv - uPixel), se = luma(vUv + vec2(uPixel.x, -uPixel.y));
    float flatEdge = abs(nw + sw - 2.0 * w) + 2.0 * abs(n + s - 2.0 * middle.a) + abs(ne + se - 2.0 * e);
    float tallEdge = abs(nw + ne - 2.0 * n) + 2.0 * abs(w + e - 2.0 * middle.a) + abs(sw + se - 2.0 * s);
    bool level = flatEdge >= tallEdge;
    float one = level ? s : w, two = level ? n : e;
    float slopeOne = abs(one - middle.a), slopeTwo = abs(two - middle.a);
    vec2 across = level ? vec2(0, uPixel.y) : vec2(uPixel.x, 0);
    if (slopeOne >= slopeTwo) across = -across;
    float edge = 0.5 * ((slopeOne >= slopeTwo ? one : two) + middle.a);
    float steep = 0.25 * max(slopeOne, slopeTwo);

    // Walk both ways along the edge to find where the step begins and ends.
    vec2 along = level ? vec2(uPixel.x, 0) : vec2(0, uPixel.y);
    vec2 a = vUv + across * 0.5, b = a;
    float endA = 0.0, endB = 0.0;
    bool doneA = false, doneB = false;
    for (int i = 0; i < 8; i++) {
      float stride = i < 3 ? 1.0 : i < 6 ? 2.0 : 4.0;
      if (!doneA) { a -= along * stride; endA = luma(a) - edge; doneA = abs(endA) >= steep; }
      if (!doneB) { b += along * stride; endB = luma(b) - edge; doneB = abs(endB) >= steep; }
      if (doneA && doneB) break;
    }
    float toA = level ? vUv.x - a.x : vUv.y - a.y, toB = level ? b.x - vUv.x : b.y - vUv.y;
    bool nearA = toA < toB;
    bool counts = ((nearA ? endA : endB) < 0.0) != (middle.a < edge);
    float shift = counts ? 0.5 - min(toA, toB) / (toA + toB) : 0.0;
    float blend = (2.0 * (n + s + e + w) + nw + ne + sw + se) / 12.0;
    float speck = smoothstep(0.0, 1.0, clamp(abs(blend - middle.a) / range, 0.0, 1.0));
    return textureLod(uPicture, vUv + across * max(shift, speck * speck * 0.6), 0.0).rgb;
  }
  void main() {
    vec3 c = smoothed();
    result = vec4(c + (hash(gl_FragCoord.xy + fract(uGrain) * 731.0) - 0.5) * 0.018, 1.0);
  }
`;

/** Everything that happens between the scene and the eye: sun shafts, glow, exposure and grain. */
export class Lens {
  private readonly rays: Pass;
  private readonly shrink: Pass;
  private readonly grow: Pass;
  private readonly develop: Pass;
  private readonly finish: Pass;
  /** The developed picture, with its brightness in the alpha channel. */
  private readonly picture = new WebGLRenderTarget(4, 4, { depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
  private readonly raysTarget = this.target();
  private readonly small: WebGLRenderTarget[];
  private readonly large: WebGLRenderTarget[];
  readonly own = {
    uSunAt: { value: new Vector3(0.6, 0.8, 1.6) },
    uView: { value: new Vector3() },
    uImage: { value: null as Texture | null },
    uWider: { value: null as Texture | null },
    uGlow: { value: null as Texture | null },
    uRays: { value: this.raysTarget.texture },
    uTexel: { value: new Vector2() },
    uKnee: { value: 0 },
    uShaft: { value: new Vector3() },
    uExposure: { value: 1.25 },
    uPicture: { value: this.picture.texture },
    uPixel: { value: new Vector2() },
    uGrain: { value: 0 },
  };

  constructor(air: Atmosphere, { samples, levels }: { samples: number; levels: number }) {
    this.rays = new Pass(raysShader, { ...air, ...this.own }, { SAMPLES: samples });
    this.shrink = new Pass(shrinkShader, this.own);
    this.grow = new Pass(growShader, this.own);
    this.develop = new Pass(developShader, this.own);
    this.finish = new Pass(finishShader, this.own);
    this.small = Array.from({ length: levels }, () => this.target());
    this.large = Array.from({ length: levels - 1 }, () => this.target());
  }

  private target(): WebGLRenderTarget {
    return new WebGLRenderTarget(4, 4, { type: HalfFloatType, format: RGBAFormat, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
  }

  get parts() {
    return [this.rays.parts, this.shrink.parts, this.grow.parts, this.develop.parts] as const;
  }

  /** Drawn straight to the screen, unlike the rest. */
  get last() {
    return this.finish.parts;
  }

  resize(width: number, height: number): void {
    const size = (divide: number) => [Math.max(2, Math.round(width / divide)), Math.max(2, Math.round(height / divide))] as const;
    this.raysTarget.setSize(...size(4));
    this.small.forEach((target, i) => target.setSize(...size(2 ** (i + 2))));
    this.large.forEach((target, i) => target.setSize(...size(2 ** (i + 2))));
    this.picture.setSize(width, height);
    this.own.uPixel.value.set(1 / width, 1 / height);
  }

  render(gl: WebGLRenderer, image: WebGLRenderTarget, shafts: boolean): void {
    if (shafts) this.rays.render(gl, this.raysTarget);
    let source = image;
    this.small.forEach((target, i) => {
      this.own.uImage.value = source.texture;
      this.own.uTexel.value.set(1 / source.width, 1 / source.height);
      this.own.uKnee.value = i === 0 ? 0.75 : 0;
      this.shrink.render(gl, target);
      source = target;
    });
    for (let i = this.large.length - 1; i >= 0; i--) {
      this.own.uImage.value = this.small[i]!.texture;
      this.own.uWider.value = source.texture;
      this.own.uTexel.value.set(1 / source.width, 1 / source.height);
      this.grow.render(gl, this.large[i]!);
      source = this.large[i]!;
    }
    this.own.uGlow.value = source.texture;
    this.own.uImage.value = image.texture;
    this.develop.render(gl, this.picture);
    this.finish.render(gl, null);
  }

  dispose(): void {
    [this.rays, this.shrink, this.grow, this.develop, this.finish].forEach((pass) => pass.dispose());
    [this.raysTarget, this.picture, ...this.small, ...this.large].forEach((target) => target.dispose());
  }
}
