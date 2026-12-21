// Says whether a requested move is legal and, when it is not, which rule it breaks.
import { colorName, fileOf, opposite, rankOf, squaresBetween, toSquare } from './board'
import type { Color, PieceType, Square } from './board'
import type { RulesEngine } from './rulesEngine'

export type ReasonCode =
  | 'GAME_OVER'
  | 'NO_PIECE'
  | 'NOT_YOUR_TURN'
  | 'NOT_YOUR_PIECE'
  | 'OWN_PIECE_ON_TARGET'
  | 'WRONG_PATTERN'
  | 'PATH_BLOCKED'
  | 'PAWN_RULE'
  | 'CASTLING_RIGHTS_LOST'
  | 'CASTLING_THROUGH_CHECK'
  | 'EN_PASSANT_EXPIRED'
  | 'KING_IN_CHECK'
  | 'PINNED'
  | 'KING_INTO_CHECK'

export type Verdict = { ok: true; needsPromotion: boolean } | { ok: false; reason: ReasonCode; message: string }

export interface ValidateOptions {
  gameOver?: boolean
  /** Set when only one side is played by a person (against the computer). */
  playerColor?: Color
}

const PATTERN_TEXT: Record<PieceType, string> = {
  p: 'A pawn moves one square forward, or two from its starting square.',
  n: 'A knight moves in an L-shape.',
  b: 'A bishop moves along diagonals.',
  r: 'A rook moves along ranks and files.',
  q: 'A queen moves along ranks, files and diagonals.',
  k: 'A king moves one square in any direction.',
}

const fail = (reason: ReasonCode, message: string): Verdict => ({ ok: false, reason, message })

export function validateMove(engine: RulesEngine, from: Square, to: Square, opts: ValidateOptions = {}): Verdict {
  if (opts.gameOver) return fail('GAME_OVER', 'The game is over. Start a new game to play again.')

  const piece = engine.pieceAt(from)
  if (!piece) return fail('NO_PIECE', 'There is no piece on that square.')

  const turn = engine.turn()
  const { playerColor } = opts
  const notYourTurn = fail('NOT_YOUR_TURN', `It’s ${colorName(turn)}’s turn.`)
  if (playerColor && turn !== playerColor) return notYourTurn
  if (piece.color !== turn) {
    return playerColor ? fail('NOT_YOUR_PIECE', 'You can only move your own pieces.') : notYourTurn
  }

  if (engine.legalTargets(from).includes(to)) {
    return { ok: true, needsPromotion: engine.needsPromotion(from, to) }
  }

  const target = engine.pieceAt(to)
  if (target?.color === piece.color) return fail('OWN_PIECE_ON_TARGET', 'You can’t capture your own piece.')

  const df = fileOf(to) - fileOf(from)
  const dr = rankOf(to) - rankOf(from)
  const blocked = () => squaresBetween(from, to).some((s) => engine.pieceAt(s))
  const wrongPattern = fail('WRONG_PATTERN', PATTERN_TEXT[piece.type])
  const pathBlocked = fail('PATH_BLOCKED', 'Another piece is in the way.')

  switch (piece.type) {
    case 'n':
      if (Math.abs(df * dr) !== 2) return wrongPattern
      break

    case 'b':
    case 'r':
    case 'q': {
      const diagonal = Math.abs(df) === Math.abs(dr)
      const straight = df === 0 || dr === 0
      const allowed = piece.type === 'b' ? diagonal : piece.type === 'r' ? straight : diagonal || straight
      if (!allowed) return wrongPattern
      if (blocked()) return pathBlocked
      break
    }

    case 'p': {
      const forward = piece.color === 'w' ? 1 : -1
      const startRank = piece.color === 'w' ? 1 : 6
      const pawnRule = fail('PAWN_RULE', 'Pawns capture diagonally and only move straight onto empty squares.')
      if (df === 0 && (dr === forward || (dr === 2 * forward && rankOf(from) === startRank))) {
        if (blocked()) return pathBlocked
        if (target) return pawnRule
      } else if (Math.abs(df) === 1 && dr === forward) {
        if (!target && engine.enPassantSquare() !== to) {
          return missedEnPassant(engine, from, to)
            ? fail('EN_PASSANT_EXPIRED', 'En passant is only allowed right after the pawn moves two squares.')
            : pawnRule
        }
      } else {
        return wrongPattern
      }
      break
    }

    case 'k': {
      const homeRank = piece.color === 'w' ? 0 : 7
      const castling = from === toSquare(4, homeRank) && dr === 0 && Math.abs(df) === 2
      if (castling) return refuseCastling(engine, piece.color, df > 0 ? 'k' : 'q')
      if (Math.max(Math.abs(df), Math.abs(dr)) !== 1) return wrongPattern
      break
    }
  }

  // The piece can move that way, so the only thing left is king safety.
  if (engine.inCheck()) return fail('KING_IN_CHECK', 'Your king is in check. This move doesn’t get it out.')
  if (piece.type === 'k') return fail('KING_INTO_CHECK', 'Your king can’t move onto an attacked square.')
  return fail('PINNED', 'That piece is pinned: moving it would expose your king.')
}

/** Only called once castling is known to be illegal. */
function refuseCastling(engine: RulesEngine, color: Color, side: 'k' | 'q'): Verdict {
  const rank = color === 'w' ? 0 : 7
  const rookSquare = toSquare(side === 'k' ? 7 : 0, rank)
  if (squaresBetween(toSquare(4, rank), rookSquare).some((s) => engine.pieceAt(s))) {
    return fail('PATH_BLOCKED', 'You can’t castle: another piece is in the way.')
  }
  const path = (side === 'k' ? [4, 5, 6] : [4, 3, 2]).map((f) => toSquare(f, rank))
  if (engine.canStillCastle(color, side) && path.some((s) => engine.isAttacked(s, opposite(color)))) {
    return fail('CASTLING_THROUGH_CHECK', 'You can’t castle out of, through or into check.')
  }
  const rook = engine.pieceAt(rookSquare)
  return fail(
    'CASTLING_RIGHTS_LOST',
    rook?.type === 'r' && rook.color === color
      ? 'You can’t castle: your king or that rook has already moved.'
      : 'You can’t castle: there is no rook there to castle with.',
  )
}

/** True when the pawn beside `from` did move two squares, but more than one move ago. */
function missedEnPassant(engine: RulesEngine, from: Square, to: Square): boolean {
  const beside = toSquare(fileOf(to), rankOf(from))
  const neighbour = engine.pieceAt(beside)
  if (neighbour?.type !== 'p' || neighbour.color === engine.turn()) return false
  return !!engine.history().findLast((m) => m.to === beside)?.isDoublePawnPush
}
