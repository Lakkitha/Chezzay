import { describe, expect, it } from 'vitest'
import {
  LOW_TIME_MS,
  TIME_CONTROLS,
  cannotMate,
  controlName,
  findControl,
  flagEnding,
  flagged,
  formatTime,
  isFlagFall,
  isTicking,
  needsWarning,
  newClock,
  nextEvent,
  parseClock,
  pause,
  press,
  restart,
  resume,
  spokenTime,
  stop,
  timeLeft,
  warn,
} from './clock'

const blitz = findControl('3+2')!
const START = '8/8/8/8/8/8/8/8 w - - 0 1'

describe('time controls', () => {
  it('offers the usual ones, found by name', () => {
    expect(TIME_CONTROLS.map(controlName)).toEqual(['1+0', '3+2', '5+0', '10+5', '15+10', '30+0'])
    expect(findControl('10+5')).toEqual({ minutes: 10, increment: 5 })
    expect(findControl('7+7')).toBeNull()
    expect(findControl(null)).toBeNull()
  })
})

describe('running the clock', () => {
  it('starts full and still, until White moves', () => {
    const clock = newClock(blitz)
    expect(clock.left).toEqual({ w: 180_000, b: 180_000 })
    expect(isTicking(clock)).toBe(false)
    expect(timeLeft(clock, 'w', 99_999)).toBe(180_000)
    expect(nextEvent(clock, 0)).toBeNull()
  })

  it('gives the mover its increment and starts the other clock', () => {
    const afterWhite = press(newClock(blitz), 'w', 1000)
    expect(afterWhite.left.w).toBe(182_000)
    expect(afterWhite.running).toBe('b')
    expect(timeLeft(afterWhite, 'b', 6000)).toBe(175_000)
    expect(timeLeft(afterWhite, 'w', 6000)).toBe(182_000)

    const afterBlack = press(afterWhite, 'b', 6000)
    expect(afterBlack.left).toEqual({ w: 182_000, b: 177_000 })
    expect(afterBlack.running).toBe('w')
    expect(timeLeft(afterBlack, 'w', 10_000)).toBe(178_000)
  })

  it('never shows less than nothing', () => {
    const clock = press(newClock(findControl('1+0')!), 'w', 0)
    expect(timeLeft(clock, 'b', 90_000)).toBe(0)
  })

  it('stops for good at the end, keeping the time used', () => {
    const clock = stop(press(newClock(blitz), 'w', 0), 4000)
    expect(clock.running).toBeNull()
    expect(clock.left.b).toBe(176_000)
    expect(timeLeft(clock, 'b', 50_000)).toBe(176_000)
  })

  it('starts again from where it stopped when an ending is taken back', () => {
    const stopped = stop(press(newClock(blitz), 'w', 0), 4000)
    const again = restart(stopped, 'b', 10_000)
    expect(timeLeft(again, 'b', 11_000)).toBe(175_000)
    expect(restart(stopped, null, 10_000).running).toBeNull()
  })
})

describe('pausing', () => {
  it('holds both clocks, then runs on from the same time', () => {
    const running = press(newClock(blitz), 'w', 0)
    const paused = pause(running, 3000)
    expect(isTicking(paused)).toBe(false)
    expect(timeLeft(paused, 'b', 60_000)).toBe(177_000)
    expect(nextEvent(paused, 60_000)).toBeNull()
    expect(flagged(paused, 1e9)).toBeNull()
    const resumed = resume(paused, 60_000)
    expect(timeLeft(resumed, 'b', 61_000)).toBe(176_000)
  })
})

describe('running out', () => {
  const bullet = () => press(newClock(findControl('1+0')!), 'w', 0)

  it('flags the running side when its time is gone, and not before', () => {
    expect(flagged(bullet(), 59_999)).toBeNull()
    expect(flagged(bullet(), 60_000)).toBe('b')
    expect(flagged(newClock(blitz), 1e9)).toBeNull()
  })

  it('wakes up at the low-time mark, then at zero', () => {
    const clock = bullet()
    expect(nextEvent(clock, 0)).toBe(60_000 - LOW_TIME_MS)
    expect(needsWarning(clock, 49_999)).toBeNull()
    expect(needsWarning(clock, 50_000)).toBe('b')
    const warned = warn(clock, 'b')
    expect(needsWarning(warned, 55_000)).toBeNull()
    expect(nextEvent(warned, 50_000)).toBe(10_000)
  })

  it('warns at once when a clock is already low and nobody was told', () => {
    const clock = { ...bullet(), left: { w: 60_000, b: 5000 } }
    expect(nextEvent(clock, 0)).toBe(0)
    expect(needsWarning(clock, 0)).toBe('b')
  })

  it('warns each side once', () => {
    const clock = warn(bullet(), 'b')
    const whiteToMove = press(clock, 'b', 51_000)
    expect(whiteToMove.warned).toEqual(['b'])
    expect(needsWarning({ ...whiteToMove, left: { w: 9000, b: 9000 } }, 51_000)).toBe('w')
  })
})

