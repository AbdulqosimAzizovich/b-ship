import {
  CanvasTexture, GLSL3, LinearFilter, LinearMipmapLinearFilter, Mesh, PlaneGeometry, ShaderMaterial, Vector2, type IUniform,
} from 'three';
import { ATMOSPHERE, COMMON, type Atmosphere } from './atmosphere';

/** Metres from the viewer. Far enough for the letters to stand beyond the ship, close enough to be seen through rain. */
const DISTANCE = 900;
/** Metres of the letters' feet that stay under water, so waves can wash around them. */
const SUNK = 3;

const vertexShader = /* glsl */ `
  uniform float uFlip;
  uniform vec2 uSize;
  out vec2 vUv;
  out vec3 vWorld;
  void main() {
    vUv = uv;
    vec4 world = modelMatrix * vec4(position.xy * uSize, 0.0, 1.0);
    vWorld = world.xyz;
    world.y *= uFlip;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;
const fragmentShader = /* glsl */ `
  in vec2 vUv;
  in vec3 vWorld;
  out vec4 result;
  uniform sampler2D uText;
  uniform float uFlip, uTall;
  ${COMMON}
  ${ATMOSPHERE}
  void main() {
    float ink = texture(uText, vUv).a;
    if (ink < 0.004 || vWorld.y < -6.0) discard;
    float rise = sat(vWorld.y / uTall);
    vec3 colour = vec3(0.80, 0.89, 0.95) * mix(0.42, 0.62, rise);
    colour *= 0.93 + 0.07 * valueNoise(vec2(vWorld.x * 0.16, vWorld.y * 0.035));
    colour += FLASH * uFlash.w * 0.22;
    vec3 ray = normalize(vWorld - cameraPosition);
    // Sea mist gathers around the feet of the letters.
    float mist = (1.0 - smoothstep(0.0, 0.42, rise)) * mix(0.62, 0.4, uSun) + (1.0 - exp(-${DISTANCE.toFixed(1)} * uFog)) * 0.42;
    colour = mix(colour, hazeLight(ray) * 1.15, sat(mist));
    ink *= uFlip < 0.0 ? 0.55 : 1.0;
    result = vec4(colour * ink, ink);
    if (uFlip > 0.0) result.a = ink;
  }
`;

export interface TitleText {
  readonly lines: readonly string[];
  /** Font size as a share of the screen width and height; the smaller result wins. */
  readonly size: readonly [byWidth: number, byHeight: number];
  readonly centred: boolean;
}

const FONT = '"Saira Variable", ui-sans-serif, system-ui, sans-serif';
const fontAt = (pixels: number) => `700 expanded ${pixels}px ${FONT}`;

/** Words standing in the sea on the horizon, lit and veiled by the same weather as everything else. */
export class Title {
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly canvas = document.createElement('canvas');
  private readonly texture = new CanvasTexture(this.canvas);
  private readonly own = { uText: { value: this.texture }, uSize: { value: new Vector2(1, 1) }, uTall: { value: 60 } };
  private text: TitleText | null = null;
  private wanted: TitleText | null = null;
  private screen = { width: 1440, height: 900, focal: 1679 };
  private rise = 0;
  /** True once the typeface has loaded, or has failed to. */
  ready = false;

  constructor(air: Atmosphere, flip: IUniform<number>) {
    this.texture.minFilter = LinearMipmapLinearFilter;
    this.texture.magFilter = LinearFilter;
    this.texture.anisotropy = 4;
    this.mesh = new Mesh(new PlaneGeometry(1, 1), new ShaderMaterial({
      glslVersion: GLSL3, vertexShader, fragmentShader, uniforms: { ...air, ...this.own, uFlip: flip },
      transparent: true, premultipliedAlpha: true, depthWrite: false,
    }));
    this.mesh.frustumCulled = false;
    // Drawn over the lightning, which strikes farther out.
    this.mesh.renderOrder = 16;
    this.mesh.visible = false;
    const face = document.fonts.load(fontAt(100), 'BATTLESHIP');
    void face.catch(() => []).then(() => {
      this.ready = true;
      if (this.text) this.draw(this.text);
    });
  }

  resize(width: number, height: number, focal: number): void {
    this.screen = { width, height, focal };
    if (this.text && this.ready) this.draw(this.text);
  }

  /** Changes the words: the old ones sink, the new ones rise. `at once` skips the journey. */
  show(text: TitleText | null, atOnce: boolean): void {
    if (text === this.wanted && !(atOnce && this.rise < 1)) return;
    this.wanted = text;
    if (atOnce || this.rise <= 0) this.swap(atOnce ? 1 : 0);
  }

  private swap(rise: number): void {
    this.text = this.wanted;
    this.rise = this.text ? rise : 0;
    if (this.text && this.ready) this.draw(this.text);
  }

  update(dt: number): void {
    if (this.wanted === this.text) this.rise = Math.min(1, this.rise + dt / 2.6);
    else {
      this.rise -= dt / 0.7;
      if (this.rise <= 0) this.swap(0);
    }
    this.mesh.visible = this.ready && this.text !== null && this.rise > 0;
    const { value: size } = this.own.uSize;
    const eased = 1 - (1 - Math.max(0, this.rise)) ** 3;
    this.mesh.position.y = this.foot + size.y / 2 - (1 - eased) * (size.y + 8);
  }

  /** Height of the picture's lower edge when the letters stand at rest, in metres. */
  private foot = 0;

  private draw({ lines, size, centred }: TitleText): void {
    const { width, height, focal } = this.screen;
    const pixels = Math.min(size[0] * width, size[1] * height);
    const brush = this.canvas.getContext('2d')!;
    const pitch = pixels * 0.9;
    const pad = Math.ceil(pixels * 0.08);
    brush.font = fontAt(pixels);
    const spacing = `${(-0.01 * pixels).toFixed(2)}px`;
    if ('letterSpacing' in brush) brush.letterSpacing = spacing;
    const widths = lines.map((line) => brush.measureText(line).width);
    const wide = Math.ceil(Math.max(...widths)) + pad * 2;
    const tall = Math.ceil(pitch * (lines.length - 1) + pixels * 0.74) + pad * 2;
    // Resizing the canvas clears it and resets the brush.
    this.canvas.width = wide;
    this.canvas.height = tall;
    brush.font = fontAt(pixels);
    if ('letterSpacing' in brush) brush.letterSpacing = spacing;
    brush.fillStyle = '#fff';
    brush.textBaseline = 'alphabetic';
    lines.forEach((line, i) => {
      brush.fillText(line, centred ? (wide - widths[i]!) / 2 : pad, tall - pad - pitch * (lines.length - 1 - i));
    });
    this.texture.dispose();
    this.texture.needsUpdate = true;

    const metre = DISTANCE / focal;
    this.own.uSize.value.set(wide * metre, tall * metre);
    this.own.uTall.value = pixels * 0.72 * metre;
    this.foot = -pad * metre - SUNK;
    const left = 20 - pad;
    this.mesh.position.set(centred ? 0 : (left + wide / 2 - width / 2) * metre, 0, -DISTANCE);
  }

  dispose(): void {
    this.texture.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
