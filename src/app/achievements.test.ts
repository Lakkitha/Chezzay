import { describe, expect, it } from 'vitest'
import { ChessJsEngine } from '../core/rulesEngine'
import type { Square } from '../core/board'
import { findLevel } from '../engine/levels'
import { ACHIEVEMENTS, gameUnlocks, moveUnlocks, reviewUnlocks, tallyGame, wasBehind } from './achievements'
import type { FinishedGame } from './achievements'
import { emptyRecord } from './record'
import type { GameReview } from './review'

/** Plays moves written like "e2e4 e7e5" and returns what was played. */
function play(moves: string) {
  const engine = new ChessJsEngine()
  for (const m of moves.split(' ').filter(Boolean)) {
    engine.move({ from: m.slice(0, 2) as Square, to: m.slice(2, 4) as Square, promotion: (m[4] as 'q' | 'n' | undefined) || undefined })
  }
  return engine.history()
}

const easy = findLevel('easy')!
const FOOLS_MATE = 'f2f3 e7e5 g2g4 d8h4'
// A smothered mate from the Caro-Kann: the knight mates a king boxed in by its own pieces.
const SMOTHERED = 'e2e4 c7c6 d2d4 d7d5 b1c3 d5e4 c3e4 b8d7 d1e2 g8f6 e4d6'

const game = (moves: string, status: FinishedGame['status'], over: Partial<FinishedGame> = {}): FinishedGame => ({
  history: play(moves),
  status,
  level: null,
  player: 'w',
  opening: null,
  ...over,
})

describe('moves that unlock something', () => {
  const last = (moves: string) => moveUnlocks(play(moves).at(-1)!)
  it.each([
    ['e2e4 a7a6 e4e5 d7d5 e5d6', ['en-passant']],
    ['b2b4 g8f6 b4b5 f6e4 b5b6 e4c3 b6a7 c3e4 a7b8n', ['knight-promotion']],
    ['d2d4 d7d5 b1c3 b8c6 c1f4 c8f5 d1d2 d8d7 e1c1', ['long-castle']],
    ['e2e4 d7d5 e4d5 d8d5 b1c3 a7a6 c3d5', ['queen-hunter']],
    ['e2e4 e7e5 g1f3 g8f6 f1e2 f8e7 e1g1', []],
    ['e2e4', []],
  ])('%s', (moves, expected) => expect(last(moves)).toEqual(expected))
})

describe('the record', () => {
  it('counts results against each level, and the winning run', () => {
    let r = emptyRecord()
    r = tallyGame(r, game('e2e4', { over: true, result: 'resignation', winner: 'w' }, { level: easy }), 'a')
    r = tallyGame(r, game('e2e4', { over: true, result: 'checkmate', winner: 'w' }, { level: easy }), 'b')
    expect(r.computer.easy).toEqual({ won: 2, drawn: 0, lost: 0 })
    expect(r).toMatchObject({ streak: 2, bestStreak: 2 })
    r = tallyGame(r, game('e2e4', { over: true, result: 'draw', reason: 'agreement' }, { level: easy }), 'c')
    r = tallyGame(r, game('e2e4', { over: true, result: 'timeout', winner: 'b' }, { level: easy }), 'd')
    expect(r.computer.easy).toEqual({ won: 2, drawn: 1, lost: 1 })
    expect(r).toMatchObject({ streak: 0, bestStreak: 2 })
  })

  it('counts games with a friend by colour', () => {
    let r = emptyRecord()
    r = tallyGame(r, game(FOOLS_MATE, { over: true, result: 'checkmate', winner: 'b' }), 'a')
    r = tallyGame(r, game('e2e4', { over: true, result: 'draw', reason: 'stalemate' }), 'b')
    expect(r.friend).toEqual({ white: 0, black: 1, drawn: 1 })
    expect(r.computer).toEqual({})
  })

  it('counts a game once, however often it ends', () => {
    const once = tallyGame(emptyRecord(), game('e2e4', { over: true, result: 'resignation', winner: 'b' }), 'same')
    expect(tallyGame(once, game('e2e4', { over: true, result: 'resignation', winner: 'w' }), 'same')).toBe(once)
  })

  it('remembers each opening once', () => {
    let r = emptyRecord()
    for (const [id, opening] of [['a', 'Sicilian Defense'], ['b', 'Sicilian Defense'], ['c', "King's Gambit"]]) {
      r = tallyGame(r, game('e2e4', { over: true, result: 'draw', reason: 'agreement' }, { opening }), id)
    }
    expect(r.openings).toEqual(['Sicilian Defense', "King's Gambit"])
  })
})

