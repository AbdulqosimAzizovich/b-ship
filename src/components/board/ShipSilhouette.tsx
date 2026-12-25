import { memo, type ReactNode } from 'react';
import { SHIPS, type Orientation, type ShipClass } from '@/engine';

const CELL = 40;

/* Top-down drawings, bow to the right, one 40-unit square per cell.
   H = hull, D = raised deck, T = highest structure, L = line work. */
const H = 'fill-[var(--ship-hull)] stroke-[var(--ship-line)]';
const D = 'fill-[var(--ship-deck)] stroke-[var(--ship-line)]';
const T = 'fill-[var(--ship-top)] stroke-none';
const L = 'fill-none stroke-[var(--ship-line)]';

const Turret = ({ x, y = 20, size = 5, aft = false }: { x: number; y?: number; size?: number; aft?: boolean }) => (
  <g transform={`translate(${x} ${y})${aft ? ' scale(-1 1)' : ''}`}>
    <path className={L} strokeWidth={1.6} d={`M${size - 1} -1.7H${size + 9}M${size - 1} 1.7H${size + 9}`} />
    <path className={T} d={`M${-size} ${-size + 1.4}L${size - 2} ${-size}L${size} -2V2L${size - 2} ${size}L${-size} ${size - 1.4}Z`} />
  </g>
);

const Cells = ({ x, rows = 2, cols = 4 }: { x: number; rows?: number; cols?: number }) => (
  <g className={T}>
    {Array.from({ length: rows * cols }, (_, i) => (
      <rect key={i} x={x + (i % cols) * 3.4} y={20 - rows * 1.7 + Math.floor(i / cols) * 3.4 + 0.4} width={2.6} height={2.6} />
    ))}
  </g>
);

const Jet = ({ x, y, turn = 0 }: { x: number; y: number; turn?: number }) => (
  <path className={T} transform={`translate(${x} ${y}) rotate(${turn})`} d="M6 0L1 1.2L-2.5 4.4H-4L-2.6 1L-5 2V-2L-2.6 -1L-4 -4.4H-2.5L1 -1.2Z" />
);

