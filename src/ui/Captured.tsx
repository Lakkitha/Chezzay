// The pieces one side has taken, stacked by type, and how far ahead it is in material.
import { useMemo } from 'react'
import { useGame } from '../app/gameStore'
import { opposite } from '../core/board'
import type { Color, PieceType } from '../core/board'
import { capturedBy, materialLead } from '../core/material'
import { getView } from '../app/view'
import { usePieceSrc } from '../app/style'
import './Captured.css'

const NAMES: Partial<Record<PieceType, string>> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen' }

export function Captured({ color }: { color: Color }) {
  const history = useGame((s) => s.history)
  const viewPly = useGame((s) => s.viewPly)
  const src = usePieceSrc()
  // Follows look-back mode: both the captures and the lead are as of the move being shown.
  const { taken, lead } = useMemo(() => {
    const view = getView({ history, viewPly })
    return { taken: capturedBy(history.slice(0, view.ply), color), lead: materialLead(view.pieces, color) }
  }, [history, viewPly, color])

  if (taken.length === 0 && lead === 0) return null
  const groups = groupRuns(taken)
  const text = describe(groups, lead)
  return (
    <span className="captured" title={text}>
      <span className="visually-hidden">{text}</span>
      <span className="captured-pieces" aria-hidden="true">
        {groups.map(([type, count]) => (
          <span key={type} className="captured-group">
            {Array.from({ length: count }, (_, i) => (
              <img key={i} src={src(opposite(color), type)} alt="" draggable={false} />
            ))}
          </span>
        ))}
      </span>
      {lead > 0 && <span className="captured-lead" aria-hidden="true">+{lead}</span>}
    </span>
  )
}

/** Turns an already sorted list like p p n into [[p, 2], [n, 1]]. */
function groupRuns(types: PieceType[]): [PieceType, number][] {
  const out: [PieceType, number][] = []
  for (const t of types) {
    const last = out.at(-1)
    if (last && last[0] === t) last[1]++
    else out.push([t, 1])
  }
  return out
}

/** "Captured 2 pawns and a knight. Ahead by 3." */
function describe(groups: [PieceType, number][], lead: number) {
  const parts = groups.map(([t, n]) => (n === 1 ? `a ${NAMES[t]}` : `${n} ${NAMES[t]}s`))
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]
  return [list && `Captured ${list}.`, lead > 0 && `Ahead by ${lead}.`].filter(Boolean).join(' ')
}
