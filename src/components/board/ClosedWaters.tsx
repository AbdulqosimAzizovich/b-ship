import { memo, useMemo } from 'react';
import { BOARD_SIZE, colOf, inBounds, rowOf, toIndex, type CellIndex } from '@/engine';

/** The four sides of a cell: the way to the neighbour, and the edge between the two. */
const SIDES = [
  { down: -1, right: 0, edge: (row: number, col: number) => `M${col} ${row}h1` },
  { down: 1, right: 0, edge: (row: number, col: number) => `M${col} ${row + 1}h1` },
  { down: 0, right: -1, edge: (row: number, col: number) => `M${col} ${row}v1` },
  { down: 0, right: 1, edge: (row: number, col: number) => `M${col + 1} ${row}v1` },
];

/** Sets wrecks and the closed water around them apart from the open sea, as one area with an edge. */
export const ClosedWaters = memo(function ClosedWaters({ cells }: { cells: ReadonlySet<CellIndex> }) {
  const edges = useMemo(() => [...cells].flatMap((cell) => {
    const [row, col] = [rowOf(cell), colOf(cell)];
    return SIDES
      .filter(({ down, right }) => inBounds(row + down, col + right) && !cells.has(toIndex(row + down, col + right)))
      .map(({ edge }) => edge(row, col));
  }), [cells]);
  return (
    <svg aria-hidden viewBox={`0 0 ${BOARD_SIZE} ${BOARD_SIZE}`} className="pointer-events-none absolute inset-0 size-full">
      {[...cells].map((cell) => (
        <rect key={cell} x={colOf(cell)} y={rowOf(cell)} width="1" height="1" shapeRendering="crispEdges" className="close-in fill-abyss/65" />
      ))}
      {edges.map((edge) => (
        <path key={edge} d={edge} className="close-in fill-none stroke-mute" strokeWidth="1.5" strokeLinecap="square" vectorEffect="non-scaling-stroke" />
      ))}
    </svg>
  );
});