const DRAWINGS: Record<ShipClass, ReactNode> = {
  carrier: (
    <>
      <path className={H} d="M7 12L16 9H62L78 4H142L156 9H176L194 14V25L180 31H120L112 35H70L60 32H16L7 29Z" />
      <path className={L} strokeDasharray="5 4" d="M12 23.5L150 10.5" />
      <path className={L} opacity={0.6} d="M12 27L156 13.2M12 19.8L142 7.6" />
      <path className={L} d="M150 20.5H190M150 25H184" />
      <path className={D} d="M82 28.5H108L111 31V34H79V31Z" />
      <path className={T} d="M88 29.8H98V33H88Z" />
      <rect className={L} x={62} y={24.5} width={13} height={7} />
      <rect className={L} x={118} y={23.5} width={13} height={6.5} />
      <Jet x={140} y={26} turn={-28} />
      <Jet x={24} y={14} turn={14} />
      <Jet x={36} y={13} turn={14} />
      <Jet x={48} y={12.4} turn={14} />
      <Jet x={52} y={27.6} turn={-20} />
    </>
  ),
  battleship: (
    <>
      <path className={H} d="M6 15Q7 10 16 9L60 7H100Q132 8 154 20Q132 32 100 33H60L16 31Q7 30 6 25Z" />
      <path className={L} opacity={0.6} d="M134 20H150M12 14V26" />
      <path className={D} d="M50 12H88L95 16V24L88 28H50L45 24V16Z" />
      <path className={T} d="M74 14.5H84L87 17.5V22.5L84 25.5H74Z" />
      <rect className={T} x={54} y={16} width={7} height={8} />
      <rect className={T} x={64} y={17} width={5} height={6} />
      <path className={L} d="M79 8V13M79 27V32" />
      <Turret x={121} />
      <Turret x={102} />
      <Turret x={29} aft />
      <Turret x={62} y={9.6} size={2} />
      <Turret x={62} y={30.4} size={2} />
    </>
  ),
  cruiser: (
    <>
      <path className={H} d="M6 13L14 10.5H76Q99 12 115 20Q99 28 76 29.5H14L6 27Z" />
      <circle className={L} cx={18.5} cy={20} r={6} />
      <path className={L} d="M16.6 17.4V22.6M20.4 17.4V22.6M16.6 20H20.4" />
      <path className={D} d="M30 13H66L73 17V23L66 27H30Z" />
      <path className={T} d="M58 15.2H65L69 18V22L65 24.8H58Z" />
      <path className={T} d="M47 16H53L54 20L53 24H47L46 20Z" />
      <rect className={T} x={33} y={16.5} width={8} height={7} />
      <Cells x={77} rows={3} />
      <Turret x={98} size={3.6} />
    </>
  ),
  submarine: (
    <>
      <path className={H} d="M9 20Q18 13.5 36 12H92Q113 13 113 20Q113 27 92 28H36Q18 26.5 9 20Z" />
      <path className={D} d="M13 20L17 9H22L23 18H30V22H23L22 31H17Z" />
      <path className={L} opacity={0.6} d="M30 20H64M82 20H106M38 15.5H60M38 24.5H60" />
      <path className={D} d="M64 20Q66 16.4 72 16.4H78Q83 17.4 83 20Q83 22.6 78 23.6H72Q66 23.6 64 20Z" />
      <path className={T} d="M73 11H77V16.4H73ZM73 23.6H77V29H73Z" />
      <circle className={T} cx={77} cy={20} r={1.5} />
      <circle className={L} cx={92} cy={20} r={2} />
      <circle className={L} cx={48} cy={20} r={2} />
    </>
  ),
  destroyer: (
    <>
      <path className={H} d="M5 14L11 12H46Q64 13.5 75 20Q64 26.5 46 28H11L5 26Z" />
      <path className={D} d="M19 14.5H42L48 17.5V22.5L42 25.5H19Z" />
      <path className={T} d="M37 16.4H42L45 18.5V21.5L42 23.6H37Z" />
      <rect className={T} x={26} y={17} width={6} height={6} />
      <path className={L} d="M9 16.5V23.5M22 17V23" />
      <Turret x={57} size={3} />
      <Cells x={12} rows={2} cols={1} />
    </>
  ),
  patrol: (
    <>
      <path className={H} d="M4 14.5L8 13H20Q29.5 14 36.5 20Q29.5 26 20 27H8L4 25.5Z" />
      <path className={D} d="M9 15.8H18L22.5 18V22L18 24.2H9Z" />
      <path className={T} d="M15 17.2H18.2L20.4 18.8V21.2L18.2 22.8H15Z" />
      <path className={L} d="M6.4 16.5V23.5M11.6 17.4V22.6" />
      <Turret x={26.4} size={2} />
    </>
  ),
};

export type ShipTone = 'own' | 'valid' | 'invalid' | 'damaged' | 'wreck' | 'lost';

/* CSS variables keep one drawing for every state. */
const TONES: Record<ShipTone, string> = {
  own: '[--ship-hull:#2b5470] [--ship-deck:#3f7290] [--ship-top:#a5cfe0] [--ship-line:#7fb6cd]',
  valid: '[--ship-hull:#1f6b5c] [--ship-deck:#2f8d77] [--ship-top:#a9efd3] [--ship-line:#45d6a0]',
  invalid: '[--ship-hull:#6d2c3a] [--ship-deck:#8d3a48] [--ship-top:#ffb3bb] [--ship-line:#ff5364]',
  damaged: '[--ship-hull:#5a4630] [--ship-deck:#7a6040] [--ship-top:#ffdca6] [--ship-line:#ffbd59]',
  wreck: '[--ship-hull:#4a1e2b] [--ship-deck:#692a37] [--ship-top:#c9717c] [--ship-line:#ff5364]',
  lost: '[--ship-hull:#182a3a] [--ship-deck:#1f3447] [--ship-top:#40566a] [--ship-line:#40566a]',
};

interface ShipSilhouetteProps {
  ship: ShipClass;
  orientation?: Orientation;
  tone?: ShipTone;
  className?: string;
}

export const ShipSilhouette = memo(function ShipSilhouette({
  ship, orientation = 'horizontal', tone = 'own', className = '',
}: ShipSilhouetteProps) {
  const length = SHIPS[ship].length * CELL;
  const vertical = orientation === 'vertical';
  return (
    <svg
      aria-hidden
      viewBox={vertical ? `0 0 ${CELL} ${length}` : `0 0 ${length} ${CELL}`}
      className={`${TONES[tone]} ${className}`}
      strokeWidth={1.1}
      strokeLinejoin="round"
    >
      <g transform={vertical ? `translate(${CELL} 0) rotate(90)` : undefined}>{DRAWINGS[ship]}</g>
    </svg>
  );
});
