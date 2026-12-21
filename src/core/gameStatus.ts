// Works out whether the game is still going, and which draws are available.
import { opposite } from './board'
import type { Color } from './board'
import type { RulesEngine } from './rulesEngine'

export type DrawClaim = 'threefold' | 'fifty-move'
export type DrawReason = DrawClaim | 'stalemate' | 'dead-position' | 'fivefold' | 'seventy-five-move'

export type GameStatus =
  | { over: false; check: boolean; claim: DrawClaim | null }
  | { over: true; result: 'checkmate'; winner: Color }
  | { over: true; result: 'draw'; reason: DrawReason }

export function getStatus(engine: RulesEngine): GameStatus {
  const check = engine.inCheck()
  if (engine.legalMoves().length === 0) {
    return check
      ? { over: true, result: 'checkmate', winner: opposite(engine.turn()) }
      : { over: true, result: 'draw', reason: 'stalemate' }
  }
  if (engine.hasInsufficientMaterial()) return { over: true, result: 'draw', reason: 'dead-position' }

  const positions = engine.positions()
  const current = positions[positions.length - 1]
  const repeats = positions.filter((p) => p === current).length
  const clock = engine.halfmoveClock()
  if (repeats >= 5) return { over: true, result: 'draw', reason: 'fivefold' }
  if (clock >= 150) return { over: true, result: 'draw', reason: 'seventy-five-move' }

  return { over: false, check, claim: repeats >= 3 ? 'threefold' : clock >= 100 ? 'fifty-move' : null }
}
