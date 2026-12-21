// Your record: results against the computer and with friends, and the achievements you've unlocked.
// Kept in this browser's localStorage, like the game itself. Nothing here leaves the device.
import type { Level } from '../engine/levels'
import type { AchievementId } from './achievements'

export interface Tally {
  won: number
  drawn: number
  lost: number
}

export interface PlayerRecord {
  version: 1
  /** Your results against each level of the computer. */
  computer: Partial<Record<Level['id'], Tally>>
  /** Games between two people on this screen. */
  friend: { white: number; black: number; drawn: number }
  /** Wins in a row against the computer, at any level. A draw or a loss ends the run. */
  streak: number
  bestStreak: number
  /** Names of the openings played, for Well Read. */
  openings: string[]
  /** When each achievement was unlocked, in milliseconds since 1970. */
  achievements: Partial<Record<AchievementId, number>>
  /** Games already counted, newest last, so a game that is undone and finished again counts once. */
  counted: string[]
}

/** Enough to recognise any game that could still be undone and finished again. */
const COUNTED_KEPT = 200
const KEY = 'localized-chess/record'

export const emptyRecord = (): PlayerRecord => ({
  version: 1,
  computer: {},
  friend: { white: 0, black: 0, drawn: 0 },
  streak: 0,
  bestStreak: 0,
  openings: [],
  achievements: {},
  counted: [],
})

export const emptyTally = (): Tally => ({ won: 0, drawn: 0, lost: 0 })

export function loadRecord(): PlayerRecord {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<PlayerRecord> | null
    if (saved?.version !== 1) return emptyRecord()
    return { ...emptyRecord(), ...saved }
  } catch {
    return emptyRecord()
  }
}

export function saveRecord(record: PlayerRecord) {
  try {
    localStorage.setItem(KEY, JSON.stringify(record))
  } catch {
    // Storage full or blocked: the record still counts for this visit.
  }
}

export function gamesFinished(record: PlayerRecord): number {
  const vsComputer = Object.values(record.computer).reduce((n, t) => n + t.won + t.drawn + t.lost, 0)
  const { white, black, drawn } = record.friend
  return vsComputer + white + black + drawn
}

/** Marks a game as counted, forgetting the oldest once the list is long. */
export const markCounted = (record: PlayerRecord, id: string): string[] => [...record.counted, id].slice(-COUNTED_KEPT)
