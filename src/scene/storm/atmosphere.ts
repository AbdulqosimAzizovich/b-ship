import { Color, Vector2, Vector3, Vector4, type Texture } from 'three';
import type { Weather } from '@/weather/weather';

/** Angles covered by the cloud texture: half width, lowest and highest elevation, in radians. */
export const LOWEST_ELEVATION = -0.012;
export const HIGHEST_ELEVATION = 0.44;

/** Colours of air and light in linear units, before exposure. */
const GALE = {
  ambient: new Color(0.142, 0.172, 0.2), side: new Color(0.09, 0.112, 0.128), haze: new Color(0.056, 0.072, 0.083),
  sky: new Color(0.085, 0.106, 0.124), fog: 1 / 1700,
};
const CLEARING = {
  ambient: new Color(0.092, 0.116, 0.145), side: new Color(0.05, 0.052, 0.056), haze: new Color(0.062, 0.076, 0.092),
  sky: new Color(0.16, 0.2, 0.25), fog: 1 / 6200,
};
const SUNLIGHT = new Color(1, 0.7, 0.36);

/** Uniforms every material in the scene shares by reference: set once per frame, seen everywhere. */
export const createAtmosphere = () => ({
  uClouds: { value: null as Texture | null },
  uWindow: { value: new Vector3(0.6, LOWEST_ELEVATION, HIGHEST_ELEVATION) },
  uSunDir: { value: new Vector3(0, 0.17, -1).normalize() },
  uSunTint: { value: new Color() },
  /** Tightens the glow around the sun, so a narrow view is not drowned in it. */
  uGlare: { value: 1 },
  uAmbient: { value: new Color() },
  uSide: { value: new Color() },
  uHaze: { value: new Color() },
  uSky: { value: new Color() },
  uFog: { value: 1 / 1500 },
  /** Position of the current flash in metres, and its brightness. */
  uFlash: { value: new Vector4(0, 700, -1500, 0) },
  uRain: { value: 1 },
  uWind: { value: 1 },
  uSun: { value: 0 },
  uTime: { value: 0 },
  uDrift: { value: new Vector2() },
});
export type Atmosphere = ReturnType<typeof createAtmosphere>;

export function updateAtmosphere(air: Atmosphere, { sun, rain, wind }: Weather, time: number): void {
  // Air clears with the rain, colour follows the light.
  const clear = Math.max(sun * 0.6, 1 - rain) * 0.55 + sun * 0.45;
  air.uAmbient.value.lerpColors(GALE.ambient, CLEARING.ambient, sun);
  air.uSide.value.lerpColors(GALE.side, CLEARING.side, sun);
  air.uHaze.value.lerpColors(GALE.haze, CLEARING.haze, clear);
  air.uSky.value.lerpColors(GALE.sky, CLEARING.sky, sun);
  air.uSunTint.value.copy(SUNLIGHT).multiplyScalar(sun * sun * 1.7);
  air.uFog.value = GALE.fog * (CLEARING.fog / GALE.fog) ** clear;
  air.uRain.value = rain;
  air.uWind.value = wind;
  air.uSun.value = sun;
  air.uTime.value = time % 3600;
  air.uDrift.value.set(time * 15, time * 5);
}

/** Small helpers used by most shaders. */
export const COMMON = /* glsl */ `
  #define PI 3.14159265
  float sat(float x) { return clamp(x, 0.0, 1.0); }
  float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float valueNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  /* Interleaved gradient noise: a dither pattern the eye reads as smooth. */
  float dither(vec2 pixel) { return fract(52.9829189 * fract(dot(pixel, vec2(0.06711056, 0.00583715)))); }
`;

