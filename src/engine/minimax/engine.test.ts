import { describe, expect, it } from 'vitest'
import { Chess } from 'chess.js'
import { Position, fromUci, toUci } from './position'
import { Searcher } from './search'
import type { SearchLimits } from './search'

const KIWIPETE = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1'

describe('move generation matches the published perft totals', () => {
  it.each([
    ['start', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', [20, 400, 8902, 197281, 4865609]],
    ['castling, pins and en passant', KIWIPETE, [48, 2039, 97862, 4085603]],
    ['en passant pins', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [14, 191, 2812, 43238, 674624]],
    ['promotions and checks', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', [6, 264, 9467, 422333]],
    ['promotions', 'n1n5/PPPk4/8/8/8/8/4Kppp/5N1N b - - 0 1', [24, 496, 9483, 182838]],
    ['discovered checks', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', [44, 1486, 62379, 2103487]],
  ] as const)('%s', (_name, fen, totals) => {
    totals.forEach((n, i) => expect(Position.fromFen(fen).perft(i + 1)).toBe(n))
  }, 120_000)
})

describe('agrees with the rules engine', () => {
  it('on every move of 60 random games, and keeps its position key and scores in step', () => {
    let seed = 7
    const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
    for (let game = 0; game < 60; game++) {
      const chess = new Chess()
      const p = Position.start()
      for (let ply = 0; ply < 200 && !chess.isGameOver(); ply++) {
        const ours = p.legalMoves().map(toUci).sort()
        const theirs = chess.moves({ verbose: true }).map((m) => m.lan).sort()
        expect(ours).toEqual(theirs)
        expect(p.inCheck()).toBe(chess.inCheck())
        const kept = [p.hashLo, p.hashHi, p.mg, p.eg, p.phase, [...p.counts].join()]
        const fresh = Position.fromFen(chess.fen())
        expect([fresh.hashLo, fresh.hashHi, fresh.mg, fresh.eg, fresh.phase, [...fresh.counts].join()]).toEqual(kept)
        const pick = theirs[Math.floor(rand() * theirs.length)]
        chess.move(pick)
        p.make(fromUci(p, pick)!)
      }
    }
  }, 120_000)
})

describe('search', () => {
  const best = (fen: string, limits: Partial<SearchLimits> = {}) => {
    const p = Position.fromFen(fen)
    const result = new Searcher(p).search({ depth: 6, timeMs: 5000, noise: 0, ...limits })
    return { ...result, uci: toUci(result.move) }
  }

  it('finds mate in one', () => expect(best('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1').uci).toBe('d1d8'))
  it('finds mate in two', () =>
    expect(best('r1b1kb1r/pppp1ppp/5q2/4n3/3KP3/2N3PN/PPP4P/R1BQ1B1R b kq - 0 1').uci).toBe('f8c5'))
  it('takes a free queen', () => expect(best('4k3/8/8/3q4/8/8/3R4/4K3 w - - 0 1').uci).toBe('d2d5'))
  it('does not grab a defended pawn with its queen', () =>
    expect(best('4k3/2p5/3p4/8/8/8/3Q4/4K3 w - - 0 1').uci).not.toBe('d2d6'))
  it('avoids stalemating when winning', () =>
    expect(best('7k/8/6K1/8/8/8/8/5Q2 w - - 0 1', { depth: 4 }).uci).not.toBe('f1f7'))
  it('leaves the board exactly as it found it, even when stopped part way', () => {
    const p = Position.fromFen(KIWIPETE)
    const before = [p.hashLo, p.hashHi, p.depth, p.mg, p.eg, [...p.board].join()]
    new Searcher(p).search({ depth: 30, timeMs: 150, noise: 0 })
    expect([p.hashLo, p.hashHi, p.depth, p.mg, p.eg, [...p.board].join()]).toEqual(before)
  })
  it('searches quickly', () => {
    const r = best(KIWIPETE, { depth: 30, timeMs: 1000 })
    console.log(`kiwipete in 1s: depth ${r.depth}, ${r.nodes} positions`)
    expect(r.depth).toBeGreaterThanOrEqual(4)
  })
})
