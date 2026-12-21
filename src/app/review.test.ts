import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PromotionPiece, Square } from '../core/board'
import { ChessJsEngine } from '../core/rulesEngine'
import type { MoveRequest } from '../core/rulesEngine'
import type { AnalysisOptions, PositionReport } from '../engine/analysis'

/** A stand-in for the engine's review: each test decides when and how it finishes. */
const fake = vi.hoisted(() => ({
  jobs: [] as { history: unknown[]; options: AnalysisOptions; finish(reports: unknown): void; fail(error: Error): void; cancelled: boolean }[],
}))
vi.mock('../engine/analysis', async (original) => ({
  ...(await original<typeof import('../engine/analysis')>()),
  analyseGame: (history: unknown[], options: AnalysisOptions) => {
    let finish!: (reports: unknown) => void
    let fail!: (error: Error) => void
    const result = new Promise((resolve, reject) => ((finish = resolve), (fail = reject)))
    const job = { history, options, finish, fail, cancelled: false }
    fake.jobs.push(job)
    return {
      result,
      cancel() {
        job.cancelled = true
        finish(null)
      },
    }
  },
}))
vi.mock('../engine/opponent', () => ({
  startWorker() {
    throw new Error('No workers in tests')
  },
  MinimaxOpponent: class {
    async chooseMove() {
      return null
    }
    async evaluate() {
      return 0
    }
    cancel() {}
  },
}))
const heard = vi.hoisted(() => [] as string[])
vi.mock('../audio/player', () => ({ playSounds: (names: string[]) => heard.push(...names) }))

import { CAP, clampScore, markFor, needsSecondLook, reviewGame, useReview, worth } from './review'
import { MATE } from '../engine/analysis'
import { useGame } from './gameStore'

const req = (uci: string): MoveRequest => ({
  from: uci.slice(0, 2) as Square,
  to: uci.slice(2, 4) as Square,
  promotion: (uci[4] as PromotionPiece | undefined) || undefined,
})
const play = (line: string) => {
  const chess = new ChessJsEngine()
  for (const uci of line.split(' ')) chess.move(req(uci))
  return chess.history()
}
/** A position's report: its score for the side to move, and the engine's choice there. */
const at = (score: number, best: string | null, more: Partial<PositionReport> = {}): PositionReport => ({
  score,
  best: best ? req(best) : null,
  bestSan: best ? `best:${best}` : null,
  legal: 20,
  second: null,
  ...more,
})

// 1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6: nothing is ever taken.
const QUIET = play('e2e4 e7e5 g1f3 b8c6 f1c4 g8f6')
/** The engine always preferred some other move (a2a3), so every move played is judged by its loss. */
const judged = (...scores: number[]) => scores.map((s, i) => at(s, i < scores.length - 1 ? 'a2a3' : null))

describe('what a score is worth', () => {
  it('counts pawns in full while the game is close, and less once it is decided', () => {
    expect(worth(0)).toBe(0)
    expect(worth(250)).toBe(250)
    expect(worth(-400)).toBe(-400)
    expect(worth(700)).toBe(500)
    expect(worth(1000)).toBe(600)
    expect(worth(5000)).toBe(600)
    expect(worth(-2500)).toBe(-600)
  })

  it('puts a forced mate just above everything else, however far away', () => {
    expect(worth(MATE - 3)).toBe(700)
    expect(worth(MATE - 40)).toBe(700)
    expect(worth(-MATE)).toBe(-700)
  })

  it('clamps scores to ten pawns, with mates at the ends', () => {
    expect(clampScore(123)).toBe(123)
    expect(clampScore(4000)).toBe(CAP)
    expect(clampScore(-MATE + 5)).toBe(-CAP)
  })

  it('marks by the size of the loss', () => {
    expect(markFor(0)).toBe(null)
    expect(markFor(69)).toBe(null)
    expect(markFor(70)).toBe('?!')
    expect(markFor(149)).toBe('?!')
    expect(markFor(150)).toBe('?')
    expect(markFor(299)).toBe('?')
    expect(markFor(300)).toBe('??')
  })
})

