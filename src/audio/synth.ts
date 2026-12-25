import type { Stereo } from './noise';
import type { SynthJob, SynthReply, SynthRequest } from './synth.worker';

/** Computes long sounds on a second thread, so neither a click nor a lightning flash makes the picture stutter. */
export class Synth {
  private readonly worker = new Worker(new URL('./synth.worker.ts', import.meta.url), { type: 'module' });
  private readonly waiting = new Map<number, (buffer: AudioBuffer) => void>();
  private count = 0;

  constructor(private readonly ctx: BaseAudioContext) {
    this.worker.addEventListener('message', ({ data }: MessageEvent<SynthReply>) => {
      this.waiting.get(data.id)?.(toBuffer(this.ctx, data.sound));
      this.waiting.delete(data.id);
    });
  }

  make(job: SynthJob): Promise<AudioBuffer> {
    const request: SynthRequest = { id: this.count++, rate: this.ctx.sampleRate, job };
    return new Promise((resolve) => {
      this.waiting.set(request.id, resolve);
      this.worker.postMessage(request);
    });
  }

  dispose(): void {
    this.waiting.clear();
    this.worker.terminate();
  }
}

export function toBuffer(ctx: BaseAudioContext, [left, right]: Stereo): AudioBuffer {
  const buffer = ctx.createBuffer(2, left.length, ctx.sampleRate);
  buffer.copyToChannel(left, 0);
  buffer.copyToChannel(right, 1);
  return buffer;
}
