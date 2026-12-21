// The chess clock for two players on one screen. Pure functions of the time now, in milliseconds,
// so the store and the tests decide where the time comes from.
import { opposite } from '../core/board'
import type { Color } from '../core/board'
import type { Ending, GameStatus } from '../core/gameStatus'

export interface TimeControl {
  minutes: number
  /** Seconds added to a side's clock after each of its moves. */
  increment: number
}

export const TIME_CONTROLS: TimeControl[] = [
  { minutes: 1, increment: 0 },
  { minutes: 3, increment: 2 },
  { minutes: 5, increment: 0 },
  { minutes: 10, increment: 5 },
  { minutes: 15, increment: 10 },
  { minutes: 30, increment: 0 },
]

/** For example "3+2". */
export const controlName = (c: TimeControl) => `${c.minutes}+${c.increment}`

export const findControl = (name: string | null | undefined) => TIME_CONTROLS.find((c) => controlName(c) === name) ?? null

/** A side's clock first turning red, and the low-time sound. */
export const LOW_TIME_MS = 10_000

export interface ClockState {
  control: TimeControl
  /** Time left on each clock. For the running one, as of `since`. */
  left: Record<Color, number>
  /** The side whose turn the clock is timing, or null before White's first move and after the game. */
  running: Color | null
  /** When the running clock last started. Meaningless when it is not ticking, and after a reload. */
  since: number
  paused: boolean
  /** Sides that have already heard the low-time sound. It plays once a game. */
  warned: Color[]
}

export function newClock(control: TimeControl): ClockState {
  const full = control.minutes * 60_000
  return { control, left: { w: full, b: full }, running: null, since: 0, paused: false, warned: [] }
}

export const isTicking = (clock: ClockState) => clock.running !== null && !clock.paused

export function timeLeft(clock: ClockState, color: Color, now: number): number {
  const spent = isTicking(clock) && clock.running === color ? now - clock.since : 0
  return Math.max(0, clock.left[color] - spent)
}

/** Writes the running side's time into `left`, so `since` can move to now. */
export function settle(clock: ClockState, now: number): ClockState {
  if (!isTicking(clock) || clock.running === null) return clock
  return { ...clock, left: { ...clock.left, [clock.running]: timeLeft(clock, clock.running, now) }, since: now }
}

/** The mover has just moved: it gets its increment, and the other side's clock starts. */
export function press(clock: ClockState, mover: Color, now: number): ClockState {
  const settled = settle(clock, now)
  const left = { ...settled.left, [mover]: settled.left[mover] + clock.control.increment * 1000 }
  return { ...settled, left, running: opposite(mover), since: now }
}

/** Stops both clocks for good, as at the end of the game. */
export const stop = (clock: ClockState, now: number): ClockState => ({ ...settle(clock, now), running: null, paused: false })

/** Starts the clock of the side to move again, after an ending is taken back. */
export const restart = (clock: ClockState, toMove: Color | null, now: number): ClockState => ({
  ...clock,
  running: toMove,
  since: now,
})

export const pause = (clock: ClockState, now: number): ClockState => ({ ...settle(clock, now), paused: true })
export const resume = (clock: ClockState, now: number): ClockState => ({ ...clock, paused: false, since: now })

/** The running side, if its time has run out. */
export function flagged(clock: ClockState, now: number): Color | null {
  return isTicking(clock) && clock.running && timeLeft(clock, clock.running, now) <= 0 ? clock.running : null
}

/** The running side, if it has just dropped under the low-time mark and hasn't been warned yet. */
export function needsWarning(clock: ClockState, now: number): Color | null {
  const side = clock.running
  if (!isTicking(clock) || !side || clock.warned.includes(side)) return null
  return timeLeft(clock, side, now) <= LOW_TIME_MS ? side : null
}

export const warn = (clock: ClockState, side: Color): ClockState => ({ ...clock, warned: [...clock.warned, side] })

/**
 * How long until something happens to the running clock: it drops under the low-time mark, or it runs out.
 * Null when no clock is ticking.
 */
export function nextEvent(clock: ClockState, now: number): number | null {
  const side = clock.running
  if (!isTicking(clock) || !side) return null
  const left = timeLeft(clock, side, now)
  return clock.warned.includes(side) ? left : Math.max(0, left - LOW_TIME_MS)
}

/**
 * True when this side could never checkmate, whatever the other side did: it has a bare king,
 * or a king and a single bishop or knight. Reads the piece placement of a FEN.
 */
export function cannotMate(fen: string, color: Color): boolean {
  const placement = fen.split(' ')[0]
  const own = [...placement].filter((ch) => /[a-z]/i.test(ch) && (ch === ch.toUpperCase()) === (color === 'w'))
  const others = own.map((ch) => ch.toLowerCase()).filter((t) => t !== 'k')
  return others.length === 0 || (others.length === 1 && (others[0] === 'b' || others[0] === 'n'))
}

/** True when the game ended because a flag fell, whoever got the point. */
export const isFlagFall = (status: GameStatus) =>
  status.over && (status.result === 'timeout' || (status.result === 'draw' && status.reason === 'timeout-vs-insufficient'))

/**
 * Reads a clock back from a save, taking nothing on trust. The running clock picks up from `now`:
 * time that passed while the page was closed doesn't count.
 */
export function parseClock(value: unknown, now: number): ClockState | null {
  const c = value as Partial<ClockState> | null
  const control = c?.control && findControl(controlName(c.control))
  const time = (ms: unknown) => typeof ms === 'number' && Number.isFinite(ms) && ms >= 0
  const color = (x: unknown) => x === 'w' || x === 'b'
  if (!c || !control || !time(c.left?.w) || !time(c.left?.b)) return null
  return {
    control,
    left: { w: c.left!.w, b: c.left!.b },
    running: color(c.running) ? c.running! : null,
    since: now,
    paused: c.paused === true,
    warned: Array.isArray(c.warned) ? c.warned.filter(color) : [],
  }
}

/** How the game ends when this side's flag falls. */
export function flagEnding(fen: string, loser: Color): Ending {
  const winner = opposite(loser)
  return cannotMate(fen, winner) ? { result: 'draw', reason: 'timeout-vs-insufficient' } : { result: 'timeout', winner }
}

/** Under this, the clock shows tenths and turns red. */
export const SHORT_TIME_MS = 20_000

/** 4:12, or 0:12.3 when time is short. Rounds down, so 0:00.0 only shows once time has run out. */
export function formatTime(ms: number): string {
  const tenths = Math.floor(ms / 100)
  const seconds = Math.floor(tenths / 10)
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
  return ms < SHORT_TIME_MS ? `${clock}.${tenths % 10}` : clock
}

/** For screen readers: "4 minutes 12 seconds". Whole seconds only. */
export function spokenTime(ms: number): string {
  const seconds = Math.floor(ms / 1000)
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  const minutes = m ? `${m} ${m === 1 ? 'minute' : 'minutes'}` : ''
  return [minutes, `${s} ${s === 1 ? 'second' : 'seconds'}`].filter(Boolean).join(' ')
}
