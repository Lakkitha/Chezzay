// Saves the game in progress to the browser's localStorage, as the list of moves played.
import type { Color } from '../core/board'
import type { Ending } from '../core/gameStatus'
import type { MoveRequest } from '../core/rulesEngine'
import type { Level } from '../engine/levels'
import type { ClockState } from './clock'

export interface SavedGame {
  version: 1
  /** Tells games apart, so each result is counted once. Older saves have none. */
  id?: string
  bottom: Color
  moves: MoveRequest[]
  /** Kept so older versions of the app can still read the save. `ending` replaces it. */
  drawClaimed: boolean
  /** How the game ended, when the board alone doesn't show it: a draw claimed or agreed, a resignation, a flag fall. */
  ending?: Ending
  /** Games saved before this choice existed allowed undo. */
  undoAllowed?: boolean
  /** Only set for games against the computer. */
  computer?: { player: Color; level: Level['id'] }
  /** Only set for two-player games with a clock. */
  clock?: SavedClock
}

export interface SavedClock {
  now: ClockState
  /** The clock as it stood before each move, so undo can put the time back. */
  before: ClockState[]
}

/** Choices that carry over from one game to the next. */
export interface Settings {
  sound: boolean
  allowUndo: boolean
  /** The last chess clock chosen for two players, like "3+2", or null for none. */
  timeControl: string | null
}

const KEY = 'localized-chess/game'
const SETTINGS_KEY = 'localized-chess/settings'

function write(key: string, value: SavedGame | Settings) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage can be full or blocked. The game still plays, it just won't be there after a reload.
  }
}

export const saveGame = (game: SavedGame) => write(KEY, game)
export const saveSettings = (settings: Settings) => write(SETTINGS_KEY, settings)

export function loadSettings(): Settings {
  const defaults: Settings = { sound: true, allowUndo: false, timeControl: null }
  try {
    return { ...defaults, ...(JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') as Partial<Settings>) }
  } catch {
    return defaults
  }
}

export function loadGame(): SavedGame | null {
  try {
    const game = JSON.parse(localStorage.getItem(KEY) ?? 'null') as SavedGame | null
    return game?.version === 1 && Array.isArray(game.moves) ? game : null
  } catch {
    return null
  }
}
