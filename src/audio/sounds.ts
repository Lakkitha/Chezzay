// The arcade sound effects, written as notes. Nothing is random and there are no audio files:
// the browser synthesises every sound from this table.
import type { Color, MoveRecord, PieceType } from '../core/board'
import type { GameStatus } from '../core/gameStatus'

export interface Note {
  /** Seconds after the sound starts. */
  at: number
  length: number
  wave: 'square' | 'sawtooth' | 'triangle' | 'noise'
  /** Pitch in hertz. For noise, how bright it is. */
  pitch: number
  /** Slide to this pitch by the end of the note. */
  slideTo?: number
  /** 0 to 1, full volume if left out. */
  volume?: number
}

/** Notes of equal length, one after another. */
const run = (pitches: number[], length: number, wave: Note['wave'] = 'square'): Note[] =>
  pitches.map((pitch, i) => ({ at: i * length, length, wave, pitch }))

const thud = (at: number, pitch = 110): Note[] => [
  { at, length: 0.09, wave: 'square', pitch, slideTo: pitch / 2 },
  { at, length: 0.05, wave: 'noise', pitch: 900, volume: 0.6 },
]

/** A laser zap into a crunch. Bigger pieces start higher and take longer to fall. */
const zap = (from: number, length: number): Note[] => [
  { at: 0, length, wave: 'square', pitch: from, slideTo: 90 },
  { at: length * 0.6, length: length * 0.8, wave: 'noise', pitch: 2400, slideTo: 300, volume: 0.8 },
]

export const SOUNDS = {
  // one per piece
  'move-p': [{ at: 0, length: 0.07, wave: 'square', pitch: 440, slideTo: 587 }], // a short hop
  'move-n': [...run([330, 494], 0.05), { at: 0.12, length: 0.09, wave: 'square', pitch: 659 }], // a gallop
  'move-b': [{ at: 0, length: 0.17, wave: 'square', pitch: 392, slideTo: 1175 }], // a diagonal swoop
  'move-r': [...thud(0, 131), ...thud(0.1, 98)], // two heavy stomps
  'move-q': run([523, 659, 784, 1047], 0.045), // a quick sparkle upwards
  'move-k': run([262, 196], 0.11, 'triangle').concat(run([523, 392], 0.11).map((n) => ({ ...n, volume: 0.35 }))), // slow and grand

  // captures, by the piece taken
  'capture-p': zap(700, 0.12),
  'capture-n': zap(900, 0.16),
  'capture-b': zap(1050, 0.18),
  'capture-r': zap(1250, 0.22),
  'capture-q': zap(1700, 0.32),

  // special moves
  'en-passant': [{ at: 0, length: 0.08, wave: 'square', pitch: 587, slideTo: 294 }, ...zap(1400, 0.12).map((n) => ({ ...n, at: n.at + 0.09 }))],
  castle: [...run([196, 262, 330, 392], 0.055), ...thud(0.24, 98)],
  promotion: run([392, 523, 659, 784, 1047, 1319], 0.06),

  // the state of the game
  check: run([988, 740, 988, 740], 0.07),
  win: [...run([523, 523, 523], 0.09), { at: 0.27, length: 0.18, wave: 'square', pitch: 698 }, { at: 0.45, length: 0.4, wave: 'square', pitch: 1047 }],
  lose: [...run([392, 370, 349], 0.16), { at: 0.48, length: 0.5, wave: 'square', pitch: 330, slideTo: 110 }],
  draw: run([440, 440, 330], 0.14, 'triangle'),
  refused: [{ at: 0, length: 0.16, wave: 'sawtooth', pitch: 130, slideTo: 90, volume: 0.8 }],
  start: run([392, 523, 784], 0.08),
  // the chess clock
  'low-time': [0, 0.1, 0.2].map((at) => ({ at, length: 0.05, wave: 'triangle' as const, pitch: 1568 })), // three quick alarm pips
  // a coin-box chime: a rising run, then a bright held note with a shimmer an octave down
  achievement: [
    ...run([659, 831, 988, 1319], 0.06, 'triangle'),
    { at: 0.24, length: 0.34, wave: 'square', pitch: 1760, volume: 0.45 },
    { at: 0.24, length: 0.34, wave: 'triangle', pitch: 880, volume: 0.6 },
  ],
} satisfies Record<string, Note[]>

export type SoundName = keyof typeof SOUNDS

export const soundLength = (name: SoundName) => Math.max(...SOUNDS[name].map((n) => n.at + n.length))

/** The sound of the move itself, the same every time for the same kind of move. */
export function moveSound(move: MoveRecord): SoundName {
  if (move.promotion) return 'promotion'
  if (move.isCastle) return 'castle'
  if (move.isEnPassant) return 'en-passant'
  if (move.captured) return `capture-${move.captured as Exclude<PieceType, 'k'>}`
  return `move-${move.piece}`
}

/** What follows the move, if anything. `you` is the side a person plays against the computer. */
export function outcomeSound(status: GameStatus, you?: Color): SoundName | null {
  if (!status.over) return status.check ? 'check' : null
  if (status.result === 'draw') return 'draw'
  return you && status.winner !== you ? 'lose' : 'win'
}
