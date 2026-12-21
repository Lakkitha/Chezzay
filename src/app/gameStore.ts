// GameController: the one source of truth for the game on screen.
import { create } from 'zustand'
import type { Color, MoveRecord, PromotionPiece, Square } from '../core/board'
import { ChessJsEngine } from '../core/rulesEngine'
import type { RulesEngine } from '../core/rulesEngine'
import { validateMove } from '../core/moveValidator'
import { getStatus } from '../core/gameStatus'
import type { DrawClaim, GameStatus } from '../core/gameStatus'
import { playSounds } from '../audio/player'
import { moveSound, outcomeSound } from '../audio/sounds'
import type { SoundName } from '../audio/sounds'
import { findLevel } from '../engine/levels'
import type { Level } from '../engine/levels'
import { MinimaxOpponent } from '../engine/opponent'
import type { Opponent } from '../engine/opponent'
import { loadGame, loadSettings, saveGame, saveSettings } from './persistence'

export interface Notice {
  id: number
  text: string
  tone: 'refused' | 'info'
}

interface Position {
  history: MoveRecord[]
  /** Position keys from the start of the game to now. */
  positions: string[]
  turn: Color
  status: GameStatus
}

export interface GameState extends Position {
  screen: 'setup' | 'game'
  /** The side shown at the bottom of the board. */
  bottom: Color
  /** The computer's level, or null when two people share the screen. */
  level: Level | null
  /** The side you play against the computer. */
  player: Color
  selected: Square | null
  targets: Square[]
  promotion: { from: Square; to: Square } | null
  notice: Notice | null
  /** True when the computer could not make its move. */
  engineFailed: boolean
  /** Chosen before the game starts. */
  undoAllowed: boolean
  soundOn: boolean
  /** Number of moves shown while looking back, or null when the board shows the live game. */
  viewPly: number | null
  replaying: boolean

  startGame(side: Color | 'random', level: Level | null, undoAllowed: boolean): void
  openSetup(): void
  resume(): void
  select(square: Square | null): void
  tryMove(from: Square, to: Square): void
  promote(piece: PromotionPiece | null): void
  undo(): void
  claimDraw(): void
  flip(): void
  retryComputer(): void
  toggleSound(): void
  /** Shows the board after this many moves. The last move, or null, means the live game. */
  view(ply: number | null): void
  /** Plays the game through from the moment shown, or from the start. Stops if already playing. */
  toggleReplay(): void
  clearNotice(): void
}

const opponent: Opponent = new MinimaxOpponent()
/** A reply faster than this feels like a glitch rather than a move. */
const MIN_THINK_MS = 600
const REPLAY_STEP_MS = 1000

let engine: RulesEngine = new ChessJsEngine()
let claimed: DrawClaim | null = null
let noticeId = 0
let replayTimer: ReturnType<typeof setTimeout> | undefined
const settings = loadSettings()

function readPosition(): Position {
  const status: GameStatus = claimed ? { over: true, result: 'draw', reason: claimed } : getStatus(engine)
  return {
    history: engine.history(),
    positions: engine.positions(),
    turn: engine.turn(),
    status,
  }
}

/** True when it is a person's turn, rather than the computer's. */
export const isPlayersTurn = (s: Pick<GameState, 'level' | 'player' | 'turn'>) => !s.level || s.turn === s.player

/** Against the computer there is nothing to undo until you have moved. */
export const canUndo = (s: Pick<GameState, 'level' | 'player' | 'history' | 'undoAllowed'>) =>
  s.undoAllowed && s.history.some((m) => !s.level || m.color === s.player)

const notice = (text: string, tone: Notice['tone']): Notice => ({ id: ++noticeId, text, tone })
const idle = { selected: null, targets: [], promotion: null, notice: null }
const live = { viewPly: null, replaying: false }

function restore(): Pick<GameState, 'bottom' | 'level' | 'player' | 'undoAllowed'> | null {
  const saved = loadGame()
  if (!saved) return null
  const replay = new ChessJsEngine()
  try {
    for (const move of saved.moves) replay.move(move)
  } catch {
    return null
  }
  engine = replay
  const status = getStatus(engine)
  claimed = saved.drawClaimed && !status.over ? status.claim : null
  return {
    bottom: saved.bottom === 'b' ? 'b' : 'w',
    level: findLevel(saved.computer?.level),
    player: saved.computer?.player === 'b' ? 'b' : 'w',
    undoAllowed: saved.undoAllowed !== false,
  }
}

const restored = restore()

