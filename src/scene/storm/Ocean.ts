import {
  BufferAttribute, BufferGeometry, Float32BufferAttribute, GLSL3, LinearFilter, LinearMipmapLinearFilter, Mesh, RepeatWrapping,
  ShaderMaterial, Vector2, Vector4, WebGLRenderTarget, type Texture, type WebGLRenderer,
} from 'three';
import { ATMOSPHERE, COMMON, type Atmosphere } from './atmosphere';
import { Pass, type Uniforms } from './pass';
import { WIND } from './waves';

const NEAR = 7;
const FAR = 9000;

/** Tiling foam: a torn web of bubbles in red, fine froth in green, loose streaks in blue. */
const foamShader = /* glsl */ `
  in vec2 vUv;
  out vec4 result;
  vec2 hash2(vec2 p) {
    uvec2 q = uvec2(ivec2(p)) * uvec2(1597334673u, 3812015801u);
    q = (q.x ^ q.y) * uvec2(1597334673u, 3812015801u);
    return vec2(q) * (1.0 / 4294967295.0);
  }
  vec2 cells(vec2 p, float period) {
    p *= period;
    vec2 id = floor(p), f = fract(p), near = vec2(9.0);
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) {
      vec2 o = vec2(x, y);
      float d = length(o + hash2(mod(id + o, period)) - f);
      near = d < near.x ? vec2(d, near.x) : vec2(near.x, min(near.y, d));
    }
    return near;
  }
  float smoothNoise(vec2 p, vec2 period) {
    p *= period;
    vec2 id = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash2(mod(id, period)).x, b = hash2(mod(id + vec2(1, 0), period)).x;
    float c = hash2(mod(id + vec2(0, 1), period)).x, d = hash2(mod(id + vec2(1, 1), period)).x;
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
  void main() {
    vec2 bend = vec2(smoothNoise(vUv, vec2(5.0)), smoothNoise(vUv + 0.37, vec2(5.0))) * 0.09
              + vec2(smoothNoise(vUv, vec2(17.0)), smoothNoise(vUv + 0.61, vec2(17.0))) * 0.025;
    float web = 0.0, froth = 0.0;
    vec2 a = cells(vUv + bend, 7.0), b = cells(vUv + bend, 15.0), c = cells(vUv + bend, 34.0), d = cells(vUv, 71.0);
    web = 0.46 * (1.0 - smoothstep(0.0, 0.34, a.y - a.x)) + 0.32 * (1.0 - smoothstep(0.0, 0.36, b.y - b.x))
        + 0.22 * (1.0 - smoothstep(0.0, 0.4, c.y - c.x));
    web *= 0.55 + 0.9 * smoothNoise(vUv, vec2(9.0));
    froth = 0.6 * (1.0 - c.x) + 0.4 * (1.0 - d.x);
    float streak = 0.6 * smoothNoise(vUv + bend * 0.4, vec2(5.0, 46.0)) + 0.4 * smoothNoise(vUv, vec2(11.0, 113.0));
    result = vec4(clamp(web, 0.0, 1.0), clamp(froth, 0.0, 1.0), streak, 1.0);
  }
`;

