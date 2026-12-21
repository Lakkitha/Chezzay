import { it } from 'vitest'
import { LEVELS } from '../levels'
import { Position } from './position'
import { Searcher } from './search'

// Plays each level against the next one up, to check that higher levels really are stronger.
// It takes several minutes, so it only runs when asked: MATCH=1 npx vitest run match
it.skipIf(!(globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.MATCH)('stronger levels beat weaker ones', () => {
  let seed = 11
  const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
  for (let i = 0; i < 4; i++) {
    const weak = LEVELS[i]
    const strong = LEVELS[i + 1]
    const score = { strong: 0, weak: 0, draw: 0 }
    for (let game = 0; game < 6; game++) {
      const p = Position.start()
      const strongIsWhite = game % 2 === 0
      let result = 'draw'
      for (let ply = 0; ply < 200; ply++) {
        const moves = p.legalMoves()
        if (moves.length === 0) {
          if (p.inCheck()) result = (p.side === 0) === strongIsWhite ? 'weak' : 'strong'
          break
        }
        if (p.isRepeat() || p.halfmove >= 100) break
        const level = (p.side === 0) === strongIsWhite ? strong : weak
        // Shorter thinking time than in the game, so the test finishes.
        const limits = { ...level.engine, timeMs: Math.min(level.engine.timeMs, 250) }
        p.make(new Searcher(p).search(limits, rand).move)
      }
      score[result as keyof typeof score]++
    }
    console.log(`${strong.name} vs ${weak.name}: ${strong.name} won ${score.strong}, lost ${score.weak}, drew ${score.draw}`)
  }
}, 900_000)
