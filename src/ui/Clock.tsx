import { useEffect, useState } from 'react'
import { now, useGame } from '../app/gameStore'
import { SHORT_TIME_MS, controlName, formatTime, isTicking, spokenTime, timeLeft } from '../app/clock'
import { colorName } from '../core/board'
import type { Color } from '../core/board'
import './Clock.css'

/** This side's time left, when the game has a clock. */
export function Clock({ color }: { color: Color }) {
  const clock = useGame((s) => s.clock)
  const running = clock !== null && isTicking(clock) && clock.running === color
  const [, redraw] = useState(0)

  // Only the running clock needs redrawing, about ten times a second.
  useEffect(() => {
    if (!running) return
    const id = setInterval(() => redraw((n) => n + 1), 100)
    return () => clearInterval(id)
  }, [running])

  if (!clock) return null
  const ms = timeLeft(clock, color, now())
  const classes = ['clock', running && 'is-running', clock.paused && clock.running === color && 'is-paused', ms < SHORT_TIME_MS && 'is-short']
  // role="timer" is a live region that stays quiet, so the time is there to read without every tick being announced.
  return (
    <span role="timer" className={classes.filter(Boolean).join(' ')} aria-label={`${colorName(color)}’s clock: ${spokenTime(ms)}`}>
      <span aria-hidden="true">{formatTime(ms)}</span>
    </span>
  )
}

/** A line under the players with the pause control, while a clocked game is on. */
export function ClockBar() {
  const clock = useGame((s) => s.clock)
  const over = useGame((s) => s.status.over)
  const toggleClockPause = useGame((s) => s.toggleClockPause)
  if (!clock || over) return null
  const text = !clock.running ? 'The clocks start after White’s first move.' : clock.paused ? 'Clocks paused.' : `Clock: ${controlName(clock.control)}`
  return (
    <div className={`clock-bar${clock.paused ? ' is-paused' : ''}`}>
      <span>{text}</span>
      {clock.running && (
        <button type="button" className="button" onClick={toggleClockPause}>
          {clock.paused ? 'Resume clocks' : 'Pause clocks'}
        </button>
      )}
    </div>
  )
}
