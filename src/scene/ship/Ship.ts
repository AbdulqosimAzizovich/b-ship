import {
  AdditiveBlending, BufferGeometry, DoubleSide, Float32BufferAttribute, GLSL3, Group, Mesh, Points, ShaderMaterial, Vector3,
  type IUniform, type Matrix4, type Object3D,
} from 'three';
import { ATMOSPHERE, COMMON, type Atmosphere } from '../storm/atmosphere';
import type { Uniforms } from '../storm/pass';
import type { Berth, ShipPose } from '../storm/shipMotion';
import { LAMPS } from './warship';

/** Where a beaten ship burns, in its own metres: bridge, funnel and hangar. */
export const FIRES = [[2, 13.4, -2.5], [-19, 13.6, -1.5], [-31, 11.6, -3]] as const;

const vertexShader = /* glsl */ `
  in vec4 paint;
  in float shade;
  uniform float uFlip;
  out vec3 vWorld;
  out vec3 vLocal;
  out vec3 vNormal;
  out vec4 vPaint;
  out float vShade;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vLocal = position;
    vNormal = mat3(modelMatrix) * normal;
    vPaint = paint;
    vShade = shade;
    // The mirrored copy is lit as the real ship and only then turned upside down.
    world.y *= uFlip;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragmentShader = /* glsl */ `
  in vec3 vWorld;
  in vec3 vLocal;
  in vec3 vNormal;
  in vec4 vPaint;
  in float vShade;
  out vec4 result;
  uniform float uFlip, uFire;
  uniform vec3 uFires[FIRES];
  uniform mat4 modelFire;
  uniform sampler2D uMove[3];
  uniform float uPatch[3];
  uniform vec2 uShift[3];
  ${COMMON}
  ${ATMOSPHERE}
  void main() {
    if (uFlip < 0.0 && vWorld.y < -1.5) discard;
    vec3 n = normalize(vNormal);
    vec3 toEye = cameraPosition - vWorld;
    vec3 v = normalize(toEye);
    int kind = int(vPaint.a + 0.5);
    vec3 base = vPaint.rgb;
    float gloss = 0.35;

    if (kind == 0) {
      // Red anti-fouling below, a black band at the waterline, grey above, streaked by the sea.
      float y = vLocal.y;
      base = mix(vec3(0.115, 0.028, 0.022), vec3(0.014, 0.016, 0.018), smoothstep(-0.75, -0.65, y));
      base = mix(base, vPaint.rgb, smoothstep(0.72, 0.8, y));
      float run = valueNoise(vec2(vLocal.x * 2.6, y * 0.22)) * valueNoise(vec2(vLocal.x * 7.0 + 3.0, y * 0.4));
      base *= 1.0 - 0.42 * run * smoothstep(0.8, 5.0, y);
      base = mix(base, vec3(0.09, 0.045, 0.02), 0.5 * smoothstep(0.55, 0.85, valueNoise(vec2(vLocal.x * 1.7 + 11.0, y * 0.16))) * smoothstep(0.35, 0.8, valueNoise(vLocal.xy * vec2(9.0, 1.2))) * step(0.8, y));
      base *= 1.0 - 0.16 * smoothstep(0.93, 0.99, fract(vLocal.x / 3.1)) - 0.12 * smoothstep(0.9, 0.98, fract(y / 1.9));
    } else if (kind == 1) {
      vec3 seam = abs(fract(vLocal / vec3(2.3, 1.75, 2.3)) - 0.5);
      float line = smoothstep(0.482, 0.497, max(seam.x * step(abs(n.x), 0.8), seam.y));
      base *= 1.0 - 0.2 * line - 0.22 * valueNoise(vec2((vLocal.x + vLocal.z) * 2.1, vLocal.y * 0.3));
    } else if (kind == 2) {
      base *= 0.75 + 0.5 * valueNoise(vLocal.xz * 1.4);
      gloss = 0.55;
    }
    // Rain and spray darken paint and make it shine, most of all on the decks.
    float wet = 0.35 + 0.65 * uRain;
    float wash = 0.0;
    if (kind == 0 && uFlip > 0.0) {
      // Each wave climbs the plating, leaves it dripping and pulls a ragged white edge along.
      float sea = textureLod(uMove[0], vWorld.xz * uPatch[0] + uShift[0], 0.0).y + textureLod(uMove[1], vWorld.xz * uPatch[1] + uShift[1], 0.0).y;
      float above = vWorld.y - sea;
      float torn = valueNoise(vec2(vLocal.x * 0.9 + uTime * 0.7, vLocal.y * 0.6)) * 0.6 + valueNoise(vec2(vLocal.x * 3.1 + uTime * 1.9, vLocal.y * 2.2)) * 0.4;
      float drip = valueNoise(vec2(vLocal.x * 2.3, vLocal.y * 0.35 + uTime * 0.9));
      base *= mix(0.62, 1.0, smoothstep(0.4, 4.2, above + drip * 1.5));
      wash = smoothstep(1.7, 0.2, above + torn * 2.2) * (0.35 + 0.65 * uWind) + smoothstep(0.72, 0.95, drip) * smoothstep(4.5, 0.8, above) * 0.22 * uWind;
    }
    base *= mix(1.0, 0.72, wet);
    gloss = kind == 4 ? 0.95 : gloss + 0.3 * wet * (0.4 + 0.6 * max(n.y, 0.0));

    vec3 light = skyDome(n) * vShade * 1.15;
    // Light thrown back by the sea reaches the undersides.
    light += hazeLight(normalize(vec3(v.x, 0.05, v.z - 0.01))) * 0.2 * (0.5 - 0.5 * n.y) * (0.4 + 0.6 * vShade);
    light += uSunTint * max(dot(n, uSunDir), 0.0) * (0.25 + 0.75 * vShade) * 2.2;
    light += FLASH * flashOn(vWorld, n) * (0.3 + 0.7 * vShade);
    if (uFire > 0.0) {
      for (int i = 0; i < FIRES; i++) {
        vec3 fire = (modelFire * vec4(uFires[i], 1.0)).xyz - vWorld;
        float near = dot(fire, fire);
        light += vec3(1.0, 0.34, 0.08) * uFire * (0.3 + 0.7 * max(dot(n, normalize(fire)), 0.0)) * 95.0 / (22.0 + near);
      }
    }
    vec3 colour = mix(base, vec3(0.7, 0.75, 0.77), sat(wash)) * light;
    gloss *= 1.0 - sat(wash);

    float edge = pow(1.0 - max(dot(n, v), 0.0), 5.0);
    vec3 r = reflect(-v, n);
    r.y = abs(r.y) + 0.02;
    vec3 shine = skyLight(normalize(r), 3.2) + uSunTint * 0.6 * pow(max(dot(r, uSunDir), 0.0), 60.0);
    colour += shine * (0.035 + 0.5 * edge) * gloss * (0.25 + 0.75 * vShade);
    if (kind == 4) colour += vPaint.rgb * (0.7 + 0.3 * valueNoise(vLocal.xz * 0.9)) * mix(1.0, 0.45, uSun);
    if (kind == 5) colour = vPaint.rgb * mix(0.5, 0.25, uSun);
    result = vec4(throughAir(colour, vWorld), uFlip < 0.0 ? 1.0 : depthShare(length(toEye)));
  }
