// How good a position looks, in hundredths of a pawn, from the side to move's point of view.
// The piece and square scores are kept up to date by the position as moves are made.
import { BISHOP, Position, WHITE } from './position'
import { FULL_PHASE } from './tables'

export function evaluate(p: Position): number {
  const pair = (p.counts[BISHOP] >= 2 ? 30 : 0) - (p.counts[BISHOP | 8] >= 2 ? 30 : 0)
  const m = p.phase < FULL_PHASE ? p.phase : FULL_PHASE
  const score = (((p.mg + pair) * m + (p.eg + pair) * (FULL_PHASE - m)) / FULL_PHASE) | 0
  return p.side === WHITE ? score : -score
}

/** Rough piece values for deciding which captures to look at first. */
export const ORDER_VALUE = [0, 1, 3, 3, 5, 9, 20]
