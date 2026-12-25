import { FLEETS, SHIPS, type FleetKind } from '@/engine';
import { SisterShips } from './SisterShips';

/** A whole fleet, one row per ship length. The parent sets `--unit`. */
export function FleetPyramid({ kind }: { kind: FleetKind }) {
  const lengths = [...new Set(FLEETS[kind].map(({ ship }) => SHIPS[ship].length))];
  return (
    <span aria-hidden className="grid justify-items-start gap-[calc(var(--unit)*0.1)]">
      {lengths.map((length) => (
        <span key={length} className="flex gap-[calc(var(--unit)*0.2)]">
          {FLEETS[kind]
            .filter(({ ship }) => SHIPS[ship].length === length)
            .map(({ ship, count }) => (
              <SisterShips key={ship} ship={ship} tones={Array.from({ length: count }, () => 'own')} />
            ))}
        </span>
      ))}
    </span>
  );
}