`;

const lampVertex = /* glsl */ `
  in vec3 tint;
  in float size;
  uniform float uPixels, uFlip;
  out vec3 vTint;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    world.y *= uFlip;
    vec4 view = viewMatrix * world;
    gl_Position = projectionMatrix * view;
    gl_PointSize = max(size * 2.0 * uPixels / -view.z, 3.0);
    vTint = tint;
  }
`;
const lampFragment = /* glsl */ `
  in vec3 vTint;
  out vec4 result;
  uniform float uSun, uFlip;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    float glow = exp(-r * r * 90.0) * 5.0 + exp(-r * 5.5) * 0.32 * (1.0 - smoothstep(0.7, 1.0, r));
    // Alpha 0: light is added without covering anything.
    result = vec4(vTint * glow * mix(1.0, 0.45, uSun) * (uFlip < 0.0 ? 0.25 : 1.0), 0.0);
  }
`;

/** One warship: hull, fittings and navigation lights, with its own place in the shared weather. */
export class Ship {
  readonly root = new Group();
  readonly own: {
    uFlip: IUniform<number>;
    uFire: IUniform<number>;
    uPixels: IUniform<number>;
    uFires: IUniform<readonly Vector3[]>;
    modelFire: IUniform<Matrix4>;
  };
  /** Navigation lights; a dead ship shows none. */
  readonly lights: Points;
  private readonly parts: readonly { dispose: () => void }[];

  constructor(air: Atmosphere, waves: Uniforms, geometry: BufferGeometry, flip: IUniform<number>) {
    this.own = {
      uFlip: flip, uFire: { value: 0 }, uPixels: { value: 1000 },
      uFires: { value: FIRES.map(([x, y, z]) => new Vector3(x, y, z)) }, modelFire: { value: this.root.matrixWorld },
    };
    // Mirroring reverses the winding of every triangle, so both sides are drawn.
    const material = new ShaderMaterial({
      glslVersion: GLSL3, vertexShader, fragmentShader, uniforms: { ...air, ...waves, ...this.own }, side: DoubleSide, defines: { FIRES: FIRES.length },
    });
    const body = new Mesh(geometry, material);
    const points = new BufferGeometry();
    points.setAttribute('position', new Float32BufferAttribute(LAMPS.flatMap(({ at }) => at), 3));
    points.setAttribute('tint', new Float32BufferAttribute(LAMPS.flatMap(({ colour }) => colour), 3));
    points.setAttribute('size', new Float32BufferAttribute(LAMPS.map(({ size }) => size), 1));
    const glow = new ShaderMaterial({
      glslVersion: GLSL3, vertexShader: lampVertex, fragmentShader: lampFragment, uniforms: { ...this.own, uSun: air.uSun },
      blending: AdditiveBlending, premultipliedAlpha: true, transparent: true, depthWrite: false,
    });
    const lights = new Points(points, glow);
    lights.renderOrder = 20;
    this.lights = lights;
    const all: Object3D[] = [body, lights];
    for (const part of all) part.frustumCulled = false;
    this.root.add(...all);
    this.root.rotation.order = 'YZX';
    this.parts = [geometry, material, points, glow];
  }

  place({ x, z, heading }: Berth, { heave, pitch, roll }: ShipPose): void {
    this.root.position.set(x, heave - 0.4, z);
    this.root.rotation.set(roll, heading, pitch);
    this.root.updateMatrixWorld();
  }

  dispose(): void {
    this.parts.forEach((part) => part.dispose());
  }
}
