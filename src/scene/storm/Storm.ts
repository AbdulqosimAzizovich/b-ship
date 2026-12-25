import {
  Color, Group, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, PerspectiveCamera, RGBAFormat, Scene, Vector2, Vector3, WebGLRenderTarget,
  type Camera, type Object3D, type WebGLRenderer,
} from 'three';
import { seaState } from '@/weather/seaState';
import { flashLevel, gustAt, strikesBetween, type Mood, type Strike, type Weather } from '@/weather/weather';
import { FIRES, Ship } from '../ship/Ship';
import { buildWarship } from '../ship/warship';
import { createAtmosphere, updateAtmosphere } from './atmosphere';
import { CloudPass } from './CloudPass';
import { Fire, flicker } from './Fire';
import { Lens } from './Lens';
import { CLOUD_BASE, LEADER, Lightning } from './Lightning';
import { Ocean } from './Ocean';
import { Rain } from './Rain';
import { ShipMotion } from './shipMotion';
import { Sky } from './Sky';
import { BowSpray, Spindrift } from './Spray';
import { stageFor, type Stage } from './stage';
import { Title, type TitleText } from './Title';
import { WavePass } from './WavePass';
import { WaveField, WIND } from './waves';

const CLEAR = new Color();
const CENTRE = new Vector3();
/** Metres per second the ship makes through the water. */
const SPEED = 4.2;
/** Metres per second of a full gale near the surface. */
const GALE = 21;

export interface FrameInput {
  time: number;
  weather: Weather;
  mood: Mood;
  title: TitleText | null;
  /** Skips every journey: the frame shows things at rest. */
  still: boolean;
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/**
 * The storm at sea. Each frame runs the same chain: waves, ship, clouds, scene, lens.
 * Everything visible depends on weather time alone, so any moment can be drawn again exactly.
 */
export class Storm {
  private readonly air = createAtmosphere();
  private readonly field = new WaveField();
  private readonly motion = new ShipMotion();
  private readonly waves: WavePass;
  private readonly clouds: CloudPass;
  private readonly ocean: Ocean;
  private readonly sky: Sky;
  private readonly lens: Lens;
  private readonly lightning: Lightning;
  private readonly rain: Rain;
  private readonly spray: BowSpray;
  private readonly spindrift: Spindrift;
  private readonly ship: Ship;
  private readonly fire: Fire;
  /** 1 for the picture, -1 while the reflection is drawn. */
  private readonly flip = { value: 1 };
  private readonly title: Title;
  private readonly scene = new Scene();
  /** Things that stand in the water, drawn a second time upside down for their reflection. */
  private readonly standing = new Group();
  private readonly mirrored = new Scene();
  private readonly mirror = new WebGLRenderTarget(4, 4, {
    type: HalfFloatType, format: RGBAFormat, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter,
  });
  private readonly camera = new PerspectiveCamera(30, 1, 1, 12000);
  private readonly image = new WebGLRenderTarget(4, 4, {
    type: HalfFloatType, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter,
  });
  private stage: Stage = stageFor('cycle', false);
  private last: number | null = null;
  private height = 900;
  /** Pulls lightning into view on narrow screens. */
  private spread = 1;
  private strikes: Strike[] = [];
  private shape = '';
  private view = '';
  private placed: Mood | null = null;
  private skyChanged = true;
  private gone = false;

  constructor(private readonly gl: WebGLRenderer) {
    this.waves = new WavePass(256, Math.min(8, gl.capabilities.getMaxAnisotropy()));
    this.clouds = new CloudPass(this.air, { width: 576, height: 270, steps: 36, detail: 96 });
    this.ocean = new Ocean(this.air, this.waves.uniforms, { columns: 240, rows: 360, texels: 256 });
    this.sky = new Sky(this.air);
    this.lens = new Lens(this.air, { samples: 40, levels: 5 });
    this.ship = new Ship(this.air, this.waves.uniforms, buildWarship(), this.flip);
    this.fire = new Fire(this.air, this.clouds.own.uNoise, FIRES);
    this.title = new Title(this.air, this.flip);
    this.standing.add(this.ship.root, this.title.mesh);
    this.lightning = new Lightning(this.air);
    this.rain = new Rain(this.air, 9000);
    const { uFoam, uFan } = this.ocean.own;
    this.spray = new BowSpray(this.air, uFoam);
    this.spindrift = new Spindrift(this.air, this.waves.uniforms, uFoam, uFan, 1400);
    this.ocean.own.uMirror.value = this.mirror.texture;
    this.scene.add(this.ocean.mesh, this.sky.mesh, this.standing, this.fire.mesh, this.lightning.mesh, this.rain.mesh, this.spray.mesh, this.spindrift.mesh);
  }

