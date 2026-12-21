// "Your record": results against each level, games with friends, and every achievement.
import { useEffect, useRef, useState } from 'react'
import { ACHIEVEMENTS } from '../app/achievements'
import { useProgress } from '../app/progress'
import { emptyTally, gamesFinished } from '../app/record'
import { LEVELS } from '../engine/levels'
import { Badge } from './Achievements'
import './Record.css'

const dateFormat = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

export function RecordSheet({ onClose }: { onClose(): void }) {
  const record = useProgress((s) => s.record)
  const reset = useProgress((s) => s.reset)
  const [confirmingReset, setConfirmingReset] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])

  const unlockedCount = ACHIEVEMENTS.filter((a) => record.achievements[a.id]).length
  const { white, black, drawn } = record.friend
  const friendGames = white + black + drawn

  return (
    <section className="sheet record" aria-labelledby="record-title">
      <div className="record-head">
        <h1 id="record-title" ref={heading} tabIndex={-1}>
          Your record
        </h1>
        <button type="button" className="button" onClick={onClose}>
          Back
        </button>
      </div>
      <p className="lede">Kept in this browser only. {gamesFinished(record) === 1 ? '1 game' : `${gamesFinished(record)} games`} finished so far.</p>

      <h2>Against the computer</h2>
      <table className="tally">
        <thead>
          <tr>
            <th scope="col">Level</th>
            <th scope="col">Won</th>
            <th scope="col">Drawn</th>
            <th scope="col">Lost</th>
          </tr>
        </thead>
        <tbody>
          {LEVELS.map((level) => {
            const t = record.computer[level.id] ?? emptyTally()
            return (
              <tr key={level.id}>
                <th scope="row">{level.name}</th>
                <td>{t.won}</td>
                <td>{t.drawn}</td>
                <td>{t.lost}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="streak">
        Wins in a row: <strong>{record.streak}</strong> · Best run: <strong>{record.bestStreak}</strong>
      </p>

      <h2>With a friend</h2>
      <p className="friend">
        {friendGames === 0
          ? 'No games yet.'
          : `${friendGames} ${friendGames === 1 ? 'game' : 'games'}: White won ${white}, Black won ${black}, ${drawn} drawn.`}
      </p>

      <h2>
        Achievements <span className="count">{unlockedCount} of {ACHIEVEMENTS.length}</span>
      </h2>
      <p className="lede">Against a friend, either side’s moves count.</p>
      <ul className="achievements">
        {ACHIEVEMENTS.map((a) => {
          const at = record.achievements[a.id]
          const progress = !at && a.progress?.(record)
          return (
            <li key={a.id} className={at ? 'is-unlocked' : 'is-locked'}>
              <Badge achievement={a} locked={!at} />
              <span>
                <strong>{a.name}</strong>
                <span className="how">{a.how}</span>
                <span className="when">
                  {at ? `Unlocked ${dateFormat.format(at)}` : progress ? `${progress[0]} of ${progress[1]}` : 'Locked'}
                </span>
              </span>
            </li>
          )
        })}
      </ul>

      <div className="record-reset">
        {confirmingReset ? (
          <>
            <p>Erase your whole record and every achievement? This can’t be undone.</p>
            <div className="actions">
              <button
                type="button"
                className="button is-resign"
                onClick={() => {
                  reset()
                  setConfirmingReset(false)
                }}
              >
                Erase everything
              </button>
              <button type="button" className="button" onClick={() => setConfirmingReset(false)}>
                Keep it
              </button>
            </div>
          </>
        ) : (
          <button type="button" className="text-button" onClick={() => setConfirmingReset(true)}>
            Erase my record…
          </button>
        )}
      </div>
    </section>
  )
}
