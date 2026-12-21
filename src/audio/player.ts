// Plays the notes in sounds.ts with the Web Audio API, on this device only.
import { SOUNDS, soundLength } from './sounds'
import type { Note, SoundName } from './sounds'

const VOLUME = 0.16
const GAP = 0.04
/** Browsers stay silent until the first click. A sound held back longer than this is dropped. */
const STALE_MS = 250

let context: AudioContext | null = null

/** Plays the sounds one after another. */
export function playSounds(names: SoundName[]) {
  if (typeof AudioContext === 'undefined') return
  context ??= new AudioContext()
  const ctx = context
  const asked = performance.now()
  const start = () => {
    if (performance.now() - asked > STALE_MS) return
    let at = ctx.currentTime + 0.01
    for (const name of names) {
      for (const note of SOUNDS[name]) schedule(ctx, note, at)
      at += soundLength(name) + GAP
    }
  }
  if (ctx.state === 'running') start()
  else ctx.resume().then(start, () => {})
}

export function schedule(ctx: BaseAudioContext, note: Note, soundStart: number) {
  const start = soundStart + note.at
  const end = start + note.length
  const gain = ctx.createGain()
  const peak = VOLUME * (note.volume ?? 1)
  gain.gain.setValueAtTime(0, start)
  gain.gain.linearRampToValueAtTime(peak, start + 0.004)
  gain.gain.setValueAtTime(peak, start + note.length * 0.6)
  gain.gain.linearRampToValueAtTime(0, end)
  gain.connect(ctx.destination)

  const slide = (pitch: AudioParam) => {
    pitch.setValueAtTime(note.pitch, start)
    if (note.slideTo) pitch.exponentialRampToValueAtTime(note.slideTo, end)
  }

  if (note.wave === 'noise') {
    const source = ctx.createBufferSource()
    source.buffer = noise(ctx)
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    slide(filter.frequency)
    source.connect(filter).connect(gain)
    source.start(start)
    source.stop(end)
  } else {
    const source = ctx.createOscillator()
    source.type = note.wave
    slide(source.frequency)
    source.connect(gain)
    source.start(start)
    source.stop(end)
  }
}

/** Half a second of hiss, made the way old game chips did, so it is identical every time. */
function noise(ctx: BaseAudioContext): AudioBuffer {
  const buffer = ctx.createBuffer(1, ctx.sampleRate / 2, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  let register = 0x7fff
  for (let i = 0; i < data.length; i++) {
    const bit = (register ^ (register >> 1)) & 1
    register = (register >> 1) | (bit << 14)
    data[i] = register & 1 ? 1 : -1
  }
  return buffer
}
