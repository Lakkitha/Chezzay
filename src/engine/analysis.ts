// Post-game review: the engine looks at every position of a finished game, in a worker of its own.
import type { MoveRecord, PromotionPiece, Square } from '../core/board'
import { ChessJsEngine } from '../core/rulesEngine'
import type { MoveRequest } from '../core/rulesEngine'
import type { SearchLimits } from './minimax/search'
import type { SearchReply, SearchRequest } from './minimax/search.worker'
import { startWorker } from './opponent'

/** The engine's score for being checkmated. Its own mate scores sit just inside ±MATE. */
export const MATE = 100_000

/**
 * Under 0.2 s a position, which reaches 4 to 6 moves deep: deeper than Medium, short of Hard.
 * A 40-move game has 81 positions, so with the second looks below the review takes about 20 s.
 */
export const REVIEW_LIMITS: SearchLimits = { depth: 30, timeMs: 180, noise: 0 }
/** The second look, for the best move other than the engine's, only needs a rough answer. */
export const SECOND_LIMITS: SearchLimits = { depth: 30, timeMs: 120, noise: 0 }
/** Far longer than one position takes. */
const GIVE_UP_MS = 10_000

export interface PositionReport {
  /** Hundredths of a pawn for the side to move. Mates are near ±MATE. */
  score: number
  /** The engine's choice, or null when there is no legal move (or it wasn't needed). */
  best: MoveRequest | null
  bestSan: string | null
  /** How many legal moves there were. */
  legal: number
  /** The best score for the side to move without the engine's choice, when that was asked for. */
  second: number | null
}

export interface AnalysisOptions {
  onProgress(done: number, total: number): void
  /** The game ended in a draw by rule, such as a repetition or 50 moves, so the last position is worth 0. */
  drawnAtEnd?: boolean
  /** Asked once a position's score is known: whether to also score the best move other than the engine's. */
  wantsSecond?(ply: number, reports: PositionReport[]): boolean
}

export interface Analysis {
  /** One report per position, from the start to the end of the game. Null if cancelled. Rejects if the engine fails. */
  result: Promise<PositionReport[] | null>
  cancel(): void
}

type Found = { score: number; best: MoveRequest | null }

const uci = (m: MoveRequest) => m.from + m.to + (m.promotion ?? '')
const fromUci = (s: string): MoveRequest => ({
  from: s.slice(0, 2) as Square,
  to: s.slice(2, 4) as Square,
  promotion: (s[4] as PromotionPiece | undefined) || undefined,
})

function sanOf(chess: ChessJsEngine, move: MoveRequest | null) {
  if (!move) return null
  const { san } = chess.move(move)
  chess.undo()
  return san
}

export function analyseGame(history: MoveRecord[], options: AnalysisOptions): Analysis {
  let worker: Worker | null = null
  let stopped = false
  let nextId = 0
  let pending: { id: number; resolve(found: SearchReply | null): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> } | null = null

  const settle = () => {
    worker?.terminate()
    worker = null
    const last = pending
    pending = null
    if (last) clearTimeout(last.timer)
    return last
  }
  const fail = (message: string) => settle()?.reject(new Error(message))

  /** One search in the worker. Resolves to null once cancelled. */
  const ask = (moves: string[], limits: SearchLimits, exclude?: string[]) =>
    new Promise<SearchReply | null>((resolve, reject) => {
      if (stopped) return resolve(null)
      const id = ++nextId
      const timer = setTimeout(() => fail('The engine did not answer in time.'), GIVE_UP_MS)
      pending = { id, resolve, reject, timer }
      try {
        worker ??= start()
        const request: SearchRequest = { id, moves, limits, exclude }
        worker.postMessage(request)
      } catch (error) {
        fail(String(error))
      }
    })

  const start = () => {
    const w = startWorker()
    w.onmessage = (e: MessageEvent<SearchReply>) => {
      if (!pending || pending.id !== e.data.id) return
      if (e.data.error || !e.data.move) return fail(e.data.error ?? 'The engine found no move.')
      const { resolve, timer } = pending
      clearTimeout(timer)
      pending = null
      resolve(e.data)
    }
    w.onerror = (e) => fail(e.message || 'The engine stopped.')
    return w
  }

  /** The score for the side to move here, including the cases the engine can't search. */
  const scoreHere = async (chess: ChessJsEngine, moves: string[], limits: SearchLimits, hops = 0): Promise<Found | null> => {
    const legal = chess.legalMoves()
    if (!legal.length) return { score: chess.inCheck() ? -MATE : 0, best: null }
    if (legal.length === 1 && hops < 4) {
      // With one legal move the engine answers 0 without looking, so look past it instead.
      chess.move(legal[0])
      const next = await scoreHere(chess, [...moves, uci(legal[0])], limits, hops + 1)
      chess.undo()
      return next && { score: -next.score, best: legal[0] }
    }
    const reply = await ask(moves, limits)
    return reply && { score: reply.score ?? 0, best: fromUci(reply.move!) }
  }

  /** The best score without the engine's choice. */
  const secondBest = async (chess: ChessJsEngine, moves: string[], legal: MoveRequest[], best: MoveRequest) => {
    const others = legal.filter((m) => uci(m) !== uci(best))
    if (others.length !== 1) return (await ask(moves, SECOND_LIMITS, [uci(best)]))?.score ?? null
    // Leaving the engine one move would get that 0-without-looking answer again.
    chess.move(others[0])
    const next = await scoreHere(chess, [...moves, uci(others[0])], SECOND_LIMITS, 1)
    chess.undo()
    return next && -next.score
  }

  const run = async (): Promise<PositionReport[] | null> => {
    const chess = new ChessJsEngine()
    const moves: string[] = []
    const reports: PositionReport[] = []
    const total = history.length + 1
    for (let ply = 0; ply <= history.length; ply++) {
      if (ply > 0) {
        chess.move(history[ply - 1])
        moves.push(uci(history[ply - 1]))
      }
      const legal = chess.legalMoves()
      const last = ply === history.length
      let found: Found | null
      if (last && options.drawnAtEnd) found = { score: 0, best: null }
      // A forced move's position is worth the opposite of the next one, which is searched next anyway.
      else if (legal.length === 1 && !last) found = { score: NaN, best: legal[0] }
      else found = await scoreHere(chess, moves, REVIEW_LIMITS)
      if (!found || stopped) return null
      reports.push({ score: found.score, best: found.best, bestSan: sanOf(chess, found.best), legal: legal.length, second: null })
      for (let i = ply - 1; i >= 0 && Number.isNaN(reports[i].score); i--) reports[i].score = -reports[i + 1].score

      if (!last && found.best && !Number.isNaN(found.score) && legal.length > 1 && options.wantsSecond?.(ply, reports)) {
        const second = await secondBest(chess, moves, legal, found.best)
        if (stopped) return null
        reports[ply].second = second
      }
      options.onProgress(ply + 1, total)
    }
    return reports
  }

  const result = run().finally(() => settle())
  return {
    result,
    cancel() {
      stopped = true
      settle()?.resolve(null)
    },
  }
}
