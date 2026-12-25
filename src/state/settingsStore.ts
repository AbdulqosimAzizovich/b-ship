import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Difficulty, FleetKind } from '@/engine';

export interface Settings {
  master: number;
  music: number;
  sfx: number;
  muted: boolean;
  /** "reduced" removes camera motion, particles and looping animation. */
  effects: 'full' | 'reduced';
  /** Rules of the matches this player sets up. */
  fleet: FleetKind;
  noTouching: boolean;
  /** Select a cell first, then confirm the shot. */
  confirmShots: boolean;
  difficulty: Difficulty;
  /** This player's name in online matches. */
  commander: string;
}

interface SettingsStore extends Settings {
  /** Single-player results on this device. */
  record: { wins: number; losses: number };
  update: (patch: Partial<Settings>) => void;
  recordResult: (won: boolean) => void;
}

const matches = (query: string) => typeof window !== 'undefined' && window.matchMedia?.(query).matches === true;

export const useSettings = create<SettingsStore>()(
  persist(
    (set) => ({
      master: 0.8,
      music: 0.45,
      sfx: 0.8,
      muted: false,
      effects: matches('(prefers-reduced-motion: reduce)') ? 'reduced' : 'full',
      fleet: 'patrol',
      noTouching: true,
      confirmShots: matches('(pointer: coarse)'),
      difficulty: 'medium',
      commander: '',
      record: { wins: 0, losses: 0 },
      update: (patch) => set(patch),
      recordResult: (won) =>
        set(({ record }) => ({
          record: won ? { ...record, wins: record.wins + 1 } : { ...record, losses: record.losses + 1 },
        })),
    }),
    { name: 'battleship-settings', version: 1 },
  ),
);