describe('who can still win', () => {
  const fen = (pieces: string) => `${pieces}/8/8/8/8/8/8/8 w - - 0 1`

  it.each([
    ['K6k', 'w', true], // a bare king
    ['KB5k', 'w', true],
    ['KN5k', 'w', true],
    ['KNN4k', 'w', false], // two knights can mate if the other side helps
    ['KP5k', 'w', false],
    ['KR5k', 'w', false],
    ['KBB4k', 'w', false],
    ['K5qk', 'b', false],
    ['KQRB2nk', 'b', true], // only Black's pieces count for Black
  ] as const)('%s, %s: cannot mate is %s', (pieces, color, expected) => {
    expect(cannotMate(fen(pieces), color)).toBe(expected)
  })

  it('a flag fall loses, unless the other side could never mate', () => {
    expect(flagEnding(fen('KQ5k'), 'b')).toEqual({ result: 'timeout', winner: 'w' })
    expect(flagEnding(fen('KQ5k'), 'w')).toEqual({ result: 'draw', reason: 'timeout-vs-insufficient' })
    expect(flagEnding(fen('KN5k'), 'b')).toEqual({ result: 'draw', reason: 'timeout-vs-insufficient' })
    expect(flagEnding(START, 'w')).toEqual({ result: 'draw', reason: 'timeout-vs-insufficient' })
  })

  it('knows a flag fall from other endings', () => {
    expect(isFlagFall({ over: true, result: 'timeout', winner: 'w' })).toBe(true)
    expect(isFlagFall({ over: true, result: 'draw', reason: 'timeout-vs-insufficient' })).toBe(true)
    expect(isFlagFall({ over: true, result: 'resignation', winner: 'w' })).toBe(false)
    expect(isFlagFall({ over: true, result: 'draw', reason: 'agreement' })).toBe(false)
    expect(isFlagFall({ over: false, check: false, claim: null })).toBe(false)
  })
})

describe('saving', () => {
  it('reads back a saved clock, picking up from now', () => {
    const saved = JSON.parse(JSON.stringify(warn(press(newClock(blitz), 'w', 0), 'w')))
    const clock = parseClock(saved, 500_000)!
    expect(clock).toMatchObject({ left: { w: 182_000, b: 180_000 }, running: 'b', paused: false, since: 500_000, warned: ['w'] })
    expect(clock.control).toBe(blitz)
    expect(timeLeft(clock, 'b', 501_000)).toBe(179_000)
  })

  it('drops anything it cannot trust', () => {
    const good = newClock(blitz)
    expect(parseClock(null, 0)).toBeNull()
    expect(parseClock({ ...good, control: { minutes: 7, increment: 7 } }, 0)).toBeNull()
    expect(parseClock({ ...good, left: { w: 'lots', b: 1 } }, 0)).toBeNull()
    expect(parseClock({ ...good, left: { w: -5, b: 1 } }, 0)).toBeNull()
    expect(parseClock({ ...good, running: 'x', warned: 'no' }, 0)).toMatchObject({ running: null, warned: [] })
  })
})

describe('showing the time', () => {
  it.each([
    [300_000, '5:00'],
    [299_999, '4:59'],
    [61_000, '1:01'],
    [20_000, '0:20'],
    [19_999, '0:19.9'],
    [12_345, '0:12.3'],
    [99, '0:00.0'],
    [0, '0:00.0'],
  ])('%i ms shows as %s', (ms, shown) => expect(formatTime(ms)).toBe(shown))

  it.each([
    [252_400, '4 minutes 12 seconds'],
    [61_000, '1 minute 1 second'],
    [9_900, '9 seconds'],
    [0, '0 seconds'],
  ])('%i ms reads as %s', (ms, spoken) => expect(spokenTime(ms)).toBe(spoken))
})
