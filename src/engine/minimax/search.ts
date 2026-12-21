// Minimax search with alpha-beta pruning: look ahead, assume both sides play their best,
// and skip lines that cannot change the answer.
import { ORDER_VALUE, evaluate } from './evaluate'
import { EMPTY, FLAG_EN_PASSANT, PAWN, Position, flagsOf, fromOf, promotionOf, toOf, typeOf } from './position'

export interface SearchLimits {
  /** How many moves ahead to look, counting both sides. */
  depth: number
  /** Stop after this long and play the best move found so far. */
  timeMs: number
  /** Up to this many hundredths of a pawn are added to each first move's score, to make weaker levels err. */
  noise: number
}

export interface SearchResult {
  move: number
  /** Hundredths of a pawn, from the mover's side. */
  score: number
  depth: number
  nodes: number
}

const INFINITE = 1_000_000
const MATE = 100_000
const MAX_PLY = 64

// Remembered results, so a position reached twice is only searched once.
const TT_BITS = 19
const TT_SIZE = 1 << TT_BITS
const ttLock = new Int32Array(TT_SIZE)
const ttMove = new Int32Array(TT_SIZE)
const ttScore = new Int32Array(TT_SIZE)
const ttDepth = new Int8Array(TT_SIZE)
/** 0 empty, 1 exact, 2 at least, 3 at most. */
const ttBound = new Int8Array(TT_SIZE)

class TimeUp extends Error {}

export class Searcher {
  private moves = Array.from({ length: MAX_PLY + 8 }, () => new Int32Array(256))
  private scores = Array.from({ length: MAX_PLY + 8 }, () => new Int32Array(256))
  private killers = new Int32Array((MAX_PLY + 8) * 2)
  private history = new Int32Array(16 * 120)
  private nodes = 0
  private deadline = 0
  private p: Position

  constructor(p: Position) {
    this.p = p
  }

  /** Picks a move. `random` gives numbers from 0 up to 1, for the noise. */
  search(limits: SearchLimits, random: () => number = Math.random): SearchResult {
    const p = this.p
    this.nodes = 0
    this.deadline = Date.now() + limits.timeMs
    this.killers.fill(0)
    this.history.fill(0)

    const rootDepth = p.depth
    const rootMoves = p.legalMoves()
    if (rootMoves.length === 0) throw new Error('No legal moves')
    const noise = rootMoves.map(() => Math.round((random() * 2 - 1) * limits.noise))
    let best: SearchResult = { move: rootMoves[0], score: 0, depth: 0, nodes: 0 }
    if (rootMoves.length === 1) return best

    // Iterative deepening: search 1 move ahead, then 2, and so on, keeping the last finished answer.
    for (let depth = 1; depth <= limits.depth; depth++) {
      try {
        const scores: number[] = []
        let bestSoFar = -INFINITE
        for (let i = 0; i < rootMoves.length; i++) {
          p.make(rootMoves[i])
          let score: number
          // With noise every move needs a true score. Without it, a move only has to be shown to lose to the best so far.
          if (limits.noise || i === 0) score = -this.negamax(depth - 1, -INFINITE, INFINITE, 1)
          else {
            score = -this.negamax(depth - 1, -bestSoFar - 1, -bestSoFar, 1)
            if (score > bestSoFar) score = -this.negamax(depth - 1, -INFINITE, INFINITE, 1)
          }
          p.unmake(rootMoves[i])
          scores.push(score)
          if (score > bestSoFar) bestSoFar = score
        }
        let pick = 0
        for (let i = 1; i < rootMoves.length; i++) {
          if (scores[i] + noise[i] > scores[pick] + noise[pick]) pick = i
        }
        best = { move: rootMoves[pick], score: scores[pick], depth, nodes: this.nodes }
        // Search the best move first next time, which makes the next round faster.
        rootMoves.unshift(...rootMoves.splice(pick, 1))
        noise.unshift(...noise.splice(pick, 1))
        if (Math.abs(scores[pick]) > MATE - MAX_PLY) break
      } catch (error) {
        if (error instanceof TimeUp) {
          p.rewind(rootDepth)
          break
        }
        throw error
      }
    }
    return { ...best, nodes: this.nodes }
  }