const vertexShader = /* glsl */ `
  uniform sampler2D uMove[3];
  uniform float uPatch[3];
  uniform vec2 uShift[3];
  uniform float uFan;
  out vec3 vWorld;
  out vec2 vRest;
  void main() {
    // A fan of rings that widen with distance: even detail on screen, fixed in the world.
    float r = NEAR * pow(FAR / NEAR, position.y);
    // Close by, a crest can carry the mesh metres sideways, so the fan opens wider there.
    float a = position.x * (uFan + 7.0 / (r + 5.0));
    vec2 rest = r * vec2(sin(a), -cos(a));
    float gap = r * log(FAR / NEAR) / ROWS;
    vec3 move = textureLod(uMove[0], rest * uPatch[0] + uShift[0], log2(max(gap * uPatch[0] * TEXELS, 1.0))).xyz;
    move += textureLod(uMove[1], rest * uPatch[1] + uShift[1], log2(max(gap * uPatch[1] * TEXELS, 1.0))).xyz * smoothstep(900.0, 250.0, r);
    vRest = rest;
    vWorld = vec3(rest.x, 0.0, rest.y) + move;
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  in vec3 vWorld;
  in vec2 vRest;
  out vec4 result;
  uniform sampler2D uMove[3];
  uniform sampler2D uSurface[3];
  uniform sampler2D uFoam, uMirror;
  uniform float uPatch[3];
  uniform vec2 uShift[3];
  uniform vec4 uTwin;
  uniform vec2 uTwinShift;
  uniform vec4 uShip;     // x, z, cosine and sine of the heading
  uniform vec2 uScreen;
  uniform float uSpeed;
  uniform vec2 uTravel;   // metres covered since the start, which pins foam to the water
  uniform vec4 uFires[3]; // place and strength of the flames on a burning ship
  ${COMMON}
  ${ATMOSPHERE}
  const vec2 DOWNWIND = vec2(${WIND.x.toFixed(4)}, ${WIND.z.toFixed(4)});

  /* White water thrown aside by the hull: a collar around it, bow waves, and a churned wake. */
  float hullFoam(vec2 p, float web) {
    vec2 d = p - uShip.xy;
    float along = d.x * uShip.z - d.y * uShip.w;
    float across = abs(d.x * uShip.w + d.y * uShip.z);
    float t = sat((along - 4.0) / 43.0);
    float beam = 6.7 * (1.0 - pow(t, 2.3)) * smoothstep(-62.0, -50.0, along);
    float gap = across - beam;
    float foam = along > 48.5 || along < -56.0 ? 0.0 : smoothstep(5.2, 0.4, gap + web * 2.6) * 1.35;
    float behind = 45.0 - along;                       // metres aft of the stem
    float arm = 1.2 + behind * 0.34;
    float bow = behind < 0.0 ? 0.0 : exp(-abs(across - arm) / (1.1 + behind * 0.055)) * exp(-behind / 46.0);
    float astern = -50.0 - along;
    float wake = astern < 0.0 ? 0.0 : smoothstep(1.0, 0.55, across / (6.4 + astern * 0.085)) * exp(-astern / 260.0);
    return max(foam, max(bow * 1.5, wake * 1.1)) * uSpeed;
  }

  /* Light of a distant lamp broken up by the waves. Long tails let the streak dissolve instead of ending at an edge. */
  float glitter(vec3 n, vec3 v, vec3 towards, float spread) {
    float nh = max(dot(n, normalize(normalize(towards) + v)), 0.01);
    float lobe = 1.0 / (1.0 + (1.0 - nh * nh) / (nh * nh * spread));
    return lobe * lobe;
  }

  /* Rain striking the water: brief white dots, a new place for each drop. */
  float splashes(vec2 p) {
    float sum = 0.0;
    for (int i = 0; i < 2; i++) {
      float cell = i == 0 ? 0.38 : 0.83;
      vec2 g = p / cell + float(i) * 17.3;
      vec2 id = mod(floor(g), 289.0);
      float beat = uTime * (1.9 + float(i) * 0.4) + hash(id) * 23.0;
      float turn = floor(beat), age = beat - turn;
      vec2 spot = vec2(hash(id + turn * 1.7), hash(id * 1.3 + turn * 2.9 + 5.0)) * 0.66 + 0.17;
      float r = length(fract(g) - spot) * cell;
      sum += smoothstep(0.035 + 0.07 * age, 0.0, r) * (1.0 - age) * (1.0 - age);
    }
    return sum;
  }

  void main() {
    vec2 a = vRest * uPatch[0] + uShift[0], b = vRest * uPatch[1] + uShift[1], c = vRest * uPatch[2] + uShift[2];
    vec4 s0 = texture(uSurface[0], a), s1 = texture(uSurface[1], b), s2 = texture(uSurface[2], c);
    vec4 twin = texture(uSurface[2], vec2(dot(uTwin.xy, vRest), dot(uTwin.zw, vRest)) + uTwinShift);
    // Turned back into scene axes. Together the two layers are as steep as one.
    vec2 turned = normalize(uTwin.xy) * twin.x + normalize(uTwin.zw) * twin.y;
    s2 = vec4((s2.xy + turned) * 0.72, (s2.z + twin.z) * 0.52, 1.0);
    vec3 toEye = cameraPosition - vWorld;
    float far = length(toEye);
    vec3 v = toEye / far;

    // Detail too fine for this distance is not lost: it returns as roughness.
    vec2 slope = s0.xy + s1.xy + s2.xy;
    float rough = 0.0022 + 0.012 * uWind + 0.016 * uRain;
    rough += max(s0.z - dot(s0.xy, s0.xy), 0.0) + max(s1.z - dot(s1.xy, s1.xy), 0.0) + max(s2.z - dot(s2.xy, s2.xy), 0.0);
    float alpha = sqrt(rough);
    vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
    // Slopes leaning away from the viewer are hidden in reality, so ease them back into view.
    float lean = dot(n, v) - 0.1;
    n = normalize(n + v * 0.5 * (sqrt(lean * lean + 0.012) - lean));
    float facing = max(dot(n, v), 0.03);

    float fresnel = 0.02 + 0.98 * pow(1.0 - facing, 5.0 * exp(-2.69 * alpha)) / (1.0 + 22.7 * alpha * rough);
    vec3 r = reflect(-v, n);
    // Rays that dip under the horizon would meet another wave; ease them over instead of cutting.
    float down = smoothstep(0.12, -0.4, r.y);
    r = normalize(vec3(r.x, 0.5 * (r.y + sqrt(r.y * r.y + 0.016)) + 0.12 * alpha, r.z));
    vec3 mirrored = skyLight(r, 1.5 + alpha * 7.0);
    vec2 screen = gl_FragCoord.xy / uScreen;
    // Only the larger ripples bend the ship's reflection; the smallest ones blur it into upright streaks.
    vec2 bend = -(s0.xy + s1.xy * 0.8 + s2.xy * mix(0.7, 0.16, uWind));
    vec2 wobble = vec2(bend.x, n.z * 0.25 + bend.y * 0.35) * min(26.0 / far, 0.5);
    float smear = 0.004 + alpha * 0.055, start = dither(gl_FragCoord.xy), blur = clamp(alpha * 13.0 - 0.9, 0.0, 3.0);
    vec4 ship = vec4(0.0);
    for (int i = 0; i < 5; i++) ship += textureLod(uMirror, screen + wobble + vec2(0.0, -smear * (float(i) + start - 1.0)), blur);
    ship /= 5.0;
    // Broken water keeps the shape of a reflection longer than its colours.
    ship.rgb = mix(ship.rgb, vec3(dot(ship.rgb, vec3(0.3, 0.6, 0.1))), 0.8 * uWind);
    mirrored = mirrored * (1.0 - ship.a * 0.88) + ship.rgb * 0.88;

    // Light entering the water: nearly black from above, green where it shines through a crest.
    float crest = sat(vWorld.y * 0.13 + 0.35);
    vec3 day = skyDome(vec3(0.0, 1.0, 0.0)) + FLASH * flashOn(vWorld, n) * 0.55;
    float through = pow(max(dot(uSunDir, -v), 0.0), 3.0) * pow(0.5 - 0.5 * dot(uSunDir, n), 2.0) * crest;
    vec3 body = day * mix(vec3(0.016, 0.040, 0.048), vec3(0.055, 0.135, 0.135), crest * crest * (0.35 + 0.65 * sat(length(s0.xy) * 2.6)));
    body += uSunTint * vec3(0.03, 0.085, 0.07) * through;
    // A steep face mirrors other waves rather than the sky.
    mirrored = mix(mirrored, body * 2.2, down * 0.8);
    vec3 colour = body * (1.0 - fresnel) + mirrored * fresnel;

    // Sunlight breaks into glitter; patches of cloud shadow drift across it.
    if (uSun > 0.01) {
      float patches = smoothstep(0.32, 0.72, valueNoise(vRest / 260.0 - uDrift / 140.0) * 0.65 + valueNoise(vRest / 90.0 - uDrift / 60.0) * 0.35);
      vec3 h = normalize(uSunDir + v);
      float nh = max(dot(n, h), 0.0);
      float nh2 = nh * nh;
      float spread = rough * 1.6 + 0.004;
      float lobe = exp((nh2 - 1.0) / (spread * nh2)) / (PI * spread * nh2 * nh2);
      float glint = lobe * (0.02 + 0.98 * pow(1.0 - max(dot(v, h), 0.0), 5.0)) / (4.0 * max(facing, 0.12));
      colour += uSunTint * min(glint * 0.55, 6.0) * mix(0.25, 1.0, patches) * (1.0 - ship.a);
    }
    if (uFlash.w > 0.002) {
      // A bolt is a line from cloud to sea, so its reflection is a tall streak.
      vec2 toBolt = uFlash.xz - vWorld.xz;
      vec3 bounce = reflect(-v, n);
      float height = clamp(length(toBolt) * bounce.y / max(length(bounce.xz), 0.05), 0.0, uFlash.y);
      float aside = atan(vWorld.x - cameraPosition.x, cameraPosition.z - vWorld.z) - atan(uFlash.x, -uFlash.z);
      colour += FLASH * uFlash.w * 0.46 * glitter(n, v, vec3(toBolt.x, height - vWorld.y, toBolt.y), rough * 0.7 + 0.008) * exp(-aside * aside * 210.0) * fresnel;
    }
    if (uFires[0].w > 0.0) {
      for (int i = 0; i < 3; i++) colour += vec3(1.0, 0.42, 0.10) * uFires[i].w * glitter(n, v, uFires[i].xyz - vWorld, rough * 0.5 + 0.006) * fresnel;
    }

    // Foam: fresh and dense on breaking crests, then a torn web, then streaks drawn out by the wind.
    float fresh0 = texture(uMove[0], a).a, fresh1 = texture(uMove[1], b).a;
    vec2 wet = vRest + uTravel;
    vec4 near = texture(uFoam, wet / 6.1), wide = texture(uFoam, wet / 21.7 + 0.31);
    vec2 lane = vec2(dot(wet, DOWNWIND), dot(wet, vec2(-DOWNWIND.y, DOWNWIND.x)));
    float streak = texture(uFoam, vec2(lane.x / 95.0, lane.y / 74.0)).b;
    float web = wide.r * 0.62 + near.r * 0.38;
    float gale = uWind * uWind;
    float cover = fresh0 * 1.0 + fresh1 * (0.3 + 0.7 * crest) + gale * 0.34 * smoothstep(0.5, 0.78, streak) + gale * 0.12;
    cover = min(max(cover * mix(0.25, 1.0, uWind), hullFoam(vWorld.xz, wide.g)), 1.3);
    float foam = smoothstep(1.02 - cover, 1.34 - cover * 0.55, web * 0.85 + near.g * 0.28);
    foam *= 1.0 - 0.45 * smoothstep(300.0, 1500.0, far);
    vec3 white = vec3(0.78, 0.83, 0.85) * (day * 1.15 + uSunTint * (0.05 + 0.10 * max(dot(n, uSunDir), 0.0)));
    // Even thick foam is a surface: froth shades itself, the wind combs it, and steep faces see less sky.
    float comb = texture(uFoam, vec2(lane.x / 29.0, lane.y / 22.0) + 0.17).b;
    white *= (0.3 + 0.4 * (near.g + wide.g) + 0.54 * comb) * mix(0.62, 1.04, n.y * n.y);
    if (uRain > 0.02 && far < 110.0) foam = max(foam, splashes(wet) * uRain * 0.75 * smoothstep(110.0, 30.0, far));
    colour = mix(colour, white, foam * 0.92);

    // Spray torn off the tops hangs over the sea as a low mist.
    if (gale > 0.02 && far > 60.0) {
      float mist = gale * sat(vWorld.y * 0.12) * smoothstep(60.0, 400.0, far) * 0.35 * valueNoise(vWorld.xz / 34.0 - uDrift / 11.0);
      colour = mix(colour, day * 0.62, mist);
    }
    result = vec4(throughAir(colour, vWorld), depthShare(far));
  }
`;