describe('marking moves', () => {
  it('marks blunders, mistakes and inaccuracies by what they gave away', () => {
    // Each side's own view: White 0 to -300, Black 300 to 150, White -150 to -220, Black 220 to 160.
    const review = reviewGame(QUIET.slice(0, 4), judged(0, 300, -150, 220, -160))
    expect(review.moves.map((m) => m.mark)).toEqual(['??', '?', '?!', null])
    expect(review.moves.map((m) => m.loss)).toEqual([300, 150, 70, 60])
  })

  it('judges both sides from their own point of view', () => {
    // After 1. e4 Black is 2 pawns up (a mistake by White), then Black gives it all back and more.
    const review = reviewGame(QUIET.slice(0, 2), judged(0, 200, 200))
    expect(review.moves[0]).toMatchObject({ color: 'w', mark: '?', loss: 200 })
    expect(review.moves[1]).toMatchObject({ color: 'b', mark: '??', loss: 400 })
  })

  it('never marks a move that improved the position', () => {
    const review = reviewGame(QUIET.slice(0, 2), judged(0, -80, 0))
    expect(review.moves[0].loss).toBe(0)
    expect(review.moves[1].mark).toBe(null)
  })

  it('never marks the engine’s own choice, even when a later look rates it lower', () => {
    const reports = [at(50, 'e2e4'), at(300, 'e7e5'), at(-300, null)]
    const review = reviewGame(QUIET.slice(0, 2), reports)
    expect(review.moves.map((m) => [m.mark, m.loss, m.playedBest])).toEqual([[null, 0, true], [null, 0, true]])
  })

  it('never marks the only legal move', () => {
    const reports = [at(0, 'a2a3', { legal: 1 }), at(900, null)]
    expect(reviewGame(QUIET.slice(0, 1), reports).moves[0]).toMatchObject({ mark: null, loss: 0, forced: true })
  })

  it('treats a missed mate gently while still well ahead', () => {
    // Mate on the board, but the move played only keeps a rook's worth.
    expect(reviewGame(QUIET.slice(0, 1), judged(MATE - 5, -500)).moves[0].mark).toBe('?')
    // A queen and more still ahead: only an inaccuracy.
    expect(reviewGame(QUIET.slice(0, 1), judged(MATE - 5, -1000)).moves[0].mark).toBe('?!')
    // A slower mate is no loss at all.
    expect(reviewGame(QUIET.slice(0, 1), judged(MATE - 3, -(MATE - 9))).moves[0].mark).toBe(null)
    // But throwing a mate away for an even game is a blunder.
    expect(reviewGame(QUIET.slice(0, 1), judged(MATE - 5, 0)).moves[0].mark).toBe('??')
  })

  it('calls walking into mate a blunder, unless the game was already lost', () => {
    expect(reviewGame(QUIET.slice(0, 1), judged(0, MATE - 2)).moves[0].mark).toBe('??')
    expect(reviewGame(QUIET.slice(0, 1), judged(-300, MATE - 2)).moves[0].mark).toBe('??')
    expect(reviewGame(QUIET.slice(0, 1), judged(-1000, MATE - 2)).moves[0].mark).toBe('?!')
    expect(reviewGame(QUIET.slice(0, 1), judged(-MATE + 8, MATE - 2)).moves[0].mark).toBe(null)
  })

  it('cares little about pawns lost in a game already decided', () => {
    expect(reviewGame(QUIET.slice(0, 1), judged(-800, 1000)).moves[0].mark).toBe(null)
    expect(reviewGame(QUIET.slice(0, 1), judged(1000, -800)).moves[0].mark).toBe(null)
    expect(reviewGame(QUIET.slice(0, 1), judged(1000, 0)).moves[0].mark).toBe('??')
  })

  it('names the engine’s choice for each move', () => {
    const review = reviewGame(QUIET.slice(0, 1), judged(0, -300))
    expect(review.moves[0]).toMatchObject({ san: 'e4', bestSan: 'best:a2a3', playedBest: false })
  })
})

