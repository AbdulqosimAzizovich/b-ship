/** Dark voicings in Hz for the storm. The drone drifts between them. */
const CHORDS = [
  [73.42, 110, 146.83, 220],
  [65.41, 98, 155.56, 196],
  [58.27, 87.31, 146.83, 174.61],
  [55, 82.41, 130.81, 164.81],
] as const;
const CHORD_SECONDS = 14;

/** D major with an open ninth, in the key of the victory fanfare. It rises with the sun. */
const SUNLIGHT = [146.83, 220, 293.66, 369.99, 659.26] as const;

/** Slow chords under everything: a low drone in the storm, a warm open chord while the sun is out. */
export class Music {
  private readonly voices: OscillatorNode[];
  private readonly dark: GainNode;
  private readonly light: GainNode;
  private readonly glow: BiquadFilterNode;
  private readonly started: OscillatorNode[] = [];
  private chord = 0;

  constructor(private readonly ctx: BaseAudioContext, destination: AudioNode) {
    const murk = ctx.createBiquadFilter();
    murk.type = 'lowpass';
    murk.frequency.value = 340;
    this.dark = ctx.createGain();
    this.dark.gain.value = 0;
    murk.connect(this.dark).connect(destination);
    this.voices = CHORDS[0].map((hz, i) => this.voice(i < 2 ? 'sawtooth' : 'triangle', hz, i % 2 ? 5 : -5, murk));
    this.sway(0.05, 130, murk.frequency);

    this.glow = ctx.createBiquadFilter();
    this.glow.type = 'lowpass';
    this.glow.frequency.value = 500;
    this.light = ctx.createGain();
    this.light.gain.value = 0;
    this.glow.connect(this.light).connect(destination);
    SUNLIGHT.forEach((hz, i) => {
      // Every note breathes at its own pace, so the chord shimmers instead of standing still.
      const breath = ctx.createGain();
      breath.gain.value = 0.62 / (1 + i * 0.35);
      this.sway(0.06 + i * 0.017, 0.3 / (1 + i * 0.35), breath.gain);
      breath.connect(this.glow);
      this.voice('triangle', hz, -4, breath);
      this.voice('sine', hz, 5, breath);
    });
  }

  private voice(type: OscillatorType, hz: number, detune: number, to: AudioNode): OscillatorNode {
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = hz;
    osc.detune.value = detune;
    osc.connect(to);
    osc.start();
    this.started.push(osc);
    return osc;
  }

  private sway(hz: number, depth: number, target: AudioParam): void {
    const amount = this.ctx.createGain();
    amount.gain.value = depth;
    this.voice('sine', hz, 0, amount);
    amount.connect(target);
  }

  update(at: number, sun: number): void {
    this.dark.gain.setTargetAtTime(0.1 * (1 - 0.65 * sun), at, 2);
    this.light.gain.setTargetAtTime(0.06 * sun, at, 1.6);
    this.glow.frequency.setTargetAtTime(500 + 1500 * sun, at, 2);
    const chord = Math.floor(at / CHORD_SECONDS) % CHORDS.length;
    if (chord === this.chord) return;
    this.chord = chord;
    CHORDS[chord]!.forEach((hz, i) => this.voices[i]!.frequency.setTargetAtTime(hz, at, 1.6));
  }

  dispose(): void {
    this.started.forEach((osc) => osc.stop());
  }
}
