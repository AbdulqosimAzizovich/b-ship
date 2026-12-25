import { gustAt, type Weather } from '@/weather/weather';
import { LOOP } from './noise';

export interface StormBuffers {
  readonly white: AudioBuffer;
  readonly pink: AudioBuffer;
  readonly brown: AudioBuffer;
  readonly patter: AudioBuffer;
}

interface Layer {
  readonly gain: GainNode;
  readonly filter: BiquadFilterNode;
}

/** Rails, wires and the mast, each singing on its own note once a gust passes its threshold: Hz, sharpness, gust, pan. */
const HOWLS = [
  [310, 9, 0.86, -0.45],
  [470, 13, 0.95, 0.4],
  [735, 17, 1.02, -0.15],
  [1480, 30, 1.1, 0.55],
] as const;

/** Slow uneven swell of the surf, 0..1. Each layer of water uses its own offset. */
const surge = (time: number, offset: number): number => {
  const wave = (seconds: number, share: number, turn: number) => share * Math.sin((time * Math.PI * 2) / seconds + offset * turn);
  return (0.5 + wave(8.9, 0.28, 1) + wave(5.3, 0.16, 2.1) + wave(3.1, 0.06, 3.7)) ** 2;
};

/** Metres per second at which a plunging bow starts to be heard. */
const SLAM = 2.4;

/**
 * Wind, rain and sea built from noise, and the claps and slams on top of them.
 * `update` may be called live or ahead of time, which lets a whole cycle be rendered and measured.
 */
