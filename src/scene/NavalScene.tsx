import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef, useState } from 'react';
import { seaState } from '@/weather/seaState';
import { CALM, type Mood } from '@/weather/weather';
import { weatherClock } from '@/weather/weatherClock';
import { Pacer } from './storm/pacer';
import { Storm } from './storm/Storm';
import type { TitleText } from './storm/Title';

export interface SceneProps {
  mood: Mood;
  title: TitleText | null;
  /** A single quiet picture instead of a moving sea. */
  still: boolean;
  /** Stops drawing while another screen covers the scene. */
  paused: boolean;
  /** Half the frame rate, for screens where text covers the sea. */
  calm: boolean;
  /** Called once the first picture is on the canvas, and with false if the graphics context is lost. */
  onReady: (ready: boolean) => void;
}

/** Moments shown when motion is reduced: sunlight between storms, or a gap between two flashes. */
const STILL_AT: Record<Mood, number> = { cycle: CALM.from + 9, victory: CALM.from + 9, defeat: 31 };

function StormView({ mood, title, still, paused, calm, onReady }: SceneProps) {
  const gl = useThree((state) => state.gl);
  const { width, height } = useThree((state) => state.size);
  const dpr = useThree((state) => state.viewport.dpr);
  const storm = useRef<Storm | null>(null);
  const pacer = useRef(new Pacer());
  const contextLost = useRef(false);
  /** Frames still owed to a picture that does not move. */
  const owed = useRef(0);
  const [generation, setGeneration] = useState(0);
  const [tooSlow, setTooSlow] = useState(false);
  const frozen = still || tooSlow;

  useEffect(() => {
    const created = new Storm(gl);
    let gone = false;
    void created.prepare().then(() => {
      if (gone) return;
      storm.current = created;
      owed.current = 2;
    });
    return () => {
      gone = true;
      storm.current = null;
      created.dispose(contextLost.current);
      contextLost.current = false;
    };
  }, [gl, generation]);

  useEffect(() => {
    const canvas = gl.domElement;
    const lost = () => {
      contextLost.current = true;
      storm.current = null;
      onReady(false);
    };
    const restored = () => setGeneration((count) => count + 1);
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', restored);
    return () => {
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', restored);
    };
  }, [gl, onReady]);

  // A picture that stands still holds the weather as well, so the sound matches what is on screen.
  useEffect(() => {
    if (!frozen) return;
    weatherClock.seek(STILL_AT[mood], true);
    return () => weatherClock.release();
  }, [frozen, mood]);

  useEffect(() => {
    owed.current = 2;
  }, [width, height, dpr, mood, title, frozen]);

  // Priority 1 hands the frame to the storm instead of R3F's own render call.
  useFrame(() => {
    const scene = storm.current;
    if (!scene || paused || (frozen && owed.current === 0)) {
      pacer.current.rest();
      seaState.slam = 0;
      return;
    }
    if (!pacer.current.due(performance.now(), calm ? 30 : 10.5)) return;
    if (pacer.current.hopeless && !frozen) setTooSlow(true);
    scene.resize(Math.round(width * dpr), Math.round(height * dpr), frozen ? 1 : pacer.current.scale, mood);
    const drawn = scene.frame({ time: weatherClock.now(), weather: weatherClock.weather(), mood, title, still: frozen });
    if (!drawn) return;
    owed.current = Math.max(0, owed.current - 1);
    onReady(true);
  }, 1);
  return null;
}

export default function NavalScene(props: SceneProps) {
  // Small screens hold few pixels, so they can afford sharper ones.
  const small = Math.min(window.innerWidth, window.innerHeight) < 600;
  return (
    <Canvas
      flat
      aria-hidden
      dpr={small ? Math.min(window.devicePixelRatio, 1.5) : 1}
      frameloop={props.paused ? 'never' : 'always'}
      gl={{ alpha: false, antialias: false, stencil: false, depth: false, powerPreference: 'high-performance' }}
    >
      <StormView {...props} />
    </Canvas>
  );
}
