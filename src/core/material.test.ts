import { describe, expect, it } from 'vitest'
import { trackPieces } from './board'
import type { PromotionPiece, Square } from './board'
import { ChessJsEngine } from './rulesEngine'
import { capturedBy, materialLead } from './material'

/** Plays moves written as "e2e4 e7e5 a7a8q" from the starting position and returns the history. */
function play(moves: string) {
  const engine = new ChessJsEngine()
  for (const m of moves.split(' ').filter(Boolean)) {
    engine.move({
      from: m.slice(0, 2) as Square,
      to: m.slice(2, 4) as Square,
      promotion: (m[4] as PromotionPiece) || undefined,
    })
  }
  return engine.history()
}

const leads = (moves: string) => {
  const pieces = trackPieces(play(moves))
  return { w: materialLead(pieces, 'w'), b: materialLead(pieces, 'b') }
}

describe('captured pieces', () => {
  it('starts empty', () => {
    expect(capturedBy([], 'w')).toEqual([])
    expect(capturedBy([], 'b')).toEqual([])
  })

  it('belong to the side that took them', () => {
    const history = play('e2e4 d7d5 e4d5')
    expect(capturedBy(history, 'w')).toEqual(['p'])
    expect(capturedBy(history, 'b')).toEqual([])
  })

  it('include a pawn taken en passant', () => {
    const history = play('e2e4 a7a6 e4e5 d7d5 e5d6')
    expect(history.at(-1)!.isEnPassant).toBe(true)
    expect(capturedBy(history, 'w')).toEqual(['p'])
  })

  it('are grouped by type, cheapest first', () => {
    // White takes a pawn, then the a8 rook while promoting, after taking two more pawns.
    const history = play('e2e4 d7d5 e4d5 c7c6 d5c6 g8f6 c6b7 b8d7 b7a8q')
    expect(capturedBy(history, 'w')).toEqual(['p', 'p', 'p', 'r'])
  })

  it('show a promoted piece as what it became', () => {
    const history = play('e2e4 d7d5 e4d5 c7c6 d5c6 g8f6 c6b7 b8d7 b7a8q d7b6 g1f3 b6a8')
    expect(capturedBy(history, 'b')).toEqual(['q'])
  })
})

describe('material lead', () => {
  it('is nothing for either side at the start', () => {
    expect(leads('')).toEqual({ w: 0, b: 0 })
  })

  it('goes only to the side that is ahead', () => {
    expect(leads('e2e4 d7d5 e4d5')).toEqual({ w: 1, b: 0 })
    expect(leads('e2e4 f7f5 g1f3 f5e4')).toEqual({ w: 0, b: 1 })
  })

  it('is nothing when material is level after a trade', () => {
    expect(leads('e2e4 d7d5 e4d5 d8d5')).toEqual({ w: 0, b: 0 })
  })

  it('counts a promoted queen at full value', () => {
    // Captures alone would say 8 (three pawns and a rook); the new queen adds 8 more.
    expect(leads('e2e4 d7d5 e4d5 c7c6 d5c6 g8f6 c6b7 b8d7 b7a8q')).toEqual({ w: 16, b: 0 })
  })

  it('drops when the promoted queen is taken', () => {
    expect(leads('e2e4 d7d5 e4d5 c7c6 d5c6 g8f6 c6b7 b8d7 b7a8q d7b6 g1f3 b6a8')).toEqual({ w: 7, b: 0 })
  })
})
