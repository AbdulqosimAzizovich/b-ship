import { isFleetDestroyed, resolveAttack } from './attack';
import { createBoard } from './board';
import { isFleetReady } from './placement';
import { toPublicView } from './visibility';
import type { Board, CellIndex, Match, MatchRules, MatchView, Placement, PlayerIndex, Shot } from './types';

export const opponentOf = (player: PlayerIndex): PlayerIndex => (player === 0 ? 1 : 0);

export function createMatch(
  fleets: readonly [readonly Placement[], readonly Placement[]],
  rules: MatchRules,
  firstTurn: PlayerIndex = 0,
): Match {
  if (!fleets.every((fleet) => isFleetReady(fleet, rules))) {
    throw new Error('Both fleets must be complete and legally placed');
  }
  return { boards: [createBoard(fleets[0]), createBoard(fleets[1])], rules, turn: firstTurn, winner: null };
}

/** The active player attacks the opponent. A hit earns another shot; only a miss passes the turn. */
export function fire(match: Match, cell: CellIndex): { match: Match; shot: Shot } {
  if (match.winner !== null) throw new Error('The match is already over');
  const attacker = match.turn;
  const defender = opponentOf(attacker);
  const { board, shot } = resolveAttack(match.boards[defender], cell, match.rules);
  const boards: [Board, Board] = [match.boards[0], match.boards[1]];
  boards[defender] = board;
  return {
    shot,
    match: {
      ...match,
      boards,
      turn: shot.outcome === 'miss' ? defender : attacker,
      winner: isFleetDestroyed(board) ? attacker : null,
    },
  };
}

/** Cuts a match down to what one player may know. Once it is over, the winner has nothing left to hide. */
export const viewFor = ({ boards, rules, turn, winner }: Match, viewer: PlayerIndex): MatchView => ({
  viewer,
  rules,
  turn,
  winner,
  own: boards[viewer],
  enemy: toPublicView(boards[opponentOf(viewer)], rules),
  winningFleet: winner === null ? [] : boards[winner].placements,
});
