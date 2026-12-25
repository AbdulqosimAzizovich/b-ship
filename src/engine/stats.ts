import type { MatchView, PublicBoardView, Shot } from './types';

export interface PlayerStats {
  readonly shots: number;
  /** Turns started so far. One turn is a run of hits closed by a miss. */
  readonly turns: number;
  readonly hits: number;
  readonly misses: number;
  /** 0..100, rounded. Zero before the first shot. */
  readonly accuracy: number;
  readonly shipsDestroyed: number;
  readonly shipsLost: number;
  readonly shipsAfloat: number;
}

/** Splits one player's shots into turns, oldest first. The last turn may still be open. */
export function shotsByTurn(shots: readonly Shot[]): readonly (readonly Shot[])[] {
  const turns: Shot[][] = [];
  shots.forEach((shot, i) => {
    if (i === 0 || shots[i - 1]?.outcome === 'miss') turns.push([]);
    turns.at(-1)?.push(shot);
  });
  return turns;
}

/** Statistics of the player who fires at `target` and defends `own`. Public knowledge is all they need. */
export function playerStats(target: PublicBoardView, own: PublicBoardView): PlayerStats {
  const shots = target.shots.length;
  const hits = target.shots.filter((shot) => shot.outcome !== 'miss').length;
  return {
    shots,
    turns: shotsByTurn(target.shots).length,
    hits,
    misses: shots - hits,
    accuracy: shots === 0 ? 0 : Math.round((hits / shots) * 100),
    shipsDestroyed: target.sunkShips.length,
    shipsLost: own.sunkShips.length,
    shipsAfloat: own.remaining.length,
  };
}

/** Number of the turn the viewer is on, or of their last one while the opponent plays. */
export function currentTurn({ enemy, turn, viewer, winner }: MatchView): number {
  const last = enemy.shots.at(-1);
  const starting = winner === null && turn === viewer && (!last || last.outcome === 'miss');
  return Math.max(1, shotsByTurn(enemy.shots).length + (starting ? 1 : 0));
}
