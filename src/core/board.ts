// Board model: squares, pieces and orientation helpers. No UI or library code here.
export type Color = 'w' | 'b'
export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k'
export type PromotionPiece = 'q' | 'r' | 'b' | 'n'
export type Square = `${'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g' | 'h'}${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`

export interface Piece {
  color: Color
  type: PieceType
}

export interface MoveRecord {
  color: Color
  from: Square
  to: Square
  piece: PieceType
  captured?: PieceType
  promotion?: PromotionPiece
  san: string
  isEnPassant: boolean
  isCastle: boolean
  isDoublePawnPush: boolean
}

/** A piece with an id that stays the same as it moves, so the screen can animate it. */
export interface PlacedPiece extends Piece {
  id: string
  square: Square
}

export const fileOf = (s: Square) => s.charCodeAt(0) - 97
export const rankOf = (s: Square) => Number(s[1]) - 1
export const toSquare = (file: number, rank: number) => `${'abcdefgh'[file]}${rank + 1}` as Square
export const opposite = (c: Color): Color => (c === 'w' ? 'b' : 'w')
export const colorName = (c: Color) => (c === 'w' ? 'White' : 'Black')

/** Column and row on screen (0,0 is top left) for a board seen from one side. */
export const toScreen = (s: Square, bottom: Color) =>
  bottom === 'w' ? { col: fileOf(s), row: 7 - rankOf(s) } : { col: 7 - fileOf(s), row: rankOf(s) }

export const fromScreen = (col: number, row: number, bottom: Color): Square | null => {
  if (col < 0 || col > 7 || row < 0 || row > 7) return null
  return bottom === 'w' ? toSquare(col, 7 - row) : toSquare(7 - col, row)
}

/** Squares strictly between two squares on the same rank, file or diagonal. */
export function squaresBetween(a: Square, b: Square): Square[] {
  const df = fileOf(b) - fileOf(a)
  const dr = rankOf(b) - rankOf(a)
  if (df !== 0 && dr !== 0 && Math.abs(df) !== Math.abs(dr)) return []
  const steps = Math.max(Math.abs(df), Math.abs(dr))
  const out: Square[] = []
  for (let i = 1; i < steps; i++) {
    out.push(toSquare(fileOf(a) + Math.sign(df) * i, rankOf(a) + Math.sign(dr) * i))
  }
  return out
}

const BACK_RANK: PieceType[] = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r']

/** Replays a game from the normal starting position, keeping a stable id for every piece. */
export function trackPieces(history: MoveRecord[]): PlacedPiece[] {
  const at = new Map<Square, PlacedPiece>()
  const add = (color: Color, type: PieceType, square: Square) =>
    at.set(square, { id: `${color}${type}-${square}`, color, type, square })
  for (let f = 0; f < 8; f++) {
    add('w', BACK_RANK[f], toSquare(f, 0))
    add('w', 'p', toSquare(f, 1))
    add('b', 'p', toSquare(f, 6))
    add('b', BACK_RANK[f], toSquare(f, 7))
  }
  const shift = (from: Square, to: Square, type?: PieceType) => {
    const piece = at.get(from)!
    at.delete(from)
    at.set(to, { ...piece, square: to, type: type ?? piece.type })
  }
  for (const m of history) {
    if (m.isEnPassant) at.delete(toSquare(fileOf(m.to), rankOf(m.from)))
    shift(m.from, m.to, m.promotion)
    if (m.isCastle) {
      const kingside = fileOf(m.to) === 6
      shift(toSquare(kingside ? 7 : 0, rankOf(m.to)), toSquare(kingside ? 5 : 3, rankOf(m.to)))
    }
  }
  return [...at.values()].sort((a, b) => a.id.localeCompare(b.id))
}