  /** Compiles shaders and paints the noise textures in small steps. Resolves when frames can be drawn. */
  async prepare(): Promise<void> {
    const { gl } = this;
    const compile = async (target: WebGLRenderTarget | null, parts: readonly (readonly [Object3D, Camera])[]) => {
      const waiting = parts.map(([scene, camera]) => {
        // The kind of target is part of a program's identity, so it must be in place first.
        gl.setRenderTarget(target);
        return gl.compileAsync(scene, camera);
      });
      gl.setRenderTarget(null);
      await Promise.all(waiting);
    };
    await Promise.all([
      compile(this.image, [[this.scene, this.camera], this.waves.parts, this.clouds.parts, ...this.lens.parts]),
      compile(null, [this.lens.last]),
    ]);
    if (this.gone) return;
    for (const _ of this.clouds.prepare(gl)) {
      await nextFrame();
      if (this.gone) return;
    }
    this.ocean.prepare(gl);
  }

  /** `scale` shrinks the working picture; the last step enlarges it to the full width and height again. */
  resize(fullWidth: number, fullHeight: number, scale: number, mood: Mood): void {
    const shape = `${fullWidth} ${fullHeight} ${scale} ${mood}`;
    if (shape === this.shape) return;
    this.shape = shape;
    const width = Math.round(fullWidth * scale);
    const height = Math.round(fullHeight * scale);
    const portrait = width / height < 0.95;
    this.stage = stageFor(mood, portrait);
    const { fov, horizon, eye, sun, glare } = this.stage;
    this.air.uGlare.value = glare;
    this.camera.fov = fov;
    this.camera.aspect = width / height;
    this.camera.position.set(0, eye, 0);
    // The camera stays level and its film shifts, so the horizon keeps an exact height on screen.
    this.camera.setViewOffset(width, height, 0, (0.5 - horizon) * height, width, height);
    const tall = 2 * Math.tan((fov * Math.PI) / 360);
    const wide = tall * this.camera.aspect;
    this.lens.own.uView.value.set(wide, tall, 1 - horizon);
    this.lens.own.uSunAt.value.set(sun[0], 1 - sun[1], this.camera.aspect);
    this.air.uSunDir.value.set((sun[0] - 0.5) * wide, (horizon - sun[1]) * tall, -1).normalize();
    this.air.uWindow.value.x = Math.atan(wide / 2) + 0.14;
    this.ocean.own.uFan.value = Math.atan(wide / 2) + 0.07;
    this.image.setSize(width, height);
    this.mirror.setSize(Math.round(width / 3), Math.round(height / 3));
    this.ship.own.uPixels.value = height / tall;
    for (const { own } of [this.ocean, this.lightning, this.rain]) own.uScreen.value.set(width, height);
    this.rain.own.uFocal.value = height / tall;
    this.height = height;
    this.spread = Math.min(1, Math.atan(wide / 2) / 0.36);
    this.lens.resize(width, height);
    this.title.resize(width, height, height / tall);
    // A new shape shows another part of the sky; a new mood moves the ship as well.
    const view = (fullWidth / fullHeight).toFixed(3);
    if (view !== this.view) this.skyChanged = true;
    if (mood !== this.placed) this.last = null;
    this.view = view;
    this.placed = mood;
  }

