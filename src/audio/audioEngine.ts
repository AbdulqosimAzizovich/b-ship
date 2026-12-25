import type { Settings } from '@/state/settingsStore';
import { seaState } from '@/weather/seaState';
import { strikesBetween, thunderDelay } from '@/weather/weather';
import { weatherClock } from '@/weather/weatherClock';
import { Music } from './music';
import { StormSound } from './stormSound';
import { Synth } from './synth';

export type SoundName =
  | 'click' | 'place' | 'deny' | 'lock' | 'radar' | 'launch' | 'splash' | 'hit' | 'destroyed' | 'victory' | 'defeat';

type Levels = Pick<Settings, 'master' | 'music' | 'sfx' | 'muted'>;

/** Milliseconds between two looks at the weather. */
const TICK = 80;
/** Loudness of the storm against the sounds of the game itself. */
const STORM_LEVEL = 0.7;

/** Two and a half seconds of scattered echo that grows duller as it fades. */
function createEcho(ctx: BaseAudioContext): AudioBuffer {
  const size = Math.floor(ctx.sampleRate * 2.5);
  const echo = ctx.createBuffer(2, size, ctx.sampleRate);
  for (let side = 0; side < 2; side++) {
    const out = echo.getChannelData(side);
    let dull = 0;
    for (let i = 0; i < size; i++) {
      const t = i / ctx.sampleRate;
      const hz = 250 + 4200 * Math.exp(-t / 0.35);
      dull += (Math.random() * 2 - 1 - dull) * (1 - Math.exp((-2 * Math.PI * hz) / ctx.sampleRate));
      out[i] = dull * Math.min(1, t / 0.03) * Math.exp(-t / 0.55);
    }
  }
  return echo;
}

/** Partials of struck plate steel in Hz. They fit no scale, which is what makes them sound like metal. */
const STEEL = [187, 311, 463, 702, 1090, 1580] as const;

/**
 * Every sound is synthesised, so there are no audio files to download.
 * Nothing exists until `unlock` runs inside a user gesture.
 */
