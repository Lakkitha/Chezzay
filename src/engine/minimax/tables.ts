// Scores for every piece on every square, worked out once when the engine loads.
import { BISHOP, KING, KNIGHT, PAWN, QUEEN, ROOK, WHITE } from './pieces'

/** Piece values in the middlegame and the endgame. */
const VALUE_MG = [0, 100, 320, 330, 480, 950, 0]
const VALUE_EG = [0, 120, 300, 320, 530, 950, 0]
/** How much each piece counts towards "still the middlegame". */
const PHASE = [0, 0, 1, 1, 2, 4, 0]
export const FULL_PHASE = 24

// Bonuses by square for White, written as the board looks from White's side: rank 8 first.
// Black uses the same tables flipped top to bottom.
// prettier-ignore
const TABLES_MG: Record<number, number[]> = {
  [PAWN]: [
      0,   0,   0,   0,   0,   0,   0,   0,
     60,  60,  60,  60,  60,  60,  60,  60,
     15,  15,  25,  35,  35,  25,  15,  15,
      5,   5,  12,  28,  28,  12,   5,   5,
      0,   0,   8,  24,  24,   8,   0,   0,
      4,  -4,  -6,   4,   4,  -6,  -4,   4,
      4,   8,   8, -22, -22,   8,   8,   4,
      0,   0,   0,   0,   0,   0,   0,   0,
  ],
  [KNIGHT]: [
    -50, -38, -30, -30, -30, -30, -38, -50,
    -38, -18,   0,   4,   4,   0, -18, -38,
    -30,   4,  12,  16,  16,  12,   4, -30,
    -30,   6,  16,  22,  22,  16,   6, -30,
    -30,   2,  16,  20,  20,  16,   2, -30,
    -30,   6,  12,  14,  14,  12,   6, -30,
    -38, -18,   0,   6,   6,   0, -18, -38,
    -50, -30, -30, -30, -30, -30, -30, -50,
  ],
  [BISHOP]: [
    -20, -10, -10, -10, -10, -10, -10, -20,
    -10,   0,   0,   0,   0,   0,   0, -10,
    -10,   0,   6,  10,  10,   6,   0, -10,
    -10,   6,   6,  10,  10,   6,   6, -10,
    -10,   0,  12,  10,  10,  12,   0, -10,
    -10,  10,  10,  10,  10,  10,  10, -10,
    -10,   8,   0,   0,   0,   0,   8, -10,
    -20, -10, -12, -10, -10, -12, -10, -20,
  ],
  [ROOK]: [
      2,   4,   4,   6,   6,   4,   4,   2,
     12,  16,  16,  16,  16,  16,  16,  12,
     -4,   0,   0,   0,   0,   0,   0,  -4,
     -4,   0,   0,   0,   0,   0,   0,  -4,
     -4,   0,   0,   0,   0,   0,   0,  -4,
     -4,   0,   0,   0,   0,   0,   0,  -4,
     -6,   0,   0,   0,   0,   0,   0,  -6,
     -2,   0,   2,   8,   8,   4,   0,  -2,
  ],
  [QUEEN]: [
    -20, -10, -10,  -5,  -5, -10, -10, -20,
    -10,   0,   0,   0,   0,   0,   0, -10,
    -10,   0,   5,   5,   5,   5,   0, -10,
     -5,   0,   5,   5,   5,   5,   0,  -5,
     -5,   0,   5,   5,   5,   5,   0,  -5,
    -10,   2,   5,   5,   5,   5,   0, -10,
    -10,   0,   2,   0,   0,   0,   0, -10,
    -20, -10, -10,  -4,  -6, -10, -10, -20,
  ],
  [KING]: [
    -40, -45, -45, -50, -50, -45, -45, -40,
    -40, -45, -45, -50, -50, -45, -45, -40,
    -40, -45, -45, -50, -50, -45, -45, -40,
    -35, -40, -40, -45, -45, -40, -40, -35,
    -25, -30, -30, -40, -40, -30, -30, -25,
    -12, -20, -20, -25, -25, -20, -20, -12,
     15,  15,  -5, -10, -10,  -5,  15,  15,
     18,  28,  12, -10,   0,   8,  30,  18,
  ],
}

// In the endgame pawns are worth more as they advance and the king should come to the centre.
// prettier-ignore
const TABLES_EG: Record<number, number[]> = {
  ...TABLES_MG,
  [PAWN]: [
      0,   0,   0,   0,   0,   0,   0,   0,
     90,  90,  90,  90,  90,  90,  90,  90,
     55,  55,  55,  55,  55,  55,  55,  55,
     32,  32,  32,  32,  32,  32,  32,  32,
     16,  16,  16,  16,  16,  16,  16,  16,
      6,   6,   6,   6,   6,   6,   6,   6,
      0,   0,   0,   0,   0,   0,   0,   0,
      0,   0,   0,   0,   0,   0,   0,   0,
  ],
  [KING]: [
    -50, -30, -20, -20, -20, -20, -30, -50,
    -30, -10,   0,   5,   5,   0, -10, -30,
    -20,   5,  20,  28,  28,  20,   5, -20,
    -20,   5,  28,  35,  35,  28,   5, -20,
    -20,   5,  28,  35,  35,  28,   5, -20,
    -20,   0,  18,  24,  24,  18,   0, -20,
    -30, -15,   0,   0,   0,   0, -15, -30,
    -50, -35, -30, -30, -30, -30, -35, -50,
  ],
}

/** Index into a table for a square on the 10 x 12 board, for a piece of the given colour. */
const index = (sq: number, color: number) => {
  const file = (sq % 10) - 1
  const rank = Math.floor(sq / 10) - 2
  return (color === WHITE ? 7 - rank : rank) * 8 + file
}

/** Score for White of each piece (with colour) on each square, middlegame and endgame. */
export const MG_TABLE = new Int16Array(16 * 120)
export const EG_TABLE = new Int16Array(16 * 120)
export const PHASE_OF = new Int8Array(16)
for (let type = PAWN; type <= KING; type++) {
  for (const color of [0, 1]) {
    const piece = type | (color << 3)
    const sign = color === WHITE ? 1 : -1
    PHASE_OF[piece] = PHASE[type]
    for (let rank = 0; rank < 8; rank++) {
      for (let file = 0; file < 8; file++) {
        const sq = 21 + file + rank * 10
        const i = index(sq, color)
        MG_TABLE[piece * 120 + sq] = sign * (VALUE_MG[type] + TABLES_MG[type][i])
        EG_TABLE[piece * 120 + sq] = sign * (VALUE_EG[type] + TABLES_EG[type][i])
      }
    }
  }
}
