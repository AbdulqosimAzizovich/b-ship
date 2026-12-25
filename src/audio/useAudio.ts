import { useEffect } from 'react';
import { useSettings } from '@/state/settingsStore';
import { audio } from './audioEngine';

/** Wires the audio engine to user gestures, saved levels and page visibility. Mount once. */
export function useAudio(): void {
  useEffect(() => {
    audio.setLevels(useSettings.getState());
    const unsubscribe = useSettings.subscribe((settings) => audio.setLevels(settings));
    const unlock = () => audio.unlock();
    const onVisibility = () => audio.wakeOrSleep();
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      unsubscribe();
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('keydown', unlock, true);
      document.removeEventListener('visibilitychange', onVisibility);
      audio.dispose();
    };
  }, []);
}
