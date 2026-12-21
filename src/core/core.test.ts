import { describe, expect, it } from 'vitest'
import { fromScreen, toScreen, toSquare, trackPieces } from './board'
import type { PromotionPiece, Square } from './board'
import { ChessJsEngine } from './rulesEngine'
import { validateMove } from './moveValidator'
import type { ValidateOptions } from './moveValidator'
import { getStatus } from './gameStatus'
import { detectOpening } from './openingDetector'
import type { OpeningsTable } from './openingDetector'
import openings from '../data/openings.json'

const table = openings as unknown as OpeningsTable
const KIWIPETE = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1'

/** Plays moves written as "e2e4 e7e5 a7a8q". */
function play(moves: string, fen?: string) {
  const engine = new ChessJsEngine(fen)
  for (const m of moves.split(' ').filter(Boolean)) {
    engine.move({
      from: m.slice(0, 2) as Square,
      to: m.slice(2, 4) as Square,
      promotion: (m[4] as PromotionPiece) || undefined,
    })
  }
  return engine
}

const reason = (engine: ChessJsEngine, move: string, opts: ValidateOptions = {}) => {
  const v = validateMove(engine, move.slice(0, 2) as Square, move.slice(2, 4) as Square, opts)
  return v.ok ? 'OK' : v.reason
}

const shuffle = (times: number) => Array(times).fill('g1f3 g8f6 f3g1 f6g8').join(' ')

describe('legal move counts match the published perft totals', () => {
  const cases: [string, string | undefined, number[]][] = [
    ['start', undefined, [20, 400, 8902, 197281]],
    ['castling, pins and en passant', KIWIPETE, [48, 2039, 97862]],
    ['en passant pins', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [14, 191, 2812, 43238]],
    ['promotions', 'n1n5/PPPk4/8/8/8/8/4Kppp/5N1N b - - 0 1', [24, 496, 9483]],
  ]
  it.each(cases)('%s', (_name, fen, totals) => {
    totals.forEach((n, i) => expect(new ChessJsEngine(fen).perft(i + 1)).toBe(n))
  }, 60000)
})

describe('every refused move gets the right reason', () => {
  // reason, moves played first, the refused move, starting position
  const cases: [string, string, string, string?][] = [
    ['NOT_YOUR_TURN', '', 'e7e5'],
    ['NO_PIECE', '', 'e4e5'],
    ['OWN_PIECE_ON_TARGET', '', 'd1d2'],
    ['WRONG_PATTERN', '', 'g1g3'],
    ['WRONG_PATTERN', '', 'e2e5'],
    ['WRONG_PATTERN', 'e2e3 a7a6', 'e3e5'],
    ['WRONG_PATTERN', 'e2e4 a7a6', 'e1e3'],
    ['PATH_BLOCKED', '', 'a1a3'],
    ['PATH_BLOCKED', '', 'f1b5'],
    ['PATH_BLOCKED', 'g1f3 a7a6', 'e1g1'],
    ['PATH_BLOCKED', 'a2a3 e7e5 b2b3 e5e4 h2h3 e4e3', 'e2e4'],
    ['PAWN_RULE', 'e2e4 e7e5', 'e4e5'],
    ['PAWN_RULE', '', 'e2d3'],
    ['PAWN_RULE', 'e2e4 d7d6 e4e5 a7a6 a2a3 d6d5', 'e5d6'],
    ['EN_PASSANT_EXPIRED', 'e2e4 a7a6 e4e5 d7d5 h2h3 h7h6', 'e5d6'],
    ['CASTLING_RIGHTS_LOST', 'e2e4 e7e5 g1f3 g8f6 f1e2 f8e7 e1f1 a7a6 f1e1 a6a5', 'e1g1'],
    ['CASTLING_RIGHTS_LOST', '', 'e1c1', '4k3/8/8/8/8/8/8/4K3 w - - 0 1'],
    ['CASTLING_THROUGH_CHECK', '', 'e1g1', '4kr2/8/8/8/8/8/8/4K2R w K - 0 1'],
    ['CASTLING_THROUGH_CHECK', '', 'e1g1', '4k1r1/8/8/8/8/8/8/4K2R w K - 0 1'],
    ['CASTLING_THROUGH_CHECK', '', 'e1g1', '3kr3/8/8/8/8/8/8/4K2R w K - 0 1'],
    ['KING_IN_CHECK', 'e2e4 f7f6 d2d4 g7g5 a2a3 a7a5 f1b5 b7b6 d1h5', 'a8a7', undefined],
    ['PINNED', '', 'e2c3', '4r1k1/8/8/8/8/8/4N3/4K3 w - - 0 1'],
    ['PINNED', '', 'e5d6', '8/8/8/K2pP2r/8/8/8/7k w - d6 0 1'],
    ['KING_INTO_CHECK', '', 'e1d1', '3r2k1/8/8/8/8/8/8/4K3 w - - 0 1'],
  ]
  it.each(cases)('%s after "%s", trying %s', (code, moves, move, fen) => {
    expect(reason(play(moves, fen), move)).toBe(code)
  })

  it('GAME_OVER', () => expect(reason(play(''), 'e2e4', { gameOver: true })).toBe('GAME_OVER'))

  it('NOT_YOUR_PIECE when only one side is yours', () =>
    expect(reason(play(''), 'e7e5', { playerColor: 'w' })).toBe('NOT_YOUR_PIECE'))

  it('accepts exactly the 48 legal moves in a busy position', () => {
    const engine = new ChessJsEngine(KIWIPETE)
    let ok = 0
    for (let a = 0; a < 64; a++)
      for (let b = 0; b < 64; b++)
        if (a !== b && reason(engine, toSquare(a % 8, a >> 3) + toSquare(b % 8, b >> 3)) === 'OK') ok++
    expect(ok).toBe(48)
  })
})

