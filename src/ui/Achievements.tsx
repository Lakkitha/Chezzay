// The "Achievement unlocked" notices, and the badge both they and the record page use.
import { useEffect } from 'react'
import { useProgress } from '../app/progress'
import type { Unlocked } from '../app/progress'
import type { Achievement } from '../app/achievements'
import { usePieceSrc } from '../app/style'
import './Record.css'

const SHOWN_MS = 5000
/** More than this at once is a pile, not a celebration. The rest wait their turn. */
const MAX_SHOWN = 3

export function Badge({ achievement, locked = false }: { achievement: Achievement; locked?: boolean }) {
  const src = usePieceSrc()
  const [color, type] = achievement.icon
  return (
    <span className={`badge${locked ? ' is-locked' : ''}`} aria-hidden="true">
      <img src={src(color, type)} alt="" draggable={false} />
    </span>
  )
}

export function UnlockNotices() {
  const unlocked = useProgress((s) => s.unlocked)
  return (
    <div className="unlocks" role="status" aria-live="polite">
      {unlocked.slice(0, MAX_SHOWN).map((u) => (
        <UnlockNotice key={u.key} unlocked={u} />
      ))}
    </div>
  )
}

function UnlockNotice({ unlocked }: { unlocked: Unlocked }) {
  const dismiss = useProgress((s) => s.dismiss)
  useEffect(() => {
    const timer = setTimeout(() => dismiss(unlocked.key), SHOWN_MS)
    return () => clearTimeout(timer)
  }, [dismiss, unlocked.key])
  const { achievement } = unlocked
  return (
    <button type="button" className="unlock" onClick={() => dismiss(unlocked.key)} title="Dismiss">
      <Badge achievement={achievement} />
      <span>
        <small>Achievement unlocked</small>
        <strong>{achievement.name}</strong>
        <span className="unlock-how">{achievement.how}</span>
      </span>
    </button>
  )
}
