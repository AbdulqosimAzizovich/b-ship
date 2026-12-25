import type { Strike } from '@/weather/weather';
import { createNoise, createPatter, type Shade, type Stereo } from './noise';
import { createThunder } from './thunder';

export type SynthJob =
  | { readonly kind: 'noise'; readonly shade: Shade; readonly seed: number }
  | { readonly kind: 'patter' }
  | { readonly kind: 'thunder'; readonly strike: Strike };

export interface SynthRequest {
  readonly id: number;
  readonly rate: number;
  readonly job: SynthJob;
}

export interface SynthReply {
  readonly id: number;
  readonly sound: Stereo;
}

function make(job: SynthJob, rate: number): Stereo {
  if (job.kind === 'noise') return createNoise(rate, job.shade, job.seed);
  if (job.kind === 'patter') return createPatter(rate);
  return createThunder(job.strike, rate);
}

self.addEventListener('message', ({ data }: MessageEvent<SynthRequest>) => {
  const sound = make(data.job, data.rate);
  const reply: SynthReply = { id: data.id, sound };
  self.postMessage(reply, { transfer: sound.map((channel) => channel.buffer) });
});