describe('special moves', () => {
  it('castles, captures en passant and promotes, with the piece tracker in step', () => {
    const engine = play('e2e4 a7a6 e4e5 d7d5 e5d6 g8f6 g1f3 g7g6 f1e2 f8g7 e1g1 e8g8 d6c7 a6a5 c7b8n')
    const tracked = trackPieces(engine.history())
    const board = Object.fromEntries(tracked.map((p) => [p.square, p.color + p.type]))
    expect(board).toMatchObject({ g1: 'wk', f1: 'wr', g8: 'bk', f8: 'br', b8: 'wn' })
    expect(board.d5).toBeUndefined()
    for (const p of tracked) expect(engine.pieceAt(p.square)).toEqual({ color: p.color, type: p.type })
    expect(tracked).toHaveLength(engine.fen().split(' ')[0].replace(/[^a-z]/gi, '').length)
  })

  it('asks for a promotion piece', () => {
    const v = validateMove(new ChessJsEngine('8/P6k/8/8/8/8/8/K7 w - - 0 1'), 'a7', 'a8')
    expect(v).toEqual({ ok: true, needsPromotion: true })
  })
})

describe('game status', () => {
  const fromFen = (fen: string) => getStatus(new ChessJsEngine(fen))

  it('checkmate', () =>
    expect(getStatus(play('f2f3 e7e5 g2g4 d8h4'))).toEqual({ over: true, result: 'checkmate', winner: 'b' }))
  it('check', () => expect(getStatus(play('e2e4 d7d5 f1b5'))).toMatchObject({ over: false, check: true }))
  it('stalemate', () => expect(fromFen('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')).toMatchObject({ reason: 'stalemate' }))
  it('dead position', () =>
    expect(fromFen('8/8/8/4k3/8/8/8/K5B1 w - - 0 1')).toMatchObject({ reason: 'dead-position' }))
  it('threefold can be claimed, not forced', () => {
    expect(getStatus(play(shuffle(1)))).toMatchObject({ over: false, claim: null })
    expect(getStatus(play(shuffle(2)))).toMatchObject({ over: false, claim: 'threefold' })
  })
  it('fivefold ends the game', () => expect(getStatus(play(shuffle(4)))).toMatchObject({ reason: 'fivefold' }))
  it('fifty-move can be claimed, seventy-five ends the game', () => {
    const at = (clock: number) => fromFen(`4k3/8/8/8/8/8/8/R3K3 w - - ${clock} 90`)
    expect(at(99)).toMatchObject({ over: false, claim: null })
    expect(at(100)).toMatchObject({ over: false, claim: 'fifty-move' })
    expect(at(150)).toMatchObject({ reason: 'seventy-five-move' })
  })
})

describe('openings', () => {
  const opening = (moves: string) => detectOpening(play(moves).positions(), table)

  it('has no name before the first move', () => expect(opening('')).toBeNull())
  it("names the King's Gambit Accepted", () =>
    expect(opening('e2e4 e7e5 f2f4 e5f4')).toEqual({
      eco: 'C33',
      name: "King's Gambit Accepted",
      isGambit: true,
      inBook: true,
    }))
  it('finds the same opening through another move order', () => {
    const direct = opening('d2d4 d7d5 c2c4 e7e6')
    expect(direct?.name).toBe("Queen's Gambit Declined")
    expect(opening('c2c4 e7e6 d2d4 d7d5')).toEqual(direct)
  })
  it('keeps the last name once out of book', () => {
    const o = opening('e2e4 c7c5 a2a3 h7h5 h2h4 a7a5')
    expect(o?.name).toMatch(/^Sicilian Defense/)
    expect(o?.inBook).toBe(false)
  })
})

it('screen and board squares convert both ways for either side', () => {
  for (const side of ['w', 'b'] as const)
    for (let col = 0; col < 8; col++)
      for (let row = 0; row < 8; row++) expect(toScreen(fromScreen(col, row, side)!, side)).toEqual({ col, row })
  expect(fromScreen(0, 7, 'w')).toBe('a1')
  expect(fromScreen(0, 7, 'b')).toBe('h8')
})
