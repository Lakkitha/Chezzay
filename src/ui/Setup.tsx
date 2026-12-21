import { useState } from 'react'
import type { Color } from '../core/board'
import { useGame } from '../app/gameStore'
import { loadSettings } from '../app/persistence'
import { LEVELS } from '../engine/levels'

export function Setup() {
  const { startGame, resume, history, level, soundOn, toggleSound } = useGame()
  const [undoAllowed, setUndoAllowed] = useState(() => loadSettings().allowUndo)
  const [computer, setComputer] = useState(level !== null || history.length === 0)
  const [strength, setStrength] = useState(level ? LEVELS.indexOf(level) : 1)
  const chosen = LEVELS[strength]
  const start = (side: Color | 'random') => startGame(side, computer ? chosen : null, undoAllowed)
  const moves = Math.ceil(history.length / 2)

  return (
    <section className="sheet setup">
      <h1>Localized Chess</h1>

      <fieldset>
        <legend>Play against</legend>
        <div className="modes">
          <label>
            <input type="radio" name="mode" className="visually-hidden" checked={computer} onChange={() => setComputer(true)} />
            The computer
          </label>
          <label>
            <input type="radio" name="mode" className="visually-hidden" checked={!computer} onChange={() => setComputer(false)} />
            A friend, here
          </label>
        </div>
      </fieldset>

      <div className="strength">
        {computer ? (
          <>
            <h2 id="strength-label">Difficulty</h2>
            <output htmlFor="strength">{chosen.name}</output>
            <input
              id="strength"
              type="range"
              min={0}
              max={LEVELS.length - 1}
              value={strength}
              aria-labelledby="strength-label"
              aria-valuetext={chosen.name}
              onChange={(e) => setStrength(Number(e.target.value))}
            />
            <p>{chosen.blurb}</p>
          </>
        ) : (
          <>
            <h2>Two players, one screen</h2>
            <p>Take turns on this computer. The side you choose sits at the bottom of the board.</p>
          </>
        )}
      </div>

      <div className="options">
        <label>
          <input type="checkbox" checked={undoAllowed} onChange={(e) => setUndoAllowed(e.target.checked)} />
          Allow undo
        </label>
        <label>
          <input type="checkbox" checked={soundOn} onChange={toggleSound} />
          Sound effects
        </label>
      </div>

      <h2>Choose your side to start</h2>
      <div className="sides">
        <button type="button" onClick={() => start('w')}>
          <img src="/pieces/wk.png" alt="" />
          White
        </button>
        <button type="button" onClick={() => start('b')}>
          <img src="/pieces/bk.png" alt="" />
          Black
        </button>
        <button type="button" onClick={() => start('random')}>
          <span className="split" aria-hidden="true">
            <img src="/pieces/wk.png" alt="" />
            <img src="/pieces/bk.png" alt="" />
          </span>
          Random
        </button>
      </div>

      {moves > 0 && (
        <div className="resume">
          <p>
            You have a game with {moves} {moves === 1 ? 'move' : 'moves'} played. Choosing a side replaces it.
          </p>
          <button type="button" className="button" onClick={resume}>
            Back to that game
          </button>
        </div>
      )}
    </section>
  )
}