describe('good moves', () => {
  // 1. e4 e5 2. Nf3: White's second move is the one judged.
  const line = QUIET.slice(0, 3)

  it('earns ! for the engine’s choice when every other move was clearly worse, in a balanced game', () => {
    const reports = [at(0, 'e2e4'), at(0, 'e7e5'), at(30, 'g1f3', { second: -150 }), at(-30, null)]
    const review = reviewGame(line, reports)
    expect(review.moves[2]).toMatchObject({ mark: '!', good: 'only' })
  })

  it('earns ! for punishing the opponent’s mistake', () => {
    // Black's 1... e5 dropped 400; White's reply is the one move that cashes in.
    const reports = [at(0, 'e2e4'), at(0, 'd7d5'), at(400, 'g1f3', { second: 100 }), at(-400, null)]
    const review = reviewGame(line, reports)
    expect(review.moves[1].mark).toBe('??')
    expect(review.moves[2]).toMatchObject({ mark: '!', good: 'punish' })
  })

  it('does not give ! when other moves were nearly as good', () => {
    const reports = [at(0, 'e2e4'), at(0, 'e7e5'), at(30, 'g1f3', { second: -100 }), at(-30, null)]
    expect(reviewGame(line, reports).moves[2].mark).toBe(null)
  })

  it('does not give ! without knowing the other moves', () => {
    const reports = [at(0, 'e2e4'), at(0, 'e7e5'), at(30, 'g1f3'), at(-30, null)]
    expect(reviewGame(line, reports).moves[2].mark).toBe(null)
  })

  it('does not give ! for a move that wasn’t the engine’s choice', () => {
    const reports = [at(0, 'e2e4'), at(0, 'e7e5'), at(30, 'b1c3', { second: 30 }), at(-30, null)]
    expect(reviewGame(line, reports).moves[2].mark).toBe(null)
  })

  it('does not give ! for keeping a big lead, unless the opponent just slipped', () => {
    const reports = [at(0, 'e2e4'), at(-700, 'e7e5'), at(700, 'g1f3', { second: 100 }), at(-700, null)]
    expect(reviewGame(line, reports).moves[2].mark).toBe(null)
  })

  it('does not give ! for the only legal move', () => {
    const reports = [at(0, 'e2e4'), at(0, 'e7e5'), at(30, 'g1f3', { legal: 1, second: -500 }), at(-30, null)]
    expect(reviewGame(line, reports).moves[2].mark).toBe(null)
  })

  it('does not give ! for taking back a piece just taken', () => {
    // 1. e4 d5 2. exd5 Qxd5: Black's queen takes back on d5.
    const trade = play('e2e4 d7d5 e4d5 d8d5')
    const reports = [at(0, 'e2e4'), at(0, 'd7d5'), at(0, 'e4d5'), at(0, 'd8d5', { second: -300 }), at(0, null)]
    expect(reviewGame(trade, reports).moves[3].mark).toBe(null)
    expect(needsSecondLook(trade, reports, 3)).toBe(false)
  })

  it('only asks for a second look where ! is possible', () => {
    const reports = [at(0, 'e2e4'), at(0, 'e7e5'), at(30, 'g1f3'), at(-30, null)]
    expect(needsSecondLook(line, reports, 2)).toBe(true)
    // Not the engine's choice.
    expect(needsSecondLook(line, [at(0, 'd2d4'), at(0, null)], 0)).toBe(false)
    // Decided, and the opponent hadn't just slipped.
    expect(needsSecondLook(line, [at(0, 'e2e4'), at(-700, 'e7e5'), at(700, 'g1f3'), at(-700, null)], 2)).toBe(false)
    // Decided because the opponent just slipped.
    expect(needsSecondLook(line, [at(0, 'e2e4'), at(0, 'd7d5'), at(700, 'g1f3'), at(-700, null)], 2)).toBe(true)
    // The last position has no move to judge.
    expect(needsSecondLook(line, reports, 3)).toBe(false)
  })
})

describe('the summary', () => {
  it('counts each side’s marks and works out the average loss', () => {
    // White: 0 -> -300 (??), then -150 -> -220 (?!). Black: 300 -> 150 (?), then 220 -> 160 (60, no mark).
    const review = reviewGame(QUIET.slice(0, 4), judged(0, 300, -150, 220, -160))
    expect(review.summary.w).toEqual({ marks: { '??': 1, '?': 0, '?!': 1, '!': 0 }, averageLoss: 185, moves: 2 })
    expect(review.summary.b).toEqual({ marks: { '??': 0, '?': 1, '?!': 0, '!': 0 }, averageLoss: 105, moves: 2 })
  })

  it('uses clamped scores for the average loss, so one lost mate doesn’t swamp it', () => {
    const review = reviewGame(QUIET.slice(0, 1), judged(MATE - 5, MATE - 2))
    expect(review.summary.w.averageLoss).toBe(2 * CAP)
  })

  it('gives White’s score in every position', () => {
    const review = reviewGame(QUIET.slice(0, 2), judged(20, 30, 40))
    expect(review.white).toEqual([20, -30, 40])
  })

  it('handles a game with no moves for one side', () => {
    const review = reviewGame(QUIET.slice(0, 1), judged(0, 0))
    expect(review.summary.b).toEqual({ marks: { '??': 0, '?': 0, '?!': 0, '!': 0 }, averageLoss: 0, moves: 0 })
  })
})

