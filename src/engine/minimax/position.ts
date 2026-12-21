// A fast board for the computer's search. The game itself still uses the rules engine;
// this copy exists because searching needs millions of moves made and taken back per second.
//
// The board is 10 x 12 squares with a border, so a piece stepping off the edge lands on OFF.
// a1 is square 21, h1 is 28, a8 is 91 and h8 is 98. Moving up one rank adds 10.

import { BISHOP, BLACK, EMPTY, KING, KNIGHT, OFF, PAWN, QUEEN, ROOK, WHITE, colorOf, typeOf } from './pieces'
import { EG_TABLE, MG_TABLE, PHASE_OF } from './tables'

export * from './pieces'

const KNIGHT_STEPS = [-21, -19, -12, -8, 8, 12, 19, 21]
const BISHOP_STEPS = [-11, -9, 9, 11]
const ROOK_STEPS = [-10, -1, 1, 10]
const KING_STEPS = [-11, -10, -9, -1, 1, 9, 10, 11]

// A move is one number: from, to, promotion piece type and special flags.
export const FLAG_EN_PASSANT = 1
export const FLAG_CASTLE = 2
export const FLAG_DOUBLE_PUSH = 4
const encode = (from: number, to: number, promotion = 0, flags = 0) => from | (to << 7) | (promotion << 14) | (flags << 17)
export const fromOf = (move: number) => move & 127
export const toOf = (move: number) => (move >> 7) & 127
export const promotionOf = (move: number) => (move >> 14) & 7
export const flagsOf = (move: number) => move >> 17

export const square = (file: number, rank: number) => 21 + file + rank * 10
export const fileOfSquare = (sq: number) => (sq % 10) - 1
export const rankOfSquare = (sq: number) => Math.floor(sq / 10) - 2

/** Which castling rights survive a move from or to each square. */
const CASTLE_KEEP = new Uint8Array(120).fill(15)
CASTLE_KEEP[21] = 15 & ~2 // a1
CASTLE_KEEP[25] = 15 & ~3 // e1
CASTLE_KEEP[28] = 15 & ~1 // h1
CASTLE_KEEP[91] = 15 & ~8 // a8
CASTLE_KEEP[95] = 15 & ~12 // e8
CASTLE_KEEP[98] = 15 & ~4 // h8

// Hash keys for spotting repeated positions, from a fixed seed so every run is identical.
let seed = 0x9e3779b9
const random32 = () => {
  seed ^= seed << 13
  seed ^= seed >>> 17
  seed ^= seed << 5
  return seed | 0
}
const keys = (n: number) => Int32Array.from({ length: n }, random32)
const PIECE_LO = keys(16 * 120)
const PIECE_HI = keys(16 * 120)
const CASTLE_LO = keys(16)
const CASTLE_HI = keys(16)
const EP_LO = keys(120)
const EP_HI = keys(120)
const SIDE_LO = random32()
const SIDE_HI = random32()

const MAX_HISTORY = 2048

export class Position {
  board = new Int8Array(120)
  side = WHITE
  /** Bits: 1 white short, 2 white long, 4 black short, 8 black long. */
  castle = 0
  /** The square a pawn can capture onto en passant, or 0. */
  ep = 0
  halfmove = 0
  kings = new Int32Array(2)
  /** Material and square scores for White, kept up to date as pieces move. */
  mg = 0
  eg = 0
  /** How much material is left: 24 at the start, 0 with only kings and pawns. */
  phase = 0
  /** How many of each piece (with colour) are on the board. */
  counts = new Int8Array(16)
  hashLo = 0
  hashHi = 0

  // Everything needed to take a move back, one entry per move made.
  private undoCaptured = new Int8Array(MAX_HISTORY)
  private undoCastle = new Int8Array(MAX_HISTORY)
  private undoEp = new Int8Array(MAX_HISTORY)
  private undoHalfmove = new Int16Array(MAX_HISTORY)
  /** The move made at each depth, 0 for a pass. */
  private undoMove = new Int32Array(MAX_HISTORY)
  /** Hashes of every position so far, for repetition. */
  hashesLo = new Int32Array(MAX_HISTORY)
  hashesHi = new Int32Array(MAX_HISTORY)
  depth = 0

