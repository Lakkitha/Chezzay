// Piece and colour codes shared by the engine files.
export const WHITE = 0
export const BLACK = 1

export const PAWN = 1
export const KNIGHT = 2
export const BISHOP = 3
export const ROOK = 4
export const QUEEN = 5
export const KING = 6

export const EMPTY = 0
export const OFF = 7
/** A piece is its type, plus 8 when it is black. */
export const colorOf = (piece: number) => piece >> 3
export const typeOf = (piece: number) => piece & 7
