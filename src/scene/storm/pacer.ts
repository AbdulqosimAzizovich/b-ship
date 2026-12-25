/** Frames looked at before judging the speed, and frames ignored after every change. */
const SAMPLE = 50;
const GRACE = 30;
/** Milliseconds per frame above which the picture gets fewer pixels: just under 60 frames a second. */
const LIMIT = 18.2;
/** Each cut keeps this share of the width and height. */
const STEP = 0.85;
const SMALLEST = 0.5;
/** Milliseconds per frame at the smallest size beyond which movement only looks broken. */
const HOPELESS = 50;

/**
 * Decides when to draw and how large. Fast displays are held to a sensible rate, which keeps laptops
 * cool. Slow graphics get a smaller working picture, but only while that really makes frames faster:
 * a display or a power-saving browser that is simply slow keeps the full picture.
 */
export class Pacer {
  /** Share of the full width and height worth drawing. */
  scale = 1;
  /** True when even the smallest picture cannot move smoothly. */
  hopeless = false;
  private last = 0;
  private count = 0;
  private total = 0;
  private grace = GRACE;
  /** Average before the latest cut; 0 when there is nothing to compare with. */
  private before = 0;
  private settled = false;

  /** True when a frame is due. `shortest` is the least time between two frames in milliseconds. */
  due(now: number, shortest: number): boolean {
    const gap = now - this.last;
    if (this.last > 0 && gap < shortest) return false;
    const first = this.last === 0;
    this.last = now;
    // Very long gaps come from a busy page or a hidden tab. A rate that is capped on purpose says nothing either.
    if (first || gap > 1000 || shortest > 20) return true;
    if (this.grace > 0) {
      this.grace--;
      return true;
    }
    this.total += gap;
    if (++this.count === SAMPLE) {
      this.judge(this.total / SAMPLE);
      this.restart();
    }
    return true;
  }

  private judge(average: number): void {
    if (this.settled) return;
    if (this.before > 0 && average > this.before * 0.95) {
      // Fewer pixels did not help, so pixels were not the problem.
      this.scale /= STEP;
      this.settled = true;
    } else if (average > LIMIT && this.scale * STEP >= SMALLEST) {
      this.before = average;
      this.scale *= STEP;
      return;
    } else if (average > HOPELESS) {
      this.hopeless = true;
    }
    this.before = 0;
  }

  private restart(): void {
    this.count = 0;
    this.total = 0;
    this.grace = GRACE;
  }

  /** Forgets the running measurement after a pause. */
  rest(): void {
    this.last = 0;
    this.restart();
  }
}