  static fromFen(fen: string): Position {
    const p = new Position()
    const [placement, side, castle, ep, halfmove] = fen.split(' ')
    p.board.fill(OFF)
    for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) p.board[square(f, r)] = EMPTY
    placement.split('/').forEach((row, i) => {
      let f = 0
      for (const ch of row) {
        if (/\d/.test(ch)) f += Number(ch)
        else {
          const type = ' pnbrqk'.indexOf(ch.toLowerCase())
          const piece = type | (ch === ch.toLowerCase() ? 8 : 0)
          p.place(square(f, 7 - i), piece)
          if (type === KING) p.kings[colorOf(piece)] = square(f, 7 - i)
          f++
        }
      }
    })
    p.side = side === 'b' ? BLACK : WHITE
    p.castle = (castle.includes('K') ? 1 : 0) | (castle.includes('Q') ? 2 : 0) | (castle.includes('k') ? 4 : 0) | (castle.includes('q') ? 8 : 0)
    p.ep = ep && ep !== '-' ? square(ep.charCodeAt(0) - 97, Number(ep[1]) - 1) : 0
    p.halfmove = Number(halfmove ?? 0)
    p.computeHash()
    p.hashesLo[0] = p.hashLo
    p.hashesHi[0] = p.hashHi
    return p
  }

  static start() {
    return Position.fromFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')
  }

  computeHash() {
    let lo = 0
    let hi = 0
    for (let sq = 21; sq <= 98; sq++) {
      const piece = this.board[sq]
      if (piece !== EMPTY && piece !== OFF) {
        lo ^= PIECE_LO[piece * 120 + sq]
        hi ^= PIECE_HI[piece * 120 + sq]
      }
    }
    lo ^= CASTLE_LO[this.castle] ^ EP_LO[this.ep]
    hi ^= CASTLE_HI[this.castle] ^ EP_HI[this.ep]
    if (this.side === BLACK) {
      lo ^= SIDE_LO
      hi ^= SIDE_HI
    }
    this.hashLo = lo
    this.hashHi = hi
  }

  isAttacked(sq: number, by: number): boolean {
    const b = this.board
    const tag = by << 3
    if (by === WHITE) {
      if (b[sq - 9] === PAWN || b[sq - 11] === PAWN) return true
    } else if (b[sq + 9] === (PAWN | 8) || b[sq + 11] === (PAWN | 8)) return true
    for (const d of KNIGHT_STEPS) if (b[sq + d] === (KNIGHT | tag)) return true
    for (const d of KING_STEPS) if (b[sq + d] === (KING | tag)) return true
    for (const d of BISHOP_STEPS) {
      let t = sq + d
      while (b[t] === EMPTY) t += d
      if (b[t] === (BISHOP | tag) || b[t] === (QUEEN | tag)) return true
    }
    for (const d of ROOK_STEPS) {
      let t = sq + d
      while (b[t] === EMPTY) t += d
      if (b[t] === (ROOK | tag) || b[t] === (QUEEN | tag)) return true
    }
    return false
  }

  inCheck(side = this.side) {
    return this.isAttacked(this.kings[side], side ^ 1)
  }

  /**
   * Writes moves into `out` from `start` and returns the new end. The moves follow the pieces' rules
   * but may leave the king in check: `make` reports those.
   */
  generate(out: Int32Array, start: number, capturesOnly = false): number {
    const b = this.board
    const us = this.side
    const them = us ^ 1
    let n = start
    const push = (from: number, to: number, promotion = 0, flags = 0) => {
      out[n++] = encode(from, to, promotion, flags)
    }
    const pushPawn = (from: number, to: number, flags = 0) => {
      const r = rankOfSquare(to)
      if (r === 7 || r === 0) {
        push(from, to, QUEEN, flags)
        push(from, to, KNIGHT, flags)
        push(from, to, ROOK, flags)
        push(from, to, BISHOP, flags)
      } else push(from, to, 0, flags)
    }
    const enemy = (piece: number) => piece !== EMPTY && piece !== OFF && colorOf(piece) === them

    for (let from = 21; from <= 98; from++) {
      const piece = b[from]
      if (piece === EMPTY || piece === OFF || colorOf(piece) !== us) continue
      const type = typeOf(piece)

      if (type === PAWN) {
        const up = us === WHITE ? 10 : -10
        const one = from + up
        const lastRank = us === WHITE ? 7 : 0
        if (b[one] === EMPTY && (!capturesOnly || rankOfSquare(one) === lastRank)) {
          pushPawn(from, one)
          const startRank = us === WHITE ? 1 : 6
          if (!capturesOnly && rankOfSquare(from) === startRank && b[one + up] === EMPTY) {
            push(from, one + up, 0, FLAG_DOUBLE_PUSH)
          }
        }
        for (const side of [up - 1, up + 1]) {
          const to = from + side
          if (enemy(b[to])) pushPawn(from, to)
          else if (to === this.ep && this.ep !== 0) push(from, to, 0, FLAG_EN_PASSANT)
        }
        continue
      }

      const steps = type === KNIGHT ? KNIGHT_STEPS : type === BISHOP ? BISHOP_STEPS : type === ROOK ? ROOK_STEPS : KING_STEPS
      const slides = type === BISHOP || type === ROOK || type === QUEEN
      for (const d of steps) {
        let to = from + d
        while (true) {
          const target = b[to]
          if (target === OFF) break
          if (target === EMPTY) {
            if (!capturesOnly) push(from, to)
          } else {
            if (colorOf(target) === them) push(from, to)
            break
          }
          if (!slides) break
          to += d
        }
      }

      if (type === KING && !capturesOnly) {
        // Castling: the squares between must be empty and the king may not start in, pass or land on an attacked square.
        const home = us === WHITE ? 25 : 95
        const short = us === WHITE ? 1 : 4
        const long = us === WHITE ? 2 : 8
        if (from === home && this.castle & (short | long) && !this.isAttacked(home, them)) {
          if (this.castle & short && b[home + 1] === EMPTY && b[home + 2] === EMPTY &&
            !this.isAttacked(home + 1, them) && !this.isAttacked(home + 2, them)) {
            push(home, home + 2, 0, FLAG_CASTLE)
          }
          if (this.castle & long && b[home - 1] === EMPTY && b[home - 2] === EMPTY && b[home - 3] === EMPTY &&
            !this.isAttacked(home - 1, them) && !this.isAttacked(home - 2, them)) {
            push(home, home - 2, 0, FLAG_CASTLE)
          }
        }
      }
    }
    return n
  }

  /** Sets a square and keeps the scores and counts in step. */
  private place(sq: number, piece: number) {
    const old = this.board[sq]
    if (old !== EMPTY) {
      this.mg -= MG_TABLE[old * 120 + sq]
      this.eg -= EG_TABLE[old * 120 + sq]
      this.phase -= PHASE_OF[old]
      this.counts[old]--
    }
    this.board[sq] = piece
    if (piece !== EMPTY) {
      this.mg += MG_TABLE[piece * 120 + sq]
      this.eg += EG_TABLE[piece * 120 + sq]
      this.phase += PHASE_OF[piece]
      this.counts[piece]++
    }
  }

  /** Sets a square and updates the position key too. */
  private put(sq: number, piece: number) {
    const old = this.board[sq]
    if (old !== EMPTY) {
      this.hashLo ^= PIECE_LO[old * 120 + sq]
      this.hashHi ^= PIECE_HI[old * 120 + sq]
    }
    if (piece !== EMPTY) {
      this.hashLo ^= PIECE_LO[piece * 120 + sq]
      this.hashHi ^= PIECE_HI[piece * 120 + sq]
    }
    this.place(sq, piece)
  }

  /** Plays a move. Returns false, with the move already taken back, if it left the mover's king in check. */
  make(move: number): boolean {
    const from = fromOf(move)
    const to = toOf(move)
    const flags = flagsOf(move)
    const promotion = promotionOf(move)
    const us = this.side
    const piece = this.board[from]
    const d = this.depth

    this.undoMove[d] = move
    this.undoCaptured[d] = this.board[to]
    this.undoCastle[d] = this.castle
    this.undoEp[d] = this.ep
    this.undoHalfmove[d] = this.halfmove

    this.hashLo ^= CASTLE_LO[this.castle] ^ EP_LO[this.ep]
    this.hashHi ^= CASTLE_HI[this.castle] ^ EP_HI[this.ep]

    this.halfmove = typeOf(piece) === PAWN || this.board[to] !== EMPTY ? 0 : this.halfmove + 1
    if (flags & FLAG_EN_PASSANT) {
      const victim = to + (us === WHITE ? -10 : 10)
      this.undoCaptured[d] = this.board[victim]
      this.put(victim, EMPTY)
    }
    this.put(from, EMPTY)
    this.put(to, promotion ? promotion | (us << 3) : piece)
    if (flags & FLAG_CASTLE) {
      const short = to > from
      this.put(short ? from + 3 : from - 4, EMPTY)
      this.put(short ? from + 1 : from - 1, ROOK | (us << 3))
    }
    if (typeOf(piece) === KING) this.kings[us] = to

    this.castle &= CASTLE_KEEP[from] & CASTLE_KEEP[to]
    // Only record the en passant square when a pawn can actually take there, so equal positions look equal.
    const enemyPawn = PAWN | ((us ^ 1) << 3)
    this.ep = flags & FLAG_DOUBLE_PUSH && (this.board[to - 1] === enemyPawn || this.board[to + 1] === enemyPawn) ? (from + to) >> 1 : 0
    this.side = us ^ 1
    this.hashLo ^= CASTLE_LO[this.castle] ^ EP_LO[this.ep] ^ SIDE_LO
    this.hashHi ^= CASTLE_HI[this.castle] ^ EP_HI[this.ep] ^ SIDE_HI

    this.depth = d + 1
    this.hashesLo[d + 1] = this.hashLo
    this.hashesHi[d + 1] = this.hashHi

    if (this.isAttacked(this.kings[us], us ^ 1)) {
      this.unmake(move)
      return false
    }
    if (this.ep) this.dropEpIfUnplayable(to)
    return true
  }

  /** Clears the en passant square when every pawn that could take there is pinned. Rare, so it can be slow. */
  private dropEpIfUnplayable(pushedTo: number) {
    const ep = this.ep
    const theirPawn = PAWN | (this.side << 3)
    for (const sq of [pushedTo - 1, pushedTo + 1]) {
      if (this.board[sq] !== theirPawn) continue
      const capture = encode(sq, ep, 0, FLAG_EN_PASSANT)
      if (this.make(capture)) {
        this.unmake(capture)
        return
      }
    }
    this.ep = 0
    this.hashLo ^= EP_LO[ep] ^ EP_LO[0]
    this.hashHi ^= EP_HI[ep] ^ EP_HI[0]
    this.hashesLo[this.depth] = this.hashLo
    this.hashesHi[this.depth] = this.hashHi
  }

  unmake(move: number) {
    const d = --this.depth
    const from = fromOf(move)
    const to = toOf(move)
    const flags = flagsOf(move)
    const us = this.side ^ 1
    const moved = promotionOf(move) ? PAWN | (us << 3) : this.board[to]
    const captured = this.undoCaptured[d]

    this.place(to, EMPTY)
    this.place(from, moved)
    if (flags & FLAG_EN_PASSANT) this.place(to + (us === WHITE ? -10 : 10), captured)
    else this.place(to, captured)
    if (flags & FLAG_CASTLE) {
      const short = to > from
      this.place(short ? from + 1 : from - 1, EMPTY)
      this.place(short ? from + 3 : from - 4, ROOK | (us << 3))
    }
    if (typeOf(moved) === KING) this.kings[us] = from

    this.side = us
    this.castle = this.undoCastle[d]
    this.ep = this.undoEp[d]
    this.halfmove = this.undoHalfmove[d]
    this.hashLo = this.hashesLo[d]
    this.hashHi = this.hashesHi[d]
  }

  /** Passes the turn without moving, used by the search to test whether a position is overwhelming. */
  makeNull() {
    const d = this.depth
    this.undoMove[d] = 0
    this.undoEp[d] = this.ep
    this.undoHalfmove[d] = this.halfmove
    this.hashLo ^= EP_LO[this.ep] ^ EP_LO[0] ^ SIDE_LO
    this.hashHi ^= EP_HI[this.ep] ^ EP_HI[0] ^ SIDE_HI
    this.ep = 0
    this.halfmove = 0
    this.side ^= 1
    this.depth = d + 1
    this.hashesLo[d + 1] = this.hashLo
    this.hashesHi[d + 1] = this.hashHi
  }

  unmakeNull() {
    const d = --this.depth
    this.side ^= 1
    this.ep = this.undoEp[d]
    this.halfmove = this.undoHalfmove[d]
    this.hashLo = this.hashesLo[d]
    this.hashHi = this.hashesHi[d]
  }

  /** Takes back moves until only `depth` remain, for when a search is stopped part way. */
  rewind(depth: number) {
    while (this.depth > depth) {
      const move = this.undoMove[this.depth - 1]
      if (move) this.unmake(move)
      else this.unmakeNull()
    }
  }

  /** True if this position already happened since the last capture or pawn move. */
  isRepeat(): boolean {
    const d = this.depth
    for (let i = d - 2; i >= Math.max(0, d - this.halfmove); i -= 2) {
      if (this.hashesLo[i] === this.hashLo && this.hashesHi[i] === this.hashHi) return true
    }
    return false
  }

  /** All fully legal moves. Slow; for the root of the search and for tests. */
  legalMoves(): number[] {
    const buf = new Int32Array(256)
    const n = this.generate(buf, 0)
    const out: number[] = []
    for (let i = 0; i < n; i++) {
      if (this.make(buf[i])) {
        this.unmake(buf[i])
        out.push(buf[i])
      }
    }
    return out
  }

  perft(depth: number): number {
    if (depth === 0) return 1
    const buf = new Int32Array(256)
    const n = this.generate(buf, 0)
    let total = 0
    for (let i = 0; i < n; i++) {
      if (!this.make(buf[i])) continue
      total += this.perft(depth - 1)
      this.unmake(buf[i])
    }
    return total
  }
}

const name = (sq: number) => 'abcdefgh'[fileOfSquare(sq)] + (rankOfSquare(sq) + 1)

/** For example e2e4, or e7e8q for a promotion. */
export const toUci = (move: number) =>
  name(fromOf(move)) + name(toOf(move)) + (promotionOf(move) ? ' pnbrqk'[promotionOf(move)] : '')

export function fromUci(position: Position, uci: string): number | null {
  return position.legalMoves().find((m) => toUci(m) === uci) ?? null
}