describe('the review’s state', () => {
  const game = () => useGame.getState()
  const review = () => useReview.getState()
  const move = (uci: string) => game().tryMove(uci.slice(0, 2) as Square, uci.slice(2, 4) as Square)
  /** Fool's mate: Black wins in two. */
  const foolsMate = () => {
    game().startGame('w', null, true)
    for (const uci of ['f2f3', 'e7e5', 'g2g4', 'd8h4']) move(uci)
  }
  const flush = () => new Promise((done) => setTimeout(done, 0))
  const reports = () => [at(0, 'e2e4'), at(80, 'e7e5'), at(-300, 'e2e4'), at(MATE - 1, 'd8h4'), at(-MATE, null)]

  beforeEach(() => {
    review().cancel()
    fake.jobs.length = 0
    heard.length = 0
  })

  it('only reviews a finished game', () => {
    game().startGame('w', null, true)
    move('e2e4')
    review().start()
    expect(review().status.phase).toBe('idle')
    expect(fake.jobs).toHaveLength(0)
  })

  it('reports progress, then the marks', async () => {
    foolsMate()
    heard.length = 0
    review().start()
    expect(review().status).toEqual({ phase: 'running', done: 0, total: 5 })
    expect(review().open).toBe(true)
    fake.jobs[0].options.onProgress(3, 5)
    expect(review().status).toEqual({ phase: 'running', done: 3, total: 5 })
    fake.jobs[0].finish(reports())
    await flush()
    const status = review().status
    expect(status.phase).toBe('done')
    if (status.phase === 'done') expect(status.review.moves.map((m) => m.mark)).toEqual(['?!', null, '??', null])
    // The review is silent, and leaves the game alone.
    expect(heard).toEqual([])
    expect(game().history).toHaveLength(4)
    expect(game().status).toMatchObject({ over: true, result: 'checkmate', winner: 'b' })
  })

  it('tells the engine the last position is worth nothing after a draw by rule, and not otherwise', () => {
    foolsMate()
    review().start()
    expect(fake.jobs[0].options.drawnAtEnd).toBe(false)
  })

  it('can be cancelled', async () => {
    foolsMate()
    review().start()
    review().cancel()
    expect(fake.jobs[0].cancelled).toBe(true)
    expect(review().status.phase).toBe('idle')
    await flush()
    expect(review().status.phase).toBe('idle')
  })

  it('says so when the engine fails, and can try again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    foolsMate()
    review().start()
    fake.jobs[0].fail(new Error('boom'))
    await flush()
    expect(review().status.phase).toBe('failed')
    review().start()
    expect(review().status.phase).toBe('running')
    expect(fake.jobs).toHaveLength(2)
  })

  it('ignores a review that was replaced', async () => {
    foolsMate()
    review().start()
    review().cancel()
    review().start()
    fake.jobs[0].finish(reports())
    await flush()
    expect(review().status.phase).toBe('running')
  })

  it('stays while you look back through the game', async () => {
    foolsMate()
    review().start()
    fake.jobs[0].finish(reports())
    await flush()
    game().view(1)
    game().flip()
    expect(review().status.phase).toBe('done')
  })

  it('is dropped when a move is taken back', async () => {
    foolsMate()
    review().start()
    fake.jobs[0].finish(reports())
    await flush()
    game().undo()
    expect(review().status.phase).toBe('idle')
    expect(review().open).toBe(false)
  })

  it('stops, and is dropped, when a new game starts', () => {
    foolsMate()
    review().start()
    game().startGame('w', null, true)
    expect(fake.jobs[0].cancelled).toBe(true)
    expect(review().status.phase).toBe('idle')
  })
})
