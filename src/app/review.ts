// Post-game review: pencil marks on each move, worked out from the engine's scores, and the state of the review.
import { create } from 'zustand'
import type { Color, MoveRecord } from '../core/board'
import type { GameStatus } from '../core/gameStatus'
import type { MoveRequest } from '../core/rulesEngine'
import { MATE, analyseGame } from '../engine/analysis'
import type { Analysis, PositionReport } from '../engine/analysis'
import { useGame } from './gameStore'

export type Mark = '??' | '?' | '?!' | '!'

export const BLUNDER = 300
export const MISTAKE = 150
export const INACCURACY = 70
/** Scores are clamped to ±10 pawns: past that, more doesn't change the result. */
export const CAP = 1000
/** A forced mate counts for a little more than anything without one. */
export const MATE_WORTH = 700
/** Within this many hundredths of a pawn either way, the game is still in the balance. */
const BALANCED = 500

export const isMate = (score: number) => Math.abs(score) >= MATE - 1000

/** Clamped to ±10 pawns, with mates at the ends. Used for the average loss. */
export const clampScore = (score: number) => (isMate(score) ? Math.sign(score) * CAP : Math.max(-CAP, Math.min(CAP, score)))

/**
 * What a score is worth when judging a move. A pawn counts in full while the game is close (up to 4 pawns
 * either way); past that each extra pawn counts a third, and a forced mate is worth a bit more than 10 pawns.
 * So letting a mate slip while still a rook up is a mistake rather than a blunder, a mate missed when a queen
 * up is only an inaccuracy, and walking into mate from an even game is a blunder.
 */
export function worth(score: number): number {
  if (isMate(score)) return Math.sign(score) * MATE_WORTH
  const s = clampScore(score)
  const size = Math.abs(s)
  return Math.sign(s) * (size <= 400 ? size : 400 + (size - 400) / 3)
}

export const markFor = (loss: number): Mark | null =>
  loss >= BLUNDER ? '??' : loss >= MISTAKE ? '?' : loss >= INACCURACY ? '?!' : null

export interface MoveReview {
  /** Moves played, including this one. */
  ply: number
  color: Color
  san: string
  mark: Mark | null
  /** Why a move earned its '!'. */
  good: 'punish' | 'only' | null
  /** What the move cost, on the scale of `worth`. */
  loss: number
  /** Hundredths of a pawn lost, clamped. */
  cpLoss: number
  /** The engine's choice in the position before this move. */
  bestSan: string | null
  playedBest: boolean
  /** It was the only legal move. */
  forced: boolean
}

export interface SideSummary {
  marks: Record<Mark, number>
  /** Average centipawn loss: hundredths of a pawn given away per move, rounded. */
  averageLoss: number
  moves: number
}

export interface GameReview {
  moves: MoveReview[]
  /** The score for White in each position, from the start to the end. Mates are near ±MATE. */
  white: number[]
  summary: Record<Color, SideSummary>
}

const sameMove = (a: MoveRequest | null, b: MoveRequest) =>
  !!a && a.from === b.from && a.to === b.to && (a.promotion ?? '') === (b.promotion ?? '')

/** Taking back on the square where a piece was just taken: almost always obvious. */
const isRecapture = (history: MoveRecord[], k: number) =>
  k > 0 && !!history[k].captured && !!history[k - 1].captured && history[k].to === history[k - 1].to

/** What the move with this index cost its player: [on the scale of `worth`, in clamped hundredths]. */
function lossesAt(history: MoveRecord[], reports: PositionReport[], k: number): [number, number] {
  const before = reports[k].score
  const after = -reports[k + 1].score
  // The engine's own choice, or the only legal move, costs nothing, even if a deeper look later rates it differently.
  if (sameMove(reports[k].best, history[k]) || reports[k].legal === 1) return [0, 0]
  return [Math.max(0, worth(before) - worth(after)), Math.max(0, clampScore(before) - clampScore(after))]
}

/** Whether a move that matched the engine is a candidate for '!' (see goodReason), so the second-best score is worth finding. */
export function needsSecondLook(history: MoveRecord[], reports: PositionReport[], k: number): boolean {
  const report = reports[k]
  if (k >= history.length || report.legal < 2 || !sameMove(report.best, history[k]) || isRecapture(history, k)) return false
  const opponentSlipped = k > 0 && lossesAt(history, reports, k - 1)[0] >= MISTAKE
  return opponentSlipped || Math.abs(clampScore(report.score)) <= BALANCED
}

/**
 * '!' is kept for moves a coach would underline, so all of these must hold:
 * - It was the engine's first choice, and there was a real choice to make: not the only legal move,
 *   and not simply taking back a piece that was just taken.
 * - Every other move was clearly worse: the best of the rest would have cost at least a mistake's worth.
 * - And either the opponent had just slipped (their move was ? or ??) and this move makes them pay,
 *   or the game was still in the balance, so this was the one move that kept it from getting much worse.
 */
