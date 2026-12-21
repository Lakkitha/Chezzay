// GameController: the one source of truth for the game on screen.
import { create } from 'zustand'
import { colorName, opposite } from '../core/board'
import type { Color, MoveRecord, PromotionPiece, Square } from '../core/board'
import { ChessJsEngine } from '../core/rulesEngine'
import type { RulesEngine } from '../core/rulesEngine'
import { validateMove } from '../core/moveValidator'
import { getStatus } from '../core/gameStatus'
import { endingStatus } from '../core/gameStatus'
import type { Ending, GameStatus } from '../core/gameStatus'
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
  /** A draw offered by this side and not yet answered. Against the computer, it is thinking it over. */
  drawOffer: { by: Color; computerThinking: boolean } | null

  startGame(side: Color | 'random', level: Level | null, undoAllowed: boolean): void
  openSetup(): void
  resume(): void
  select(square: Square | null): void
  tryMove(from: Square, to: Square): void
  promote(piece: PromotionPiece | null): void
  undo(): void
  claimDraw(): void
  /** Ends the game in a way the board doesn't show. Does nothing if the game is already over. */
  end(ending: Ending): void
  /** Against the computer you resign; with two players, the side to move does. */
  resign(): void
  /** Offers a draw for the side to move. The computer answers by itself; a friend answers with answerDraw. */
  offerDraw(): Promise<void>
  answerDraw(accept: boolean): void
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
/** How the game ended, when the board alone doesn't show it. */
let ending: Ending | null = null
let noticeId = 0
let replayTimer: ReturnType<typeof setTimeout> | undefined
const settings = loadSettings()

function readPosition(): Position {
  const status: GameStatus = ending ? endingStatus(ending) : getStatus(engine)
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

/**
 * Whether the computer takes a draw, given how it rates the position (hundredths of a pawn, for itself).
 * It takes one whenever it is clearly worse, and after move 20 whenever it isn't clearly better.
 */
export const computerAcceptsDraw = (score: number, ply: number) => score < -100 || (ply >= 40 && score <= 25)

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
  const savedEnding = saved.ending ?? (saved.drawClaimed && !status.over && status.claim ? { result: 'draw' as const, reason: status.claim } : null)
  ending = savedEnding && !status.over ? savedEnding : null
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
      drawClaimed: ending?.result === 'draw' && (ending.reason === 'threefold' || ending.reason === 'fifty-move'),
      ending: ending ?? undefined,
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
    set({ ...position, ...idle, drawOffer: null, notice: check ? notice('Check.', 'info') : null })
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
    drawOffer: null,
    undoAllowed: restored?.undoAllowed ?? settings.allowUndo,
    soundOn: settings.sound,
    ...live,

    startGame(side, level, undoAllowed) {
      opponent.cancel()
      stopReplay()
      engine = new ChessJsEngine()
      ending = null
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
        drawOffer: null,
      })
      save()
      saveSettings({ sound: get().soundOn, allowUndo: undoAllowed })
      sound('start')
      void computerMove()
    },

    openSetup() {
      opponent.cancel()
      stopReplay()
      set({ ...idle, ...live, screen: 'setup', drawOffer: null })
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
      // After a draw claimed or agreed, a resignation or a flag fall, the first undo only takes back that ending.
      if (ending) ending = null
      else if (canUndo(get())) {
        // Against the computer, go back to your own last move, taking its reply with it.
        opponent.cancel()
        do engine.undo()
        while (get().level && engine.turn() !== get().player)
      } else return
      set({ ...readPosition(), ...idle, ...live, engineFailed: false, drawOffer: null })
      save()
    },

    claimDraw() {
      const { status } = get()
      if (status.over || !status.claim) return
      get().end({ result: 'draw', reason: status.claim })
    },

    end(next) {
      if (get().status.over) return
      opponent.cancel()
      stopReplay()
      ending = next
      const position = readPosition()
      set({ ...position, ...idle, ...live, drawOffer: null })
      save()
      const { level, player } = get()
      sound(outcomeSound(position.status, level ? player : undefined))
    },

    resign() {
      const { status, level, player, turn } = get()
      if (status.over) return
      // Against the computer you resign. Two players on one screen: the side to move resigns.
      const loser = level ? player : turn
      get().end({ result: 'resignation', winner: opposite(loser) })
    },

    async offerDraw() {
      const game = get()
      if (game.status.over || game.drawOffer || !isPlayersTurn(game)) return
      const by = game.turn
      if (!game.level) return set({ drawOffer: { by, computerThinking: false }, notice: null })

      // The computer looks at the position and accepts if it is no better off.
      const level = game.level
      const position = engine.fen()
      set({ drawOffer: { by, computerThinking: true }, notice: null })
      const stillAsked = () => get().drawOffer?.by === by && engine.fen() === position && get().level === level
      try {
        const pause = new Promise((done) => setTimeout(done, MIN_THINK_MS))
        const yours = await opponent.evaluate(engine.history(), level)
        await pause
        if (yours === null || !stillAsked()) return
        if (computerAcceptsDraw(-yours, engine.history().length)) get().end({ result: 'draw', reason: 'agreement' })
        else set({ drawOffer: null, notice: notice('The computer declines your draw offer.', 'info') })
      } catch (error) {
        console.error(error)
        if (stillAsked()) set({ drawOffer: null, notice: notice('The computer couldn’t consider your offer. Try again.', 'refused') })
      }
    },

    answerDraw(accept) {
      const { drawOffer, level } = get()
      if (!drawOffer || level) return
      if (accept) get().end({ result: 'draw', reason: 'agreement' })
      else set({ drawOffer: null, notice: notice(`${colorName(opposite(drawOffer.by))} declines the draw.`, 'info') })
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
