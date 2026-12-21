import { useEffect, useRef } from 'react'
import { toScreen } from '../core/board'
import type { Color, PromotionPiece, Square } from '../core/board'
import { PIECE_NAME } from './text'
import { usePieceSrc } from '../app/style'

interface Props {
  to: Square
  color: Color
  bottom: Color
  onPick(piece: PromotionPiece | null): void
}

const CHOICES: PromotionPiece[] = ['q', 'r', 'b', 'n']

export function PromotionPicker({ to, color, bottom, onPick }: Props) {
  const first = useRef<HTMLButtonElement>(null)
  const src = usePieceSrc()
  useEffect(() => first.current?.focus(), [])
  const { col, row } = toScreen(to, bottom)

  return (
    <div
      className="promotion"
      role="dialog"
      aria-label="Promote the pawn to"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={() => onPick(null)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape') onPick(null)
      }}
    >
      <div className={`promotion-choices ${row === 0 ? 'from-top' : 'from-bottom'}`} style={{ left: `${col * 12.5}%` }}>
        {CHOICES.map((piece, i) => (
          <button
            key={piece}
            ref={i === 0 ? first : undefined}
            type="button"
            aria-label={PIECE_NAME[piece]}
            title={PIECE_NAME[piece]}
            onClick={(e) => {
              e.stopPropagation()
              onPick(piece)
            }}
          >
            <img src={src(color, piece)} alt="" draggable={false} />
          </button>
        ))}
      </div>
    </div>
  )
}