  private negamax(depth: number, alpha: number, beta: number, ply: number): number {
    const p = this.p
    if (p.isRepeat() || p.halfmove >= 100) return 0
    const inCheck = p.inCheck()
    if (inCheck) depth++ // never stop looking in the middle of a check
    if (depth <= 0) return this.quiesce(alpha, beta, ply)
    if (ply >= MAX_PLY) return evaluate(p)
    this.tick()

    // Have we been here before?
    const slot = p.hashLo & (TT_SIZE - 1)
    let hashMove = 0
    if (ttLock[slot] === p.hashHi && ttBound[slot]) {
      hashMove = ttMove[slot]
      if (ttDepth[slot] >= depth) {
        const score = fromTable(ttScore[slot], ply)
        const bound = ttBound[slot]
        if (bound === 1 || (bound === 2 && score >= beta) || (bound === 3 && score <= alpha)) return score
      }
    }

    // Null move: if passing still leaves us winning, a real move surely does too.
    if (!inCheck && depth >= 3 && beta - alpha === 1 && this.hasPieces()) {
      p.makeNull()
      const score = -this.negamax(depth - 3, -beta, -beta + 1, ply + 1)
      p.unmakeNull()
      if (score >= beta) return beta
    }

    const moves = this.moves[ply]
    const scores = this.scores[ply]
    const n = p.generate(moves, 0)
    this.order(moves, scores, n, hashMove, ply)

    const startAlpha = alpha
    let bestScore = -INFINITE
    let bestMove = 0
    let legal = 0
    for (let i = 0; i < n; i++) {
      const move = pickNext(moves, scores, i, n)
      if (!p.make(move)) continue
      legal++
      let score: number
      if (legal === 1) score = -this.negamax(depth - 1, -beta, -alpha, ply + 1)
      else {
        // Expect later moves to be worse: check that cheaply, and search properly only if wrong.
        score = -this.negamax(depth - 1, -alpha - 1, -alpha, ply + 1)
        if (score > alpha && score < beta) score = -this.negamax(depth - 1, -beta, -alpha, ply + 1)
      }
      p.unmake(move)

      if (score > bestScore) {
        bestScore = score
        bestMove = move
      }
      if (score > alpha) alpha = score
      if (alpha >= beta) {
        if (!this.isCapture(move)) {
          const k = ply * 2
          if (this.killers[k] !== move) {
            this.killers[k + 1] = this.killers[k]
            this.killers[k] = move
          }
          this.history[p.board[fromOf(move)] * 120 + toOf(move)] += depth * depth
        }
        break
      }
    }

    if (legal === 0) return inCheck ? -MATE + ply : 0

    ttLock[slot] = p.hashHi
    ttMove[slot] = bestMove
    ttScore[slot] = toTable(bestScore, ply)
    ttDepth[slot] = depth
    ttBound[slot] = bestScore >= beta ? 2 : bestScore <= startAlpha ? 3 : 1
    return bestScore
  }

  /** Keeps playing captures until the position is quiet, so a hanging piece is never missed at the horizon. */
  private quiesce(alpha: number, beta: number, ply: number): number {
    this.tick()
    const standPat = evaluate(this.p)
    if (standPat >= beta || ply >= MAX_PLY) return standPat
    if (standPat > alpha) alpha = standPat

    const moves = this.moves[ply]
    const scores = this.scores[ply]
    const n = this.p.generate(moves, 0, true)
    this.order(moves, scores, n, 0, ply)
    for (let i = 0; i < n; i++) {
      const move = pickNext(moves, scores, i, n)
      if (!this.p.make(move)) continue
      const score = -this.quiesce(-beta, -alpha, ply + 1)
      this.p.unmake(move)
      if (score >= beta) return score
      if (score > alpha) alpha = score
    }
    return alpha
  }

  /** Remembered best move first, then captures of big pieces by small ones, then moves that worked before. */
  private order(moves: Int32Array, scores: Int32Array, n: number, hashMove: number, ply: number) {
    const b = this.p.board
    for (let i = 0; i < n; i++) {
      const m = moves[i]
      const victim = flagsOf(m) & FLAG_EN_PASSANT ? PAWN : typeOf(b[toOf(m)])
      const attacker = typeOf(b[fromOf(m)])
      if (m === hashMove) scores[i] = 10_000_000
      else if (victim || promotionOf(m)) {
        scores[i] = 1_000_000 + ORDER_VALUE[victim] * 100 + ORDER_VALUE[promotionOf(m)] * 50 - ORDER_VALUE[attacker]
      } else if (m === this.killers[ply * 2]) scores[i] = 900_000
      else if (m === this.killers[ply * 2 + 1]) scores[i] = 800_000
      else scores[i] = Math.min(this.history[b[fromOf(m)] * 120 + toOf(m)], 700_000)
    }
  }

  private isCapture(move: number) {
    return this.p.board[toOf(move)] !== EMPTY || (flagsOf(move) & FLAG_EN_PASSANT) !== 0 || promotionOf(move) !== 0
  }

  /** Passing is only safe to try when the side to move has more than king and pawns. */
  private hasPieces() {
    const c = this.p.counts
    const tag = this.p.side << 3
    return c[2 | tag] + c[3 | tag] + c[4 | tag] + c[5 | tag] > 0
  }

  private tick() {
    if ((++this.nodes & 2047) === 0 && Date.now() > this.deadline) throw new TimeUp()
  }
}

/** Takes the highest-scored move left and swaps it into place. */
function pickNext(moves: Int32Array, scores: Int32Array, i: number, n: number): number {
  let best = i
  for (let j = i + 1; j < n; j++) if (scores[j] > scores[best]) best = j
  if (best !== i) {
    const m = moves[i]
    moves[i] = moves[best]
    moves[best] = m
    const s = scores[i]
    scores[i] = scores[best]
    scores[best] = s
  }
  return moves[i]
}

// Mate scores count moves from the root, so they are stored relative to the position itself.
const toTable = (score: number, ply: number) => (score > MATE - MAX_PLY ? score + ply : score < -MATE + MAX_PLY ? score - ply : score)
const fromTable = (score: number, ply: number) => (score > MATE - MAX_PLY ? score - ply : score < -MATE + MAX_PLY ? score + ply : score)
