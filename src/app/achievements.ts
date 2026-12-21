// The achievements, and the rules that unlock them. Pure functions: the progress store calls them.
import { trackPieces } from '../core/board'
import type { Color, MoveRecord, PieceType } from '../core/board'
import type { GameStatus } from '../core/gameStatus'
import { PIECE_VALUES } from '../core/material'
import type { Level } from '../engine/levels'
import { emptyTally, gamesFinished, markCounted } from './record'
import type { PlayerRecord } from './record'
import type { GameReview } from './review'

export type AchievementId =
  | 'en-passant'
  | 'knight-promotion'
  | 'long-castle'
  | 'queen-hunter'
  | 'beat-beginner'
  | 'beat-easy'
  | 'beat-medium'
  | 'beat-hard'
  | 'beat-maximum'
  | 'checkmate'
  | 'knight-mate'
  | 'quick-mate'
  | 'comeback'
  | 'stalemate'
  | 'marathon'
  | 'flag'
  | 'well-read'
  | 'regular'
  | 'clean-sheet'
  | 'found-it'

export interface Achievement {
  id: AchievementId
  name: string
  /** How to earn it. Shown before and after, so there are no secrets to look up. */
  how: string
  /** The piece on its badge. */
  icon: [Color, PieceType]
  /** For the ones that build up over many games: how far along you are, and the goal. */
  progress?: (record: PlayerRecord) => [number, number]
}

const OPENINGS_GOAL = 10
const GAMES_GOAL = 10
/** Mate in this many of your own moves or fewer. */
const QUICK_MATE_MOVES = 15
/** Behind by this much material after one of your own moves. */
const COMEBACK_DEFICIT = 5
/** Long enough for the review's marks to mean something. */
const CLEAN_SHEET_MOVES = 20
const MARATHON_PLY = 120

export const ACHIEVEMENTS: Achievement[] = [
  { id: 'en-passant', name: 'Passing Through', how: 'Capture a pawn en passant.', icon: ['b', 'p'] },
  { id: 'knight-promotion', name: 'Leap of Faith', how: 'Promote a pawn to a knight.', icon: ['w', 'n'] },
  { id: 'long-castle', name: 'The Long Way Round', how: 'Castle queenside.', icon: ['w', 'r'] },
  { id: 'queen-hunter', name: 'Queen Hunter', how: 'Capture a queen.', icon: ['b', 'q'] },
  { id: 'beat-beginner', name: 'First Steps', how: 'Beat the computer on Beginner.', icon: ['w', 'p'] },
  { id: 'beat-easy', name: 'Getting the Hang of It', how: 'Beat the computer on Easy.', icon: ['w', 'n'] },
  { id: 'beat-medium', name: 'Club Player', how: 'Beat the computer on Medium.', icon: ['w', 'b'] },
  { id: 'beat-hard', name: 'Tournament Ready', how: 'Beat the computer on Hard.', icon: ['w', 'r'] },
  { id: 'beat-maximum', name: 'Beat the Machine', how: 'Beat the computer on Maximum.', icon: ['w', 'q'] },
  { id: 'checkmate', name: 'Checkmate!', how: 'Win a game by checkmate.', icon: ['b', 'k'] },
  { id: 'knight-mate', name: 'Horse Play', how: 'Deliver checkmate with a knight.', icon: ['b', 'n'] },
  { id: 'quick-mate', name: 'Lightning Strike', how: `Checkmate within ${QUICK_MATE_MOVES} of your moves.`, icon: ['w', 'b'] },
  { id: 'comeback', name: 'Comeback', how: `Win after being ${COMEBACK_DEFICIT} or more points of material behind.`, icon: ['w', 'k'] },
  { id: 'stalemate', name: 'Nowhere to Go', how: 'Finish a game in stalemate.', icon: ['b', 'k'] },
  { id: 'marathon', name: 'Marathon', how: `Play a game to move ${MARATHON_PLY / 2}.`, icon: ['b', 'r'] },
  { id: 'flag', name: 'Beat the Clock', how: 'Win a game on time.', icon: ['w', 'q'] },
  {
    id: 'well-read',
    name: 'Well Read',
    how: `Play ${OPENINGS_GOAL} different named openings.`,
    icon: ['b', 'b'],
    progress: (r) => [Math.min(r.openings.length, OPENINGS_GOAL), OPENINGS_GOAL],
  },
  {
    id: 'regular',
    name: 'Regular',
    how: `Finish ${GAMES_GOAL} games.`,
    icon: ['b', 'p'],
    progress: (r) => [Math.min(gamesFinished(r), GAMES_GOAL), GAMES_GOAL],
  },
  {
    id: 'clean-sheet',
    name: 'Clean Sheet',
    how: `Review a game of ${CLEAN_SHEET_MOVES}+ moves where none of yours is a mistake or a blunder.`,
    icon: ['w', 'k'],
  },
  { id: 'found-it', name: 'Found It!', how: 'Play a move the review marks with a !', icon: ['w', 'n'] },
]