describe('games that unlock something', () => {
  const unlocks = (g: FinishedGame, record = emptyRecord()) => gameUnlocks(g, record)

  it('a quick checkmate with a friend counts for the winner', () => {
    expect(unlocks(game(FOOLS_MATE, { over: true, result: 'checkmate', winner: 'b' }))).toEqual(['checkmate', 'quick-mate'])
  })

  it('beating a level, but not losing to it', () => {
    const won = game(FOOLS_MATE, { over: true, result: 'checkmate', winner: 'b' }, { level: easy, player: 'b' })
    expect(unlocks(won)).toEqual(['beat-easy', 'checkmate', 'quick-mate'])
    expect(unlocks({ ...won, player: 'w' })).toEqual([])
  })

  it('a knight mate', () => {
    expect(unlocks(game(SMOTHERED, { over: true, result: 'checkmate', winner: 'w' }))).toContain('knight-mate')
  })

  it('a stalemate, a win on time, and a long game', () => {
    expect(unlocks(game('e2e4', { over: true, result: 'draw', reason: 'stalemate' }))).toEqual(['stalemate'])
    expect(unlocks(game('e2e4', { over: true, result: 'timeout', winner: 'w' }))).toEqual(['flag'])
    const shuffle = Array.from({ length: 30 }, () => 'g1f3 g8f6 f3g1 f6g8').join(' ')
    expect(unlocks(game(shuffle, { over: true, result: 'draw', reason: 'fivefold' }))).toEqual(['marathon'])
  })

  it('the ones that build up over many games', () => {
    const record = { ...emptyRecord(), openings: Array.from({ length: 10 }, (_, i) => `Opening ${i}`), friend: { white: 4, black: 3, drawn: 3 } }
    expect(unlocks(game('e2e4', { over: true, result: 'draw', reason: 'agreement' }), record)).toEqual(['well-read', 'regular'])
    const progress = (id: string) => ACHIEVEMENTS.find((a) => a.id === id)!.progress!(emptyRecord())
    expect(progress('well-read')).toEqual([0, 10])
    expect(progress('regular')).toEqual([0, 10])
  })
})

describe('a comeback', () => {
  // White's queen is taken on f7 and never won back.
  const QUEEN_LOST = 'e2e4 e7e5 d1h5 b8c6 h5f7 e8f7 d2d3'

  it('needs you to be behind after a move of your own', () => {
    expect(wasBehind(play(QUEEN_LOST), 'w', 5)).toBe(true)
    expect(wasBehind(play(QUEEN_LOST), 'b', 5)).toBe(false)
  })

  it('ignores being halfway through a trade', () => {
    // The queens are traded on f3: White is a queen down for a moment, but never after a move of its own.
    const trade = play('e2e4 d7d5 e4d5 d8d5 d1f3 d5f3 g1f3')
    expect(wasBehind(trade, 'w', 5)).toBe(false)
    expect(wasBehind(trade.slice(0, -1), 'b', 5)).toBe(false)
  })
})

describe('reviews that unlock something', () => {
  const summary = (marks: Partial<Record<'??' | '?' | '?!' | '!', number>>, moves = 25) => ({
    marks: { '??': 0, '?': 0, '?!': 0, '!': 0, ...marks },
    averageLoss: 20,
    moves,
  })
  const review = (w: ReturnType<typeof summary>, b: ReturnType<typeof summary>) => ({ moves: [], white: [], summary: { w, b } }) as GameReview

  it('a clean sheet needs a long enough game with no mistakes or blunders', () => {
    expect(reviewUnlocks(review(summary({ '?!': 3 }), summary({ '??': 1 })), ['w'])).toEqual(['clean-sheet'])
    expect(reviewUnlocks(review(summary({ '?': 1 }), summary({})), ['w'])).toEqual([])
    expect(reviewUnlocks(review(summary({}, 12), summary({})), ['w'])).toEqual([])
  })

  it('only looks at your sides', () => {
    const r = review(summary({ '??': 2 }), summary({ '!': 1 }))
    expect(reviewUnlocks(r, ['w'])).toEqual([])
    expect(reviewUnlocks(r, ['w', 'b'])).toEqual(['clean-sheet', 'found-it'])
  })
})