/** The water surface, from just in front of the viewer to the horizon. */
export class Ocean {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  readonly own = {
    uFan: { value: 0.6 },
    uFoam: { value: null as Texture | null },
    uMirror: { value: null as Texture | null },
    uShip: { value: new Vector4(0, 0, 1, 0) },
    uScreen: { value: new Vector2(1, 1) },
    uSpeed: { value: 1 },
    uTravel: { value: new Vector2() },
    uFires: { value: [new Vector4(), new Vector4(), new Vector4()] },
  };
  private readonly foam: WebGLRenderTarget;

  constructor(air: Atmosphere, waves: Uniforms, { columns, rows, texels }: { columns: number; rows: number; texels: number }) {
    const points = new Float32Array((columns + 1) * (rows + 1) * 3);
    for (let row = 0, i = 0; row <= rows; row++) {
      for (let column = 0; column <= columns; column++, i += 3) {
        points[i] = (column / columns) * 2 - 1;
        points[i + 1] = row / rows;
      }
    }
    const index = new Uint32Array(columns * rows * 6);
    for (let row = 0, i = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++, i += 6) {
        const at = row * (columns + 1) + column;
        index.set([at, at + 1, at + columns + 1, at + 1, at + columns + 2, at + columns + 1], i);
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(points, 3));
    geometry.setIndex(new BufferAttribute(index, 1));
    const material = new ShaderMaterial({
      glslVersion: GLSL3, vertexShader, fragmentShader, uniforms: { ...air, ...waves, ...this.own },
      defines: { NEAR: NEAR.toFixed(1), FAR: FAR.toFixed(1), ROWS: rows.toFixed(1), TEXELS: texels.toFixed(1) },
    });
    this.mesh = new Mesh(geometry, material);
    this.mesh.frustumCulled = false;

    this.foam = new WebGLRenderTarget(512, 512, {
      depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter,
      wrapS: RepeatWrapping, wrapT: RepeatWrapping, anisotropy: 8,
    });
    this.own.uFoam.value = this.foam.texture;
  }

  /** Paints the foam texture. Runs once, on the GPU. */
  prepare(gl: WebGLRenderer): void {
    const pass = new Pass(foamShader, {});
    pass.render(gl, this.foam);
    pass.dispose();
  }

  dispose(): void {
    this.foam.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
