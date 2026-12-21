import { colorName, opposite } from '../core/board'
import type { PieceType } from '../core/board'
import type { DrawReason } from '../core/gameStatus'
import { isPlayersTurn } from '../app/gameStore'
import type { GameState } from '../app/gameStore'

export const PIECE_NAME: Record<PieceType, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
}

const DRAW_TEXT: Record<DrawReason, string> = {
  stalemate: 'Draw by stalemate: no legal move, and no check.',
  'dead-position': 'Draw: neither side has enough pieces left to checkmate.',
  threefold: 'Draw claimed: the same position came up three times.',
  'fifty-move': 'Draw claimed: 50 moves each without a capture or pawn move.',
  fivefold: 'Draw: the same position came up five times.',
  'seventy-five-move': 'Draw: 75 moves each without a capture or pawn move.',
  agreement: 'Draw agreed.',
  'timeout-vs-insufficient': 'Draw: time ran out, but the other side had too little left to checkmate.',
}

type StatusParts = Pick<GameState, 'status' | 'turn' | 'level' | 'player'>

export function statusText(game: StatusParts): string {
  const { status, turn, level, player } = game
  if (!status.over && level) {
    if (!isPlayersTurn(game)) return 'The computer is thinking'
    return status.check ? 'Your move, you’re in check' : 'Your move'
  }
  if (!status.over) return `${colorName(turn)} to move${status.check ? ', in check' : ''}`
  if (status.result === 'draw') return DRAW_TEXT[status.reason]
  const youWon = status.winner === player
  const loser = colorName(opposite(status.winner))
  const winner = level ? (youWon ? 'You win.' : 'The computer wins.') : `${colorName(status.winner)} wins.`
  if (status.result === 'checkmate') return `Checkmate. ${winner}`
  if (status.result === 'resignation') return level ? (youWon ? 'The computer resigns. You win.' : 'You resigned. The computer wins.') : `${loser} resigns. ${winner}`
  return level ? `${youWon ? 'The computer’s' : 'Your'} time ran out. ${winner}` : `${loser}’s time ran out. ${winner}`
}

export function resultText({ status }: Pick<GameState, 'status'>): string | null {
  if (!status.over) return null
  if (status.result === 'draw') return '½–½'
  return status.winner === 'w' ? '1–0' : '0–1'
}

/** For example "Replaying: 3. Nf3" or "Looking back: 3... Nc6". */
export function viewText({ history, viewPly, replaying }: Pick<GameState, 'history' | 'viewPly' | 'replaying'>): string {
  const lead = replaying ? 'Replaying' : 'Looking back'
  const move = viewPly ? history[viewPly - 1] : undefined
  if (!viewPly || !move) return `${lead}: the starting position`
  return `${lead}: ${Math.ceil(viewPly / 2)}${move.color === 'w' ? '.' : '...'} ${move.san}`
}
