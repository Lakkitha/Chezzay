// The top of the score sheet, like the name lines on a paper one: one row per side,
// in the same order as the board (the side at the top of the board comes first).
import { useGame } from '../app/gameStore'
import { colorName, opposite } from '../core/board'
import type { Color } from '../core/board'
import { Captured } from './Captured'
import { Clock, ClockBar } from './Clock'

export function Players() {
  const bottom = useGame((s) => s.bottom)
  return (
    <div className="players">
      <PlayerRow color={opposite(bottom)} />
      <PlayerRow color={bottom} />
      <ClockBar />
    </div>
  )
}

function PlayerRow({ color }: { color: Color }) {
  const level = useGame((s) => s.level)
  const player = useGame((s) => s.player)
  const turn = useGame((s) => s.turn)
  const over = useGame((s) => s.status.over)
  const name = level ? (color === player ? 'You' : `Computer, ${level.name}`) : colorName(color)
  const toMove = !over && turn === color
  return (
    <div className={`player${toMove ? ' is-to-move' : ''}`}>
      <span className={`turn-mark is-${color}`} aria-hidden="true" />
      <span className="player-name">
        {name}
        {level && <span className="visually-hidden"> ({colorName(color)})</span>}
      </span>
      <span className="player-captured">
        <Captured color={color} />
      </span>
      <span className="player-clock">
        <Clock color={color} />
      </span>
    </div>
  )
}
