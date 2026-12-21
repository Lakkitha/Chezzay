// Keeps your record and achievements up to date by watching the game and the review.
// Nothing in the game itself has to know about it.
import { create } from 'zustand'
import { playSounds } from '../audio/player'
import { soundLength } from '../audio/sounds'
import { findAchievement, gameUnlocks, isYours, moveUnlocks, reviewUnlocks, tallyGame } from './achievements'
import type { Achievement, AchievementId, FinishedGame } from './achievements'
import { useGame } from './gameStore'
import type { GameState } from './gameStore'
import { emptyRecord, loadRecord, saveRecord } from './record'
import type { PlayerRecord } from './record'
import { useReview } from './review'
import { getOpening } from './view'

export interface Unlocked {
  /** Tells notices apart, even for the same achievement after a reset. */
  key: number
  achievement: Achievement
}

interface ProgressState {
  record: PlayerRecord
  /** Achievements just unlocked, waiting to be shown, oldest first. */
  unlocked: Unlocked[]
  dismiss(key: number): void
  /** Wipes the record and every achievement. */
  reset(): void
}

let nextKey = 0

export const useProgress = create<ProgressState>()((set, get) => ({
  record: loadRecord(),
  unlocked: [],
  dismiss: (key) => set({ unlocked: get().unlocked.filter((u) => u.key !== key) }),
  reset() {
    const record = emptyRecord()
    saveRecord(record)
    set({ record, unlocked: [] })
  },
}))

function store(record: PlayerRecord) {
  saveRecord(record)
  useProgress.setState({ record })
}

/** Unlocks what isn't unlocked yet, shows a notice for each, and plays the jingle once after `afterMs`. */
function unlock(ids: AchievementId[], afterMs: number) {
  const { record, unlocked } = useProgress.getState()
  const fresh = [...new Set(ids)].filter((id) => !record.achievements[id])
  if (fresh.length === 0) return
  const at = Date.now()
  store({ ...record, achievements: { ...record.achievements, ...Object.fromEntries(fresh.map((id) => [id, at])) } })
  useProgress.setState({ unlocked: [...unlocked, ...fresh.map((id) => ({ key: ++nextKey, achievement: findAchievement(id) }))] })
  // Waits for the move's own sound to finish, so the two don't play over each other.
  if (useGame.getState().soundOn) setTimeout(() => playSounds(['achievement']), afterMs)
}

/** Time for a move sound, or a move and the end-of-game tune, to finish. */
const AFTER_MOVE_MS = 450
const AFTER_GAME_MS = Math.round(soundLength('win') * 1000) + 600

function onGameChange(game: GameState, before: GameState) {
  if (game.gameId !== before.gameId) return
  const ids: AchievementId[] = []

  // One new move, played live. Undo takes moves away and a new game starts empty, so neither lands here.
  const move = game.history.length === before.history.length + 1 ? game.history.at(-1) : undefined
  if (move && isYours(move.color, game.level, game.player)) ids.push(...moveUnlocks(move))

  const ended = game.status.over && !before.status.over
  if (ended && game.status.over) {
    const finished: FinishedGame = {
      history: game.history,
      status: game.status,
      level: game.level,
      player: game.player,
      opening: getOpening({ ...game, viewPly: null })?.name ?? null,
    }
    const known = useProgress.getState().record
    // A game counts once, the first time it ends: undoing a loss and winning instead changes neither the record
    // nor what the game unlocks.
    if (!known.counted.includes(game.gameId)) {
      const record = tallyGame(known, finished, game.gameId)
      store(record)
      ids.push(...gameUnlocks(finished, record))
    }
  }

  unlock(ids, ended ? AFTER_GAME_MS : AFTER_MOVE_MS)
}

useGame.subscribe(onGameChange)

useReview.subscribe((review, before) => {
  if (review.status.phase !== 'done' || before.status.phase === 'done') return
  const { level, player } = useGame.getState()
  unlock(reviewUnlocks(review.status.review, level ? [player] : ['w', 'b']), 0)
})