class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private musicBus!: GainNode;
  private sfxBus!: GainNode;
  private noise!: AudioBuffer;
  /** Echo of open water and low cloud. Loud sounds send a share of themselves here. */
  private space!: ConvolverNode;
  private stormBus!: GainNode;
  private synth: Synth | null = null;
  private storm: StormSound | null = null;
  private music: Music | null = null;
  private ticker: number | undefined;
  private sleeper: number | undefined;
  /** Weather time up to which lightning has been heard. */
  private heard = 0;
  private inside = false;
  private levels: Levels = { master: 0.8, music: 0.45, sfx: 0.8, muted: false };

  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state !== 'running') this.wakeOrSleep();
      return;
    }
    if (typeof AudioContext === 'undefined') return;
    const ctx = new AudioContext();
    this.ctx = ctx;
    // Holds back only the loudest peaks, so thunder stays far above the rain.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.knee.value = 8;
    limiter.ratio.value = 14;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.22;
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.musicBus = ctx.createGain();
    this.sfxBus = ctx.createGain();
    this.stormBus = ctx.createGain();
    this.stormBus.gain.value = STORM_LEVEL;
    this.stormBus.connect(this.sfxBus);
    this.musicBus.connect(this.master);
    this.sfxBus.connect(this.master);
    this.master.connect(limiter).connect(ctx.destination);

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const samples = this.noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    this.space = ctx.createConvolver();
    this.space.buffer = createEcho(ctx);
    this.space.connect(this.sfxBus);

    this.setLevels(this.levels);
    this.music = new Music(ctx, this.musicBus);
    this.synth = new Synth(ctx);
    void this.raiseStorm(ctx, this.synth);
    this.heard = weatherClock.now();
    this.ticker = window.setInterval(() => this.followWeather(), TICK);
  }

  private async raiseStorm(ctx: AudioContext, synth: Synth): Promise<void> {
    const [white, pink, brown, patter] = await Promise.all([
      synth.make({ kind: 'noise', shade: 'white', seed: 11 }),
      synth.make({ kind: 'noise', shade: 'pink', seed: 23 }),
      synth.make({ kind: 'noise', shade: 'brown', seed: 37 }),
      synth.make({ kind: 'patter' }),
    ]);
    if (this.ctx !== ctx) return;
    this.storm = new StormSound(ctx, { white, pink, brown, patter }, this.stormBus);
    this.storm.setInside(this.inside, ctx.currentTime);
  }

  private followWeather(): void {
    const { ctx, storm, synth } = this;
    if (!ctx || ctx.state !== 'running') return;
    const at = ctx.currentTime;
    const time = weatherClock.now();
    const weather = weatherClock.weather();
    this.music?.update(at, weather.sun);
    if (storm && synth) {
      // Behind a still picture the wind and the swell go on breathing by the audio clock.
      storm.update(weatherClock.held ? at : time, at, weather);
      storm.slam(seaState.slam, time, at);
      // A long gap means the clock was moved, not that lightning was missed.
      if (time > this.heard && time - this.heard < 1) {
        for (const strike of strikesBetween(weatherClock.mood, this.heard, time)) {
          const due = at - (time - strike.at) + thunderDelay(strike);
          void synth.make({ kind: 'thunder', strike }).then((thunder) => {
            if (this.storm === storm) storm.clap(thunder, Math.max(due, ctx.currentTime));
          });
        }
      }
    }
    this.heard = time;
  }

  /** During play the crew is below deck and hears the storm through the hull. */
  setInside(inside: boolean): void {
    this.inside = inside;
    if (this.ctx) this.storm?.setInside(inside, this.ctx.currentTime);
  }

  setLevels(levels: Levels): void {
    this.levels = levels;
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(levels.muted ? 0 : levels.master, now, 0.04);
    this.musicBus.gain.setTargetAtTime(levels.music * 0.5, now, 0.04);
    this.sfxBus.gain.setTargetAtTime(levels.sfx, now, 0.04);
    this.wakeOrSleep();
  }

  /** Muted or hidden, the whole engine sleeps and costs nothing. The short wait lets the fade finish. */
  wakeOrSleep(): void {
    const { ctx } = this;
    if (!ctx) return;
    window.clearTimeout(this.sleeper);
    if (!document.hidden && !this.levels.muted) void ctx.resume();
    else this.sleeper = window.setTimeout(() => void ctx.suspend(), document.hidden ? 0 : 250);
  }

  dispose(): void {
    window.clearInterval(this.ticker);
    window.clearTimeout(this.sleeper);
    this.synth?.dispose();
    this.storm?.dispose();
    this.music?.dispose();
    void this.ctx?.close();
    this.ctx = this.synth = this.storm = this.music = null;
  }

  play(name: SoundName): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || this.levels.muted) return;
    const t = ctx.currentTime;
    switch (name) {
      case 'click':
        this.tone(t, 'triangle', 1250, 820, 0.05, 0.3);
        break;
      case 'place':
        this.tone(t, 'sine', 190, 95, 0.16, 0.4);
        this.burst(t, 'lowpass', 900, 260, 0.1, 0.22);
        break;
      case 'deny':
        this.tone(t, 'square', 150, 120, 0.12, 0.07);
        this.tone(t + 0.09, 'square', 120, 100, 0.12, 0.07);
        break;
      case 'lock':
        this.tone(t, 'sine', 980, 980, 0.05, 0.13);
        this.tone(t + 0.07, 'sine', 1470, 1470, 0.08, 0.13);
        break;
      case 'radar':
        this.tone(t, 'sine', 1180, 1120, 0.9, 0.13);
        this.tone(t + 0.26, 'sine', 1180, 1120, 0.8, 0.04);
        break;
      case 'launch':
        // The motor lights with a thump, then the missile tears away.
        this.burst(t, 'lowpass', 900, 140, 0.35, 0.8, { echo: 0.3 });
        this.burst(t + 0.03, 'bandpass', 420, 2600, 0.95, 1.1, { q: 0.8, attack: 0.09, echo: 0.35 });
        this.tone(t, 'sawtooth', 70, 210, 0.55, 0.1);
        break;
      case 'splash':
        // A dull blow under water, the column going up, and the drops coming down.
        this.tone(t, 'sine', 120, 42, 0.3, 0.55);
        this.burst(t, 'lowpass', 2600, 240, 0.95, 0.8, { attack: 0.05, echo: 0.25 });
        this.burst(t + 0.25, 'highpass', 1700, 3800, 1.3, 0.13, { attack: 0.3 });
        break;
      case 'hit':
        this.boom(t, 1);
        this.clang(t + 0.03, 1, 0.12);
        break;
      case 'destroyed':
        this.boom(t, 1);
        this.clang(t + 0.03, 1, 0.12);
        this.boom(t + 0.24, 0.8);
        this.boom(t + 0.55, 1.1);
        // The hull gives way: steel groans as it sinks through its notes.
        this.clang(t + 0.6, 0.55, 0.1, 2.2);
        this.tone(t + 0.6, 'sawtooth', 110, 34, 1.8, 0.1);
        this.burst(t + 0.9, 'lowpass', 700, 130, 1.9, 0.5, { attack: 0.5 });
        break;
      case 'victory':
        [146.83, 220, 293.66, 369.99, 440].forEach((hz, i) => this.brass(t + i * 0.16, hz, 2.4 - i * 0.16));
        break;
      case 'defeat':
        [220, 207.65, 174.61, 146.83].forEach((hz, i) => this.brass(t + i * 0.42, hz, 1.5));
        this.boom(t + 0.1, 0.5);
        break;
    }
  }

  /** Attack-decay envelope connected to the effects bus. */
  private envelope(t: number, seconds: number, peak: number, attack = 0.006): GainNode {
    const gain = this.ctx!.createGain();
    gain.gain.value = 0;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(peak, t + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    gain.connect(this.sfxBus);
    return gain;
  }

  private tone(t: number, type: OscillatorType, from: number, to: number, seconds: number, peak: number): void {
    const osc = this.ctx!.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + seconds);
    osc.connect(this.envelope(t, seconds, peak));
    osc.start(t);
    osc.stop(t + seconds + 0.05);
  }

  private burst(
    t: number, type: BiquadFilterType, from: number, to: number, seconds: number, peak: number,
    { q = 0.7, attack = 0.012, echo = 0 } = {},
  ): void {
    const source = this.ctx!.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const filter = this.ctx!.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(from, t);
    filter.frequency.exponentialRampToValueAtTime(to, t + seconds);
    const shaped = this.envelope(t, seconds, peak, attack);
    source.connect(filter).connect(shaped);
    if (echo > 0) this.send(shaped, echo);
    source.start(t, Math.random());
    source.stop(t + seconds + 0.05);
  }

  private send(from: AudioNode, share: number): void {
    const gain = this.ctx!.createGain();
    gain.gain.value = share;
    from.connect(gain).connect(this.space);
  }

  private boom(t: number, size: number): void {
    this.tone(t, 'sine', 130, 32, 0.8 * size, 0.8);
    this.burst(t, 'lowpass', 3600, 110, 1.05 * size, 1, { attack: 0.004, echo: 0.5 });
    this.burst(t, 'bandpass', 2400, 600, 0.18, 0.6, { attack: 0.002, echo: 0.3 });
    // Splinters rattling down after the blast.
    for (let i = 0; i < 7; i++) {
      const hz = 900 + Math.random() * 3200;
      this.burst(t + 0.18 + Math.random() * 0.7 * size, 'bandpass', hz, hz * 0.8, 0.05, 0.16 * Math.random() + 0.04, { q: 5, attack: 0.002, echo: 0.3 });
    }
  }

  private clang(t: number, pitch: number, peak: number, seconds = 0.9): void {
    STEEL.forEach((hz, i) => this.tone(t, 'sine', hz * pitch, hz * pitch * 0.985, seconds / (1 + i * 0.35), peak / (1 + i * 0.5)));
  }

  private brass(t: number, hz: number, seconds: number): void {
    const filter = this.ctx!.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(300, t);
    filter.frequency.linearRampToValueAtTime(1700, t + 0.2);
    filter.frequency.linearRampToValueAtTime(500, t + seconds);
    filter.connect(this.envelope(t, seconds, 0.13, 0.05));
    for (const detune of [-6, 6]) {
      const osc = this.ctx!.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = hz;
      osc.detune.value = detune;
      osc.connect(filter);
      osc.start(t);
      osc.stop(t + seconds + 0.05);
    }
  }
}

export const audio = new AudioEngine();