export const useGame = create<GameState>()((set, get) => {
  const save = () => {
    const { level, player } = get()
    saveGame({
      version: 1,
      bottom: get().bottom,
      moves: engine.history().map(({ from, to, promotion }) => ({ from, to, promotion })),
      drawClaimed: claimed !== null,
      undoAllowed: get().undoAllowed,
      computer: level ? { player, level: level.id } : undefined,
    })
  }

  const sound = (...names: (SoundName | null)[]) => {
    if (get().soundOn) playSounds(names.filter((n) => n !== null))
  }

  const stopReplay = () => clearTimeout(replayTimer)

  const replayStep = () => {
    replayTimer = setTimeout(() => {
      showPly((get().viewPly ?? 0) + 1)
      if (get().viewPly === null) set({ replaying: false })
      else replayStep()
    }, REPLAY_STEP_MS)
  }

  /** Moves the board to another moment. One step forward sounds like the move being played. */
  const showPly = (ply: number) => {
    const { history, viewPly, level, player, status } = get()
    const next = Math.max(0, ply)
    const forward = next === (viewPly ?? history.length) + 1
    set({ ...idle, viewPly: next >= history.length ? null : next })
    const move = history[next - 1]
    if (!forward || !move) return
    const isEnd = next === history.length
    sound(moveSound(move), isEnd ? outcomeSound(status, level ? player : undefined) : move.san.endsWith('+') ? 'check' : null)
  }

  const play = (from: Square, to: Square, promotion?: PromotionPiece) => {
    const move = engine.move({ from, to, promotion })
    const position = readPosition()
    const check = !position.status.over && position.status.check
    set({ ...position, ...idle, notice: check ? notice('Check.', 'info') : null })
    save()
    // Someone looking back at earlier moves should not hear the live game.
    const { viewPly, level, player } = get()
    if (viewPly === null) sound(moveSound(move), outcomeSound(position.status, level ? player : undefined))
    void computerMove()
  }

  /** Plays the computer's reply, if it is the computer's turn. */
  const computerMove = async () => {
    const { level, screen, status } = get()
    if (!level || screen !== 'game' || status.over || isPlayersTurn(get())) return
    const position = engine.fen()
    const stillWaiting = () => get().screen === 'game' && get().level === level && engine.fen() === position
    try {
      const pause = new Promise((done) => setTimeout(done, MIN_THINK_MS))
      const move = await opponent.chooseMove(engine.history(), level)
      await pause
      if (move && stillWaiting()) play(move.from, move.to, move.promotion)
    } catch (error) {
      console.error(error)
      if (stillWaiting()) set({ engineFailed: true })
    }
  }

  return {
    ...readPosition(),
    ...idle,
    screen: restored ? 'game' : 'setup',
    bottom: restored?.bottom ?? 'w',
    level: restored?.level ?? null,
    player: restored?.player ?? 'w',
    engineFailed: false,
    undoAllowed: restored?.undoAllowed ?? settings.allowUndo,
    soundOn: settings.sound,
    ...live,

    startGame(side, level, undoAllowed) {
      opponent.cancel()
      stopReplay()
      engine = new ChessJsEngine()
      claimed = null
      const bottom = side === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : side
      set({
        ...readPosition(),
        ...idle,
        ...live,
        screen: 'game',
        bottom,
        player: bottom,
        level,
        undoAllowed,
        engineFailed: false,
      })
      save()
      saveSettings({ sound: get().soundOn, allowUndo: undoAllowed })
      sound('start')
      void computerMove()
    },

    openSetup() {
      opponent.cancel()
      stopReplay()
      set({ ...idle, ...live, screen: 'setup' })
    },

    resume() {
      set({ screen: 'game', engineFailed: false })
      void computerMove()
    },

    select(square) {
      const ownPiece = square && engine.pieceAt(square)?.color === engine.turn()
      if (!ownPiece || !isPlayersTurn(get()) || get().status.over) return set({ selected: null, targets: [] })
      set({ selected: square, targets: engine.legalTargets(square), notice: null })
    },

    tryMove(from, to) {
      const verdict = validateMove(engine, from, to, {
        gameOver: get().status.over,
        playerColor: get().level ? get().player : undefined,
      })
      if (!verdict.ok) {
        set({ selected: null, targets: [], notice: notice(verdict.message, 'refused') })
        sound('refused')
      } else if (verdict.needsPromotion) {
        set({ selected: null, targets: [], notice: null, promotion: { from, to } })
      } else {
        play(from, to)
      }
    },

    promote(piece) {
      const pending = get().promotion
      if (!pending) return
      if (piece) play(pending.from, pending.to, piece)
      else set({ promotion: null })
    },

    undo() {
      if (!get().undoAllowed) return
      stopReplay()
      // After a claimed draw, the first undo only takes back the claim.
      if (claimed) claimed = null
      else if (canUndo(get())) {
        // Against the computer, go back to your own last move, taking its reply with it.
        opponent.cancel()
        do engine.undo()
        while (get().level && engine.turn() !== get().player)
      } else return
      set({ ...readPosition(), ...idle, ...live, engineFailed: false })
      save()
    },

    claimDraw() {
      const { status } = get()
      if (status.over || !status.claim) return
      claimed = status.claim
      stopReplay()
      set({ ...readPosition(), ...idle, ...live })
      save()
      sound('draw')
    },

    flip() {
      set({ bottom: get().bottom === 'w' ? 'b' : 'w' })
      save()
    },

    retryComputer() {
      set({ engineFailed: false })
      void computerMove()
    },

    toggleSound() {
      set({ soundOn: !get().soundOn })
      saveSettings({ ...loadSettings(), sound: get().soundOn })
      sound('start') // silent when it has just been turned off
    },

    view(ply) {
      stopReplay()
      set({ replaying: false })
      showPly(ply ?? get().history.length)
    },

    toggleReplay() {
      stopReplay()
      const { replaying, viewPly, history } = get()
      if (replaying || history.length === 0) return set({ replaying: false })
      set({ ...idle, replaying: true, viewPly: viewPly ?? 0 })
      replayStep()
    },

    clearNotice: () => set({ notice: null }),
  }
})

// A saved game can be waiting for the computer's move.
if (restored) useGame.getState().resume()