export const findAchievement = (id: AchievementId) => ACHIEVEMENTS.find((a) => a.id === id)!

/** Who counts as "you": against the computer, your side; with a friend on one screen, either side. */
export const isYours = (color: Color, level: Level | null, player: Color) => !level || color === player

/** Achievements for a single move as it is played. */
export function moveUnlocks(move: MoveRecord): AchievementId[] {
  const out: AchievementId[] = []
  if (move.isEnPassant) out.push('en-passant')
  if (move.promotion === 'n') out.push('knight-promotion')
  if (move.isCastle && move.to[0] === 'c') out.push('long-castle')
  if (move.captured === 'q') out.push('queen-hunter')
  return out
}

export interface FinishedGame {
  history: MoveRecord[]
  status: Extract<GameStatus, { over: true }>
  level: Level | null
  player: Color
  /** The last named opening the game reached, if any. */
  opening: string | null
}

/** The winning side, or null for a draw. */
const winnerOf = (status: FinishedGame['status']) => (status.result === 'draw' ? null : status.winner)

/** True if, right after one of this side's own moves, it was behind by `deficit` or more. */
export function wasBehind(history: MoveRecord[], color: Color, deficit: number): boolean {
  // Checked after your own moves only, so being halfway through a trade doesn't count.
  for (let ply = 1; ply <= history.length; ply++) {
    if (history[ply - 1].color !== color) continue
    const balance = trackPieces(history.slice(0, ply)).reduce((sum, p) => sum + (p.color === color ? 1 : -1) * PIECE_VALUES[p.type], 0)
    if (balance <= -deficit) return true
  }
  return false
}

/** Adds a finished game to the record. A game already counted leaves the record as it was. */
export function tallyGame(record: PlayerRecord, game: FinishedGame, id: string): PlayerRecord {
  if (record.counted.includes(id)) return record
  const winner = winnerOf(game.status)
  const next: PlayerRecord = { ...record, counted: markCounted(record, id) }
  if (game.level) {
    const tally = { ...(record.computer[game.level.id] ?? emptyTally()) }
    if (winner === null) tally.drawn++
    else if (winner === game.player) tally.won++
    else tally.lost++
    next.computer = { ...record.computer, [game.level.id]: tally }
    next.streak = winner === game.player ? record.streak + 1 : 0
    next.bestStreak = Math.max(record.bestStreak, next.streak)
  } else {
    const friend = { ...record.friend }
    if (winner === 'w') friend.white++
    else if (winner === 'b') friend.black++
    else friend.drawn++
    next.friend = friend
  }
  if (game.opening && !record.openings.includes(game.opening)) next.openings = [...record.openings, game.opening]
  return next
}

/** Achievements for a game that has just ended. `record` already includes this game. */
export function gameUnlocks(game: FinishedGame, record: PlayerRecord): AchievementId[] {
  const { history, status, level, player } = game
  const out: AchievementId[] = []
  const winner = winnerOf(status)
  const youWon = winner !== null && isYours(winner, level, player)

  if (youWon && level) out.push(`beat-${level.id}`)
  if (youWon && status.result === 'checkmate') {
    out.push('checkmate')
    if (history.at(-1)?.piece === 'n') out.push('knight-mate')
    if (history.filter((m) => m.color === winner).length <= QUICK_MATE_MOVES) out.push('quick-mate')
  }
  if (youWon && status.result === 'timeout') out.push('flag')
  if (youWon && wasBehind(history, winner, COMEBACK_DEFICIT)) out.push('comeback')
  if (status.result === 'draw' && status.reason === 'stalemate') out.push('stalemate')
  if (history.length >= MARATHON_PLY) out.push('marathon')
  if (record.openings.length >= OPENINGS_GOAL) out.push('well-read')
  if (gamesFinished(record) >= GAMES_GOAL) out.push('regular')
  return out
}

/** Achievements from a finished review, for the sides that are yours. */
export function reviewUnlocks(review: GameReview, sides: Color[]): AchievementId[] {
  const out: AchievementId[] = []
  for (const side of sides) {
    const { marks, moves } = review.summary[side]
    if (moves >= CLEAN_SHEET_MOVES && marks['??'] === 0 && marks['?'] === 0) out.push('clean-sheet')
    if (marks['!'] > 0) out.push('found-it')
  }
  return out
}
