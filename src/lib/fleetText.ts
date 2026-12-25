import type { FleetKind } from '@/engine';

export const FLEET_TEXT: Readonly<Record<FleetKind, { name: string; text: string }>> = {
  patrol: { name: 'Patrol fleet', text: 'Ships of 1 to 4 cells' },
  carrier: { name: 'Carrier fleet', text: 'Ships of 2 to 5 cells' },
};

export const cellsText = (count: number): string => (count === 1 ? '1 cell' : `${count} cells`);
