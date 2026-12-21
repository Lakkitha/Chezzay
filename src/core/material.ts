// Material: what each side has taken, and who is ahead. No UI or library code here.
import type { Color, MoveRecord, PieceType, PlacedPiece } from './board'

export const PIECE_VALUES: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }

// Cheapest first, the way captured-piece trays are usually laid out.
const ORDER: PieceType[] = ['p', 'n', 'b', 'r', 'q', 'k']

/** The piece types this side has captured, grouped by type, pawns first. */
export function capturedBy(history: MoveRecord[], color: Color): PieceType[] {
  return history
    .filter((m) => m.color === color && m.captured)
    .map((m) => m.captured!)
    .sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))
}

/** How far this side is ahead in material, or 0 when it isn't. */
export function materialLead(pieces: PlacedPiece[], color: Color): number {
  // Counted from the board rather than the captures, so a promoted pawn counts as its new piece.
  const balance = pieces.reduce((sum, p) => sum + (p.color === color ? 1 : -1) * PIECE_VALUES[p.type], 0)
  return Math.max(0, balance)
}
