import { CYCLE_START, blend, weatherAt, type Mood, type Weather } from './weather';

/** Seconds one kind of weather takes to turn into another when the screen changes its mood. */
const TURN = 5;

/**
 * One clock for the sky, the sea and the sound, so a flash and its thunder always agree.
 * It stops while the tab is hidden and keeps running behind the battle screens.
 */
class WeatherClock {
  private current: Mood = 'cycle';
  /** Weather at the last change of mood, and when that was. */
  private before: Weather | null = null;
  private changed = 0;
  private offset = CYCLE_START;
  private since = 0;
  private visible = false;
  private stopped = false;

  constructor() {
    if (typeof document === 'undefined') return;
    this.show(!document.hidden);
    document.addEventListener('visibilitychange', () => this.show(!document.hidden));
  }

  get mood(): Mood {
    return this.current;
  }

  set mood(next: Mood) {
    if (next === this.current) return;
    this.before = this.stopped ? null : this.weather();
    this.changed = this.now();
    this.current = next;
  }

  /** True while the clock stands still at a chosen moment. */
  get held(): boolean {
    return this.stopped;
  }

  now(): number {
    return this.offset + (this.visible && !this.stopped ? (performance.now() - this.since) / 1000 : 0);
  }

  weather(): Weather {
    return this.weatherAt(this.now());
  }

  weatherAt(time: number): Weather {
    const now = weatherAt(this.current, time);
    const share = (time - this.changed) / TURN;
    return this.before && share >= 0 && share < 1 ? blend(this.before, now, share) : now;
  }

  /** Jumps to a moment. With `hold` the clock stays there, which makes a frame repeatable. */
  seek(time: number, hold = false): void {
    this.offset = time;
    this.since = performance.now();
    this.stopped = hold;
    this.before = null;
  }

  /** Lets a held clock run on from where it stands. */
  release(): void {
    this.seek(this.now());
  }

  private show(visible: boolean): void {
    this.offset = this.now();
    this.since = performance.now();
    this.visible = visible;
  }
}

export const weatherClock = new WeatherClock();

// Lets the visual checks capture a chosen moment of the cycle. Stripped from production builds.
if (import.meta.env.DEV && typeof window !== 'undefined') Object.assign(window, { weatherClock });
