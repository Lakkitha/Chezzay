import { useEffect } from 'react'
import { useGame } from '../app/gameStore'
import { statusText, viewText } from './text'

const NOTICE_MS = 3000

/** Sits above the board: whose turn it is, and for a few seconds why a move was refused. */
export function NoticeBar() {
  const game = useGame()
  const { notice, status, turn, screen, clearNotice, engineFailed, retryComputer } = game

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(clearNotice, NOTICE_MS)
    return () => clearTimeout(timer)
  }, [notice, clearNotice])

  if (engineFailed) {
    return (
      <div className="notice-slot" role="alert">
        <p className="notice is-refused">
          The computer couldn’t make a move.
          <button type="button" onClick={retryComputer}>
            Try again
          </button>
        </p>
      </div>
    )
  }

  if (game.viewPly !== null) {
    return (
      <div className="notice-slot" aria-live={game.replaying ? 'off' : 'polite'}>
        <p className="notice is-past">{viewText(game)}</p>
      </div>
    )
  }

  const tone = notice?.tone ?? (status.over ? 'over' : 'turn')
  return (
    <div className="notice-slot" aria-live="polite">
      {screen === 'game' && (
        <p key={notice?.id ?? 'status'} className={`notice is-${tone}`}>
          {tone === 'turn' && <span className={`turn-mark is-${turn}`} aria-hidden="true" />}
          {notice?.text ?? statusText(game)}
        </p>
      )}
    </div>
  )
}
