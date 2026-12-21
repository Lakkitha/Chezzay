// The difficulty choices and the search limits behind them.
import type { SearchLimits } from './minimax/search'

export interface Level {
  id: 'beginner' | 'easy' | 'medium' | 'hard' | 'maximum'
  name: string
  blurb: string
  engine: SearchLimits
}

export const LEVELS: Level[] = [
  {
    id: 'beginner',
    name: 'Beginner',
    blurb: 'Looks one move ahead and often misjudges. Good while you learn the rules.',
    engine: { depth: 1, timeMs: 300, noise: 250 },
  },
  {
    id: 'easy',
    name: 'Easy',
    blurb: 'Sees simple threats and misses deeper ones.',
    engine: { depth: 2, timeMs: 500, noise: 80 },
  },
  {
    id: 'medium',
    name: 'Medium',
    blurb: 'Looks a few moves ahead and rarely leaves pieces hanging.',
    engine: { depth: 3, timeMs: 800, noise: 25 },
  },
  {
    id: 'hard',
    name: 'Hard',
    blurb: 'Thinks for about a second and punishes most mistakes.',
    engine: { depth: 30, timeMs: 1000, noise: 0 },
  },
  {
    id: 'maximum',
    name: 'Maximum',
    blurb: 'Thinks for up to three seconds a move. As strong as this engine gets.',
    engine: { depth: 30, timeMs: 3000, noise: 0 },
  },
]

export const findLevel = (id: unknown) => LEVELS.find((l) => l.id === id) ?? null