/** Light in the air. Sky, sea, ship and spray all call this, so they always sit in the same weather. */
export const ATMOSPHERE = /* glsl */ `
  uniform sampler2D uClouds;
  uniform vec3 uWindow, uSunDir, uSunTint, uAmbient, uSide, uHaze, uSky;
  uniform vec4 uFlash;
  uniform vec2 uDrift;
  uniform float uFog, uRain, uWind, uSun, uTime, uGlare;
  const vec3 FLASH = vec3(0.72, 0.86, 1.0);

  vec2 windowUv(vec3 d) {
    float side = atan(d.x, -d.z);
    float up = atan(d.y, length(d.xz));
    return clamp(vec2(side / uWindow.x * 0.5 + 0.5, (up - uWindow.y) / (uWindow.z - uWindow.y)), 0.003, 0.997);
  }

  /* 1 straight at the sun, falling off to 0 around it. */
  float sunward(vec3 d) { return max(1.0 - (1.0 - dot(d, uSunDir)) * uGlare, 0.0); }

  /* Colour of the air itself, looking far along d. */
  vec3 hazeLight(vec3 d) {
    float mu = sunward(d);
    float towards = 0.5 + 0.5 * dot(d, uSunDir);
    vec3 c = uHaze * mix(0.74, 1.16, towards * towards * towards);
    c += uSunTint * (0.012 * towards * towards + 0.045 * pow(mu, 24.0) + 0.09 * pow(mu, 220.0));
    vec3 toFlash = normalize(uFlash.xyz - cameraPosition);
    c += FLASH * uFlash.w * (0.055 + 0.36 * pow(max(dot(d, toFlash), 0.0), 22.0));
    return c;
  }

  /* Clouds, the sky behind them and the air in front. The sun's disc and the bolts are drawn elsewhere. */
  vec3 skyLight(vec3 d, float lod) {
    vec4 cloud = textureLod(uClouds, windowUv(d), lod);
    float mu = sunward(d);
    float open = cloud.a;
    vec3 behind = mix(uSky, uSky * vec3(0.55, 0.72, 0.95), sat(d.y * 3.0));
    behind += uSunTint * (0.09 * pow(mu, 16.0) + 0.5 * pow(mu, 240.0));
    // Thin cloud scatters sunlight forward, which gives gaps their bright rims.
    vec3 lit = cloud.r * uAmbient + cloud.g * (uSide + uSunTint * (0.012 + 0.05 * pow(mu, 12.0) + 0.9 * pow(mu, 190.0)));
    vec3 at = cameraPosition + d * cloud.b * 1000.0;
    float reach = length(at - uFlash.xyz) / 520.0;
    float relief = 0.3 + 1.5 * cloud.r / max(1.0 - open, 0.05);
    lit += FLASH * uFlash.w * (1.0 - open) * relief / (1.0 + reach * reach * reach);
    vec3 c = behind * open + lit;
    float air = exp(-cloud.b * 1000.0 * uFog * 0.2) * smoothstep(-0.004, 0.05, d.y);
    return mix(hazeLight(d), c, air);
  }

  /* Average light from the sky above a surface facing n. */
  vec3 skyDome(vec3 n) {
    vec3 zenith = uAmbient * mix(0.95, 0.7, uSun);
    vec3 edge = hazeLight(normalize(vec3(n.x, 0.06, n.z) + vec3(0.0, 0.0, 1e-3)));
    return mix(edge, zenith, 0.5 + 0.5 * n.y);
  }

  /* Light a flash throws on a surface at p. */
  float flashOn(vec3 p, vec3 n) {
    vec3 l = uFlash.xyz - p;
    float far = length(l) / 900.0;
    return uFlash.w * (0.25 + 0.75 * max(dot(n, l / (far * 900.0)), 0.0)) / (0.6 + far * far);
  }

  /* How much sunlit air lies in front of a surface. Kept in the picture's alpha channel for the sun shafts. */
  float depthShare(float far) { return 1.0 - exp(-far / 1500.0); }

  /* Fades a surface into the air between it and the viewer. Rain hangs in uneven curtains. */
  vec3 throughAir(vec3 colour, vec3 world) {
    vec3 ray = world - cameraPosition;
    float far = length(ray);
    float curtain = valueNoise(world.xz / 210.0 - uDrift / 90.0) * 0.7 + 0.65;
    float air = 1.0 - exp(-far * uFog * mix(1.0, curtain, uRain));
    return mix(colour, hazeLight(ray / far), air);
  }
`;