function goodReason(history: MoveRecord[], reports: PositionReport[], k: number, previous: Mark | null): MoveReview['good'] {
  const { score, second } = reports[k]
  if (second === null || !needsSecondLook(history, reports, k)) return null
  if (worth(score) - worth(second) < MISTAKE) return null
  if (previous === '?' || previous === '??') return 'punish'
  return Math.abs(clampScore(score)) <= BALANCED ? 'only' : null
}

/** Marks every move. `reports` has one entry per position, so one more than there are moves. */
export function reviewGame(history: MoveRecord[], reports: PositionReport[]): GameReview {
  const moves: MoveReview[] = []
  history.forEach((move, k) => {
    const [loss, cpLoss] = lossesAt(history, reports, k)
    const good = loss ? null : goodReason(history, reports, k, moves[k - 1]?.mark ?? null)
    moves.push({
      ply: k + 1,
      color: move.color,
      san: move.san,
      mark: good ? '!' : markFor(loss),
      good,
      loss,
      cpLoss,
      bestSan: reports[k].bestSan,
      playedBest: sameMove(reports[k].best, move),
      forced: reports[k].legal === 1,
    })
  })
  const summarise = (color: Color): SideSummary => {
    const own = moves.filter((m) => m.color === color)
    const marks: Record<Mark, number> = { '??': 0, '?': 0, '?!': 0, '!': 0 }
    for (const m of own) if (m.mark) marks[m.mark]++
    const total = own.reduce((sum, m) => sum + m.cpLoss, 0)
    return { marks, averageLoss: own.length ? Math.round(total / own.length) : 0, moves: own.length }
  }
  return {
    moves,
    // White moves first, so White is to move in the even positions.
    white: reports.map((r, i) => (i % 2 === 0 ? r.score : -r.score)),
    summary: { w: summarise('w'), b: summarise('b') },
  }
}

// ---------- the state of the review ----------

export type ReviewStatus =
  | { phase: 'idle' }
  | { phase: 'running'; done: number; total: number }
  | { phase: 'done'; review: GameReview }
  | { phase: 'failed'; message: string }

interface ReviewState {
  status: ReviewStatus
  /** Whether the review panel is shown in place of the opening's name. */
  open: boolean
  /** Reviews the game on screen, if it is over. */
  start(): void
  cancel(): void
  setOpen(open: boolean): void
}

/** Draws by rule leave the last position worth nothing to either side. A draw agreed or on time doesn't. */
const drawnByRule = (status: GameStatus) =>
  status.over && status.result === 'draw' && status.reason !== 'agreement' && status.reason !== 'timeout-vs-insufficient'

const keyOf = (history: MoveRecord[]) => history.map((m) => m.from + m.to + (m.promotion ?? '')).join(' ')

let job: Analysis | null = null
/** Counts reviews, so an old one finishing late is ignored. */
let runs = 0
/** The moves of the game reviewed (or being reviewed), or null when there is none. */
let reviewedKey: string | null = null

export const useReview = create<ReviewState>()((set, get) => ({
  status: { phase: 'idle' },
  open: false,

  start() {
    const { history, status } = useGame.getState()
    if (!status.over || !history.length || get().status.phase === 'running') return
    job?.cancel()
    const run = ++runs
    const mine = () => run === runs
    reviewedKey = keyOf(history)
    set({ status: { phase: 'running', done: 0, total: history.length + 1 }, open: true })
    job = analyseGame(history, {
      drawnAtEnd: drawnByRule(status),
      wantsSecond: (ply, reports) => needsSecondLook(history, reports, ply),
      onProgress: (done, total) => mine() && set({ status: { phase: 'running', done, total } }),
    })
    job.result.then(
      (reports) => {
        if (!mine() || !reports) return
        job = null
        set({ status: { phase: 'done', review: reviewGame(history, reports) } })
      },
      (error: unknown) => {
        if (!mine()) return
        job = null
        console.error(error)
        set({ status: { phase: 'failed', message: 'The engine stopped before the review was done.' } })
      },
    )
  },

  cancel() {
    runs++
    job?.cancel()
    job = null
    reviewedKey = null
    set({ status: { phase: 'idle' }, open: false })
  },

  setOpen: (open) => set({ open }),
}))

// A review belongs to one finished game. Once the moves change, the game goes on, or a new one starts, it is dropped.
useGame.subscribe((game, previous) => {
  if (reviewedKey === null || (game.history === previous.history && game.status === previous.status)) return
  if (!game.status.over || keyOf(game.history) !== reviewedKey) useReview.getState().cancel()
})
