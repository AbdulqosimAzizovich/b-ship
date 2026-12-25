import type { Mood } from '@/weather/weather';

export interface MoodPalette {
  zenith: string;
  horizon: string;
  water: string;
  light: string;
}

/** Sky and sea behind the 3D scene: seen while it loads, and in its place where WebGL is missing. */
export const MOODS: Record<Mood, MoodPalette> = {
  cycle: { zenith: '#43535f', horizon: '#576a76', water: '#22333d', light: '#8ea3b0' },
  victory: { zenith: '#3c4046', horizon: '#6b7072', water: '#1d272d', light: '#ffe2b0' },
  defeat: { zenith: '#3a4852', horizon: '#4c5d68', water: '#1c2a33', light: '#a08070' },
};