  /** Draws one frame. Returns false while the words are still waiting for their typeface. */
  frame({ time, weather, mood, title, still }: FrameInput): boolean {
    const { gl, air, field, stage } = this;
    const fresh = still || this.last === null || time < this.last || time - this.last > 1;
    const dt = fresh ? 1 / 60 : time - this.last!;
    this.last = time;

    const bow = new Vector2(Math.cos(stage.ship.heading), -Math.sin(stage.ship.heading));
    const move = (t: number) => {
      const way = SPEED * t;
      field.update(t, weather.sea, weather.wind, { x: bow.x * way, z: bow.y * way });
    };
    const blow = GALE * weather.wind * gustAt(time);
    const relative = { x: WIND.x * blow - bow.x * SPEED, z: WIND.z * blow - bow.y * SPEED };
    const lost = mood === 'defeat';
    const sail = (step: number, visible: boolean) => {
      this.motion.update(step, field, stage.ship);
      if (!visible) return;
      const { heave, pitch, roll } = this.motion.pose;
      // A beaten ship settles by the stern and leans towards the viewer.
      this.ship.place(stage.ship, lost ? { heave: heave - 1.6, pitch: pitch * 0.7 + 0.055, roll: roll * 0.7 - 0.2 } : { heave, pitch, roll });
      this.spray.update(step, field, stage.ship, this.motion.slam, relative);
      if (lost) this.fire.update(step, this.ship.root.matrixWorld, relative);
    };
    if (fresh) {
      // Run the sea for a while first, so even the first frame shows a ship under way.
      this.spray.clear();
      this.fire.clear();
      for (let ago = 18; ago > 0; ago -= 0.05) {
        move(time - ago);
        sail(0.05, ago < (lost ? 7 : 3));
      }
    }
    move(time);
    if (!fresh) sail(dt, true);
    seaState.slam = fresh ? 0 : this.motion.slam;
    this.title.show(title, fresh);
    this.title.update(dt);

    updateAtmosphere(air, weather, time);
    const ahead = time + LEADER;
    if (fresh) this.strikes = [...strikesBetween(mood, ahead - 2, ahead)];
    else this.strikes = [...this.strikes.filter(({ at }) => time - at < 2), ...strikesBetween(mood, ahead - dt, ahead)];
    const strike = this.strikes.at(-1);
    const age = strike ? time - strike.at : 9;
    const bearing = (strike?.bearing ?? 0) * this.spread;
    const foot = new Vector3(Math.sin(bearing), 0, -Math.cos(bearing)).multiplyScalar(strike?.distance ?? 1);
    air.uFlash.value.set(foot.x, CLOUD_BASE + (strike?.kind === 'sheet' ? 260 : 0), foot.z, flashLevel(age) * (strike?.power ?? 0) * 1.7);
    this.lightning.show(strike, foot, age, this.height);
    // Down at sea level, and with the ship under way.
    this.rain.update(dt, weather.rain, { x: WIND.x * blow * 0.62, z: WIND.z * blow * 0.62 });

    this.ocean.own.uShip.value.set(stage.ship.x, stage.ship.z, bow.x, -bow.y);
    this.ocean.own.uTravel.value.copy(bow).multiplyScalar((SPEED * time) % 1e5);
    this.waves.render(gl, field, dt);
    // A new view needs several looks before the noise averages out.
    if (fresh || this.skyChanged) this.clouds.renew(gl, fresh ? 12 : 5);
    else this.clouds.render(gl);
    this.skyChanged = false;
    // A held or first frame also needs foam that has had time to gather.
    if (fresh) for (let ago = 5; ago >= 0; ago -= 0.125) {
      move(time - ago);
      this.waves.render(gl, field, 0.125);
    }

    const sway = gustAt(time * 0.6) - 1;
    // The viewer floats too. The view stays level, so the horizon does not move, only the sea around it.
    this.camera.position.set(Math.sin(time * 0.21) * 0.7, stage.eye + field.sample(0, -8).height * 0.42, 0);
    this.camera.rotation.set(0, 0, sway * 0.02 * weather.sea);
    this.camera.updateMatrixWorld();
    this.sky.unproject.value.copy(this.camera.matrixWorld).multiply(this.camera.projectionMatrixInverse);

    this.fire.mesh.visible = lost;
    this.ship.lights.visible = !lost;
    this.ship.own.uFire.value = lost ? flicker(time) : 0;
    this.ocean.own.uFires.value.forEach((fire, i) => {
      const [x, y, z] = FIRES[i]!;
      const { x: wx, y: wy, z: wz } = CENTRE.set(x, y + 2, z).applyMatrix4(this.ship.root.matrixWorld);
      fire.set(wx, wy, wz, lost ? flicker(time + i * 7.3) * 1.5 : 0);
    });
    this.renderMirror();
    gl.setRenderTarget(this.image);
    gl.render(this.scene, this.camera);
    this.lens.own.uShaft.value.set(1, 0.72, 0.4).multiplyScalar(weather.sun * 0.42 * stage.rays);
    this.lens.own.uGrain.value = time;
    // The eye opens a little when the sun is out: the storm stays dark enough for its lightning to shock.
    this.lens.own.uExposure.value = 0.94 + 0.31 * weather.sun;
    this.lens.render(gl, this.image, weather.sun > 0.01);
    return this.title.ready;
  }

  private renderMirror(): void {
    const { gl, flip } = this;
    this.mirrored.add(this.standing);
    flip.value = -1;
    gl.setRenderTarget(this.mirror);
    const alpha = gl.getClearAlpha();
    gl.getClearColor(CLEAR);
    gl.setClearColor(0x000000, 0);
    gl.render(this.mirrored, this.camera);
    gl.setClearColor(CLEAR, alpha);
    flip.value = 1;
    this.scene.add(this.standing);
  }

  /** After a lost graphics context there is nothing left to free. */
  dispose(contextLost: boolean): void {
    this.gone = true;
    seaState.slam = 0;
    if (contextLost) return;
    [this.waves, this.clouds, this.ocean, this.sky, this.lens, this.lightning, this.rain, this.spray, this.spindrift, this.title, this.fire, this.ship, this.mirror, this.image].forEach((part) => part.dispose());
  }
}
