// What the board shows: the live game, or an earlier moment while looking back.
import { opposite, trackPieces } from '../core/board'
import type { MoveRecord, PlacedPiece, Square } from '../core/board'
import { detectOpening } from '../core/openingDetector'
import type { Opening, OpeningsTable } from '../core/openingDetector'
import openingsJson from '../data/openings.json'
import type { GameState } from './gameStore'

const openings = openingsJson as unknown as OpeningsTable

export interface View {
  /** Number of moves played at the moment shown. */
  ply: number
  pieces: PlacedPiece[]
  lastMove: MoveRecord | undefined
  checkSquare: Square | null
}

type Shown = Pick<GameState, 'history' | 'viewPly'>

export const shownPly = ({ history, viewPly }: Shown) => viewPly ?? history.length

export function getView(game: Shown): View {
  const ply = shownPly(game)
  const pieces = trackPieces(game.history.slice(0, ply))
  const lastMove = game.history[ply - 1]
  const inCheck = lastMove && /[+#]$/.test(lastMove.san) ? opposite(lastMove.color) : null
  const king = pieces.find((p) => p.type === 'k' && p.color === inCheck)
  return { ply, pieces, lastMove, checkSquare: king?.square ?? null }
}

export const getOpening = (game: Shown & Pick<GameState, 'positions'>): Opening | null =>
  detectOpening(game.positions.slice(0, shownPly(game) + 1), openings)