export class StormSound {
  private readonly out: GainNode;
  private readonly wall: BiquadFilterNode;
  private readonly floor: BiquadFilterNode;
  private readonly wind: { rush: Layer; body: Layer; howls: readonly Layer[] };
  private readonly rain: { hiss: Layer; patter: Layer };
  private readonly sea: { deep: Layer; near: readonly Layer[]; lap: Layer };
  private readonly sources: AudioBufferSourceNode[] = [];
  private lastSlam = -9;
  private slamBefore = 0;

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly buffers: StormBuffers,
    destination: AudioNode,
  ) {
    const { white, pink, brown, patter } = buffers;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.wall = ctx.createBiquadFilter();
    this.wall.type = 'lowpass';
    this.wall.Q.value = 0.4;
    this.wall.frequency.value = 18000;
    // Notes too deep for most speakers would only push everything else down.
    this.floor = ctx.createBiquadFilter();
    this.floor.type = 'highpass';
    this.floor.frequency.value = 48;
    this.out.connect(this.wall).connect(this.floor).connect(destination);

    this.wind = {
      // Air rushing past the ears, and the deep push behind it.
      rush: this.layer(pink, 'bandpass', 520, 0.45, 0),
      body: this.layer(brown, 'lowpass', 260, 0.5, 0),
      howls: HOWLS.map(([hz, q, , pan]) => this.layer(pink, 'bandpass', hz, q, pan)),
    };
    this.rain = {
      hiss: this.layer(white, 'bandpass', 3300, 0.27, 0),
      patter: this.layer(patter, 'highshelf', 6000, 0.7, 0),
    };
    this.rain.patter.filter.gain.value = -6;
    this.sea = {
      deep: this.layer(brown, 'lowpass', 150, 0.6, 0),
      near: [this.layer(pink, 'bandpass', 620, 0.4, -0.5), this.layer(pink, 'bandpass', 880, 0.45, 0.55)],
      lap: this.layer(pink, 'bandpass', 900, 1.1, 0.1),
    };
  }

  /** One looping noise through a filter, a volume and a place between the ears. */
  private layer(buffer: AudioBuffer, type: BiquadFilterType, hz: number, q: number, pan: number): Layer {
    const { ctx } = this;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    // Layers that share a buffer start at different places and run at different speeds.
    const order = this.sources.length;
    source.playbackRate.value = 1 - (order % 5) * 0.037;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = hz;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const place = ctx.createStereoPanner();
    place.pan.value = pan;
    source.connect(filter).connect(gain).connect(place).connect(this.out);
    source.start(0, (order * 1.7) % LOOP);
    this.sources.push(source);
    return { gain, filter };
  }

  /** Below deck the storm is dull and far away; on the open sea it is all around. */
  setInside(inside: boolean, at: number): void {
    this.wall.frequency.setTargetAtTime(inside ? 260 : 18000, at, 0.35);
    this.out.gain.setTargetAtTime(inside ? 0.27 : 1, at, 0.8);
  }

  /** Follows the weather. `time` is weather time and `at` the matching moment of the audio clock. */
  update(time: number, at: number, { wind, rain, sea }: Weather): void {
    const gust = gustAt(time);
    const follow = (param: AudioParam, value: number, lag = 0.22) => param.setTargetAtTime(value, at, lag);
    const push = wind ** 1.6 * gust ** 2;

    follow(this.wind.rush.gain.gain, 0.21 * push + 0.005);
    follow(this.wind.rush.filter.frequency, 330 + 330 * wind * gust);
    follow(this.wind.body.gain.gain, 0.17 * push);
    this.wind.howls.forEach(({ gain, filter }, i) => {
      const [hz, , from] = HOWLS[i]!;
      follow(filter.frequency, hz * (0.78 + 0.24 * gust), 0.35);
      follow(gain.gain, wind ** 2 * Math.max(0, gust - from) * (hz > 1000 ? 0.8 : 2.6), 0.3);
    });

    follow(this.rain.hiss.gain.gain, rain * (0.05 + 0.03 * gust));
    follow(this.rain.patter.gain.gain, rain ** 1.5 * 0.34);

    follow(this.sea.deep.gain.gain, sea * (0.1 + 0.26 * surge(time, 0)));
    this.sea.near.forEach(({ gain, filter }, i) => {
      const swell = surge(time, 1.3 + i * 2.2);
      follow(gain.gain, sea * (0.03 + 0.4 * swell), 0.3);
      follow(filter.frequency, 380 + 900 * swell, 0.3);
    });
    // In the quiet, small water slaps softly against the hull.
    const lap = Math.max(0, Math.sin(time * 2.05) * Math.sin(time * 0.83 + 1) * Math.sin(time * 0.37 + 2)) ** 1.5;
    follow(this.sea.lap.gain.gain, (1 - sea) * 0.11 * lap + 0.002, 0.09);
  }

  clap(thunder: AudioBuffer, at: number): void {
    const source = this.ctx.createBufferSource();
    source.buffer = thunder;
    const gain = this.ctx.createGain();
    gain.gain.value = 0.85;
    source.connect(gain).connect(this.out);
    source.start(at);
  }

  /** The bow falling into a wave: a thud through the hull, then water flung up and raining down. */
  slam(speed: number, time: number, at: number): void {
    // Only the start of a plunge counts, and the sea needs a moment between two of them.
    const starts = speed > SLAM && this.slamBefore <= SLAM;
    this.slamBefore = speed;
    if (!starts || Math.abs(time - this.lastSlam) < 1.6) return;
    this.lastSlam = time;
    const force = Math.min(1, speed / 6.5);
    const { white, pink, brown } = this.buffers;
    this.hit(brown, 'lowpass', 260, 80, at, 0.03, 1, 3.4 * force);
    this.hit(pink, 'lowpass', 2400, 320, at + 0.05, 0.14, 1.9, 1.5 * force);
    this.hit(white, 'highpass', 1700, 3200, at + 0.28, 0.4, 2.5, 0.24 * force);
  }

  /** One burst of noise that rises, sweeps its filter and dies away. */
  private hit(buffer: AudioBuffer, type: BiquadFilterType, from: number, to: number, at: number, attack: number, seconds: number, peak: number): void {
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(from, at);
    filter.frequency.exponentialRampToValueAtTime(to, at + seconds);
    const gain = this.ctx.createGain();
    // Silent until its moment: a single sample at full volume would click.
    gain.gain.value = 0;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(peak, at + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
    source.connect(filter).connect(gain).connect(this.out);
    source.start(at, (at * 1.37) % (LOOP - 3), seconds + 0.1);
  }

  dispose(): void {
    this.sources.forEach((source) => source.stop());
    this.floor.disconnect();
  }
}
