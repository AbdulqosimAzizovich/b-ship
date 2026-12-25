import { SHIPS, cellLabel, type Shot } from '@/engine';

/** "C5 hit", "C6 Cruiser sunk", "A1 miss". */
export const shotText = ({ cell, outcome, sunk }: Shot): string =>
  `${cellLabel(cell)} ${sunk ? `${SHIPS[sunk].name} sunk` : outcome}`;
