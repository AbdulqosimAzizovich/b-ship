import { AnimatePresence, motion } from 'framer-motion';
import { Component, lazy, Suspense, useCallback, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { useMediaQuery } from '@/lib/useMediaQuery';
import { useSettings } from '@/state/settingsStore';
import type { Mood } from '@/weather/weather';
import { MOODS } from './moods';
import type { TitleText } from './storm/Title';

const NavalScene = lazy(() => import('./NavalScene'));

/** The CSS sea stays visible if WebGL is missing or the scene fails. */
class SceneBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  render = () => (this.state.failed ? null : this.props.children);
}

/** The scene keeps light in half-precision colours, which a graphics driver must be able to draw into. */
function supportsScene(): boolean {
  try {
    // Without a graphics chip the browser would paint every wave on the processor, far too slowly.
    const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
    const able = Boolean(gl && (gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float')));
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return able;
  } catch {
    return false;
  }
}

export interface HorizonTitle {
  text: string;
  /** The same words split over lines for portrait screens. */
  stacked: readonly string[];
}

interface BackdropProps {
  mood: Mood;
  /** Words standing on the horizon behind the ship. */
  title: HorizonTitle | null;
  /** Lowers the scene's contrast behind text-heavy screens. */
  dimmed: boolean;
  /** During play the scene rests out of sight, ready to return at once. */
  hidden: boolean;
}

export function Backdrop({ mood, title, dimmed, hidden }: BackdropProps) {
  const still = useSettings((state) => state.effects === 'reduced');
  const portrait = useMediaQuery('(max-aspect-ratio: 19/20)');
  const able = useMemo(supportsScene, []);
  const [ready, setReady] = useState(false);
  const report = useCallback((state: boolean) => setReady(state), []);
  const horizon = portrait ? 0.35 : 0.44;
  const palette = MOODS[mood];

  const words = useMemo<TitleText | null>(() => {
    if (!title) return null;
    const lines = portrait ? title.stacked : [title.text];
    // Wide letters: the longest line must span the viewport without clipping.
    const longest = Math.max(...lines.map((line) => line.length));
    return { lines, size: portrait ? [1.22 / longest, 0.12] : [1.21 / longest, 0.31], centred: !portrait };
  }, [title, portrait]);

  return (
    <div
      aria-hidden={hidden}
      className={cn('fixed inset-0 overflow-hidden bg-abyss', hidden && 'invisible')}
      style={{ '--horizon-y': `${horizon * 100}%`, '--haze': palette.horizon } as CSSProperties}
    >
      <div
        className="absolute inset-x-0 top-0 h-[var(--horizon-y)]"
        style={{
          background: `radial-gradient(60% 90% at 52% 20%, color-mix(in srgb, ${palette.light} 38%, transparent), transparent 70%), linear-gradient(to bottom, ${palette.zenith} 5%, ${palette.horizon})`,
        }}
      />
      <div
        className="absolute inset-x-0 top-[var(--horizon-y)] bottom-0"
        style={{ background: `linear-gradient(to bottom, ${palette.horizon}, ${palette.water} 45%, #0d1922)` }}
      />
      {/* The heading itself. Once the scene is up, its own letters stand exactly in front of these. */}
      <header className="absolute inset-x-0 top-0 h-[calc(var(--horizon-y)+2.6%)] overflow-hidden">
        <AnimatePresence>
          {title && words && (
            <motion.h1
              key={title.text}
              aria-label={title.text}
              className={cn(
                'display absolute inset-x-0 -bottom-[0.06em] leading-[0.74] whitespace-nowrap text-ink/80',
                portrait ? 'px-5 text-left' : 'text-center',
              )}
              style={{ fontSize: `min(${words.size[0] * 100}vw, ${words.size[1] * 100}dvh)` }}
              initial={{ y: '105%' }}
              animate={{ y: 0 }}
              exit={{ y: '105%', transition: { duration: 0.55, ease: [0.7, 0, 0.84, 0] } }}
              transition={{ duration: 1.5, delay: 0.15, ease: [0.16, 1, 0.3, 1] }}
            >
              {words.lines.map((line, index) => (
                <span key={line} className={cn('block', index > 0 && 'mt-[0.16em]')}>
                  {line}
                </span>
              ))}
            </motion.h1>
          )}
        </AnimatePresence>
        {/* Sea haze in front of the letters */}
        <div className="absolute inset-x-0 bottom-0 h-1/4 bg-linear-to-t from-[var(--haze)] to-transparent opacity-75" />
      </header>
      {able && (
        <SceneBoundary>
          <Suspense fallback={null}>
            <div className={cn('absolute inset-0 transition-opacity duration-1000 ease-linear', !ready && 'opacity-0')}>
              <NavalScene mood={mood} title={words} still={still} paused={hidden} calm={dimmed} onReady={report} />
            </div>
          </Suspense>
        </SceneBoundary>
      )}
      {/* A change of mood moves the ship, so it happens behind a short blackout. */}
      <motion.div
        key={mood}
        className="absolute inset-0 bg-abyss"
        initial={{ opacity: 1 }}
        animate={{ opacity: 0 }}
        transition={{ duration: 1.1, ease: 'easeOut' }}
      />
      <div className={cn('absolute inset-0', portrait ? 'shade-bottom' : 'shade-corners')} />
      <div className={cn('absolute inset-0 bg-abyss transition-opacity duration-500', dimmed ? 'opacity-72' : 'opacity-0')} />
    </div>
  );
}
