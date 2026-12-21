// The only file that knows about chess.js. Everything else talks to the RulesEngine interface.
import { Chess } from 'chess.js'
import type { Color, MoveRecord, Piece, PromotionPiece, Square } from './board'

export interface MoveRequest {
  from: Square
  to: Square
  promotion?: PromotionPiece
}

export interface RulesEngine {
  turn(): Color
  pieceAt(square: Square): Piece | undefined
  legalTargets(from: Square): Square[]
  legalMoves(): MoveRequest[]
  needsPromotion(from: Square, to: Square): boolean
  /** Plays a legal move. Throws if the move is not legal. */
  move(move: MoveRequest): MoveRecord
  undo(): MoveRecord | null
  inCheck(): boolean
  isAttacked(square: Square, by: Color): boolean
  canStillCastle(color: Color, side: 'k' | 'q'): boolean
  /** The square a pawn could be captured on en passant right now, if any. */
  enPassantSquare(): Square | null
  hasInsufficientMaterial(): boolean
  /** Half-moves since the last capture or pawn move. */
  halfmoveClock(): number
  history(): MoveRecord[]
  /** Position keys (FEN without counters) from the start of the game to now. */
  positions(): string[]
  fen(): string
  pgn(): string
  perft(depth: number): number
}

export const toEpd = (fen: string) => fen.split(' ').slice(0, 4).join(' ')

export class ChessJsEngine implements RulesEngine {
  private chess: Chess
  private epds: string[]
  private records: MoveRecord[] = []

  constructor(fen?: string) {
    this.chess = new Chess(fen)
    this.epds = [toEpd(this.chess.fen())]
  }

  turn() {
    return this.chess.turn()
  }
  pieceAt(square: Square) {
    return this.chess.get(square) ?? undefined
  }
  legalTargets(from: Square) {
    return [...new Set(this.chess.moves({ square: from, verbose: true }).map((m) => m.to))]
  }
  legalMoves() {
    return this.chess
      .moves({ verbose: true })
      .map(({ from, to, promotion }) => ({ from, to, promotion: promotion as PromotionPiece | undefined }))
  }
  needsPromotion(from: Square, to: Square) {
    return this.pieceAt(from)?.type === 'p' && (to[1] === '8' || to[1] === '1')
  }
  move(request: MoveRequest) {
    const m = this.chess.move(request)
    const record: MoveRecord = {
      color: m.color,
      from: m.from,
      to: m.to,
      piece: m.piece,
      captured: m.captured,
      promotion: m.promotion as PromotionPiece | undefined,
      san: m.san,
      isEnPassant: m.isEnPassant(),
      isCastle: m.isKingsideCastle() || m.isQueensideCastle(),
      isDoublePawnPush: m.isBigPawn(),
    }
    this.records.push(record)
    this.epds.push(toEpd(this.chess.fen()))
    return record
  }
  undo() {
    if (!this.chess.undo()) return null
    this.epds.pop()
    return this.records.pop() ?? null
  }
  inCheck() {
    return this.chess.inCheck()
  }
  isAttacked(square: Square, by: Color) {
    return this.chess.isAttacked(square, by)
  }
  canStillCastle(color: Color, side: 'k' | 'q') {
    const flag = color === 'w' ? side.toUpperCase() : side
    return this.chess.fen().split(' ')[2].includes(flag)
  }
  enPassantSquare() {
    const ep = this.chess.fen({ forceEnpassantSquare: true }).split(' ')[3]
    return ep === '-' ? null : (ep as Square)
  }
  hasInsufficientMaterial() {
    return this.chess.isInsufficientMaterial()
  }
  halfmoveClock() {
    return Number(this.chess.fen().split(' ')[4])
  }
  history() {
    return [...this.records]
  }
  positions() {
    return [...this.epds]
  }
  fen() {
    return this.chess.fen()
  }
  pgn() {
    return this.chess.pgn()
  }
  perft(depth: number) {
    return this.chess.perft(depth)
  }
}
