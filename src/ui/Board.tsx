import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent, MouseEvent, PointerEvent } from 'react'
import { colorName, fromScreen, opposite, toScreen } from '../core/board'
import type { Color, PieceType, PlacedPiece, Square } from '../core/board'
import { isPlayersTurn, useGame } from '../app/gameStore'
import { getView } from '../app/view'
import { boardSrc, pieceSrc, useSetStyle } from '../app/style'
import { PromotionPicker } from './PromotionPicker'
import { PIECE_NAME } from './text'

interface Drag {
  from: Square
  startX: number
  startY: number
  /** Pointer position in squares from the board's top left corner. */
  x: number
  y: number
  moved: boolean
  /** True if this piece was already selected, so a plain click lets go of it. */
  wasSelected: boolean
}

/** A piece just taken, shown briefly on its square while it disappears. */
interface Capture {
  ply: number
  square: Square
  color: Color
  type: PieceType
}

const DRAG_THRESHOLD = 4
const at = (col: number, row: number): CSSProperties => ({ left: `${col * 12.5}%`, top: `${row * 12.5}%` })

export function Board() {
  const g = useGame()
  const boardRef = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [focused, setFocused] = useState<Square>(g.bottom === 'w' ? 'e2' : 'e7')

  const { ply, pieces, lastMove, checkSquare } = useMemo(() => getView({ history: g.history, viewPly: g.viewPly }), [g.history, g.viewPly])
  const style = useSetStyle((s) => s.style)

  // Animate a capture when the board moves one move forward (a move played, or a step in replay).
  const [capture, setCapture] = useState<Capture | null>(null)
  const shownPly = useRef(ply)
  useEffect(() => {
    const before = shownPly.current
    shownPly.current = ply
    if (ply !== before + 1 || !lastMove?.captured) return setCapture(null)
    const square = (lastMove.isEnPassant ? `${lastMove.to[0]}${lastMove.from[1]}` : lastMove.to) as Square
    setCapture({ ply, square, color: opposite(lastMove.color), type: lastMove.captured })
  }, [ply, lastMove])
  const captureAt = capture && toScreen(capture.square, g.bottom)
  const captureStyle = captureAt && { transform: `translate(${captureAt.col * 100}%, ${captureAt.row * 100}%)` }
  const playable = g.screen === 'game' && !g.promotion && g.viewPly === null
  const pieceOn = new Map<Square, PlacedPiece>(pieces.map((p) => [p.square, p]))
  const isOwn = (s: Square) => isPlayersTurn(g) && pieceOn.get(s)?.color === g.turn

  const locate = (e: PointerEvent) => {
    const box = boardRef.current!.getBoundingClientRect()
    const x = ((e.clientX - box.left) / box.width) * 8
    const y = ((e.clientY - box.top) / box.height) * 8
    return { x, y, square: fromScreen(Math.floor(x), Math.floor(y), g.bottom) }
  }

  /** A click, tap or Enter on a square, without dragging. */
  const choose = (square: Square) => {
    if (g.selected && g.selected !== square && !isOwn(square)) g.tryMove(g.selected, square)
    else if (g.selected === square) g.select(null)
    else if (isOwn(square) && !g.status.over) g.select(square)
    else if (pieceOn.has(square)) g.tryMove(square, square) // explains why this piece can't be picked up
  }

  const onPointerDown = (e: PointerEvent) => {
    if (!playable || e.button !== 0 || !e.isPrimary) return
    const { x, y, square } = locate(e)
    if (!square) return
    if (!pieceOn.has(square) || (g.selected && !isOwn(square))) return choose(square)
    e.currentTarget.setPointerCapture(e.pointerId)
    const wasSelected = g.selected === square
    if (!wasSelected) g.select(square)
    setDrag({ from: square, startX: e.clientX, startY: e.clientY, x, y, moved: false, wasSelected })
  }

  const onPointerMove = (e: PointerEvent) => {
    if (!drag) return
    const { x, y } = locate(e)
    const moved = drag.moved || Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > DRAG_THRESHOLD
    setDrag({ ...drag, x, y, moved })
  }

  const onPointerUp = (e: PointerEvent) => {
    if (!drag) return
    const { square } = locate(e)
    setDrag(null)
    if (!drag.moved) {
      if (drag.wasSelected || !g.selected) choose(drag.from)
    } else if (square && square !== drag.from) {
      g.tryMove(drag.from, square)
    } else {
      g.select(null)
    }
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') return g.select(null)
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
    if (!step) return
    e.preventDefault()
    const { col, row } = toScreen(focused, g.bottom)
    const next = fromScreen(col + step[0], row + step[1], g.bottom)
    if (!next) return
    setFocused(next)
    boardRef.current?.querySelector<HTMLElement>(`[data-square="${next}"]`)?.focus()
  }

  const hover = drag?.moved ? fromScreen(Math.floor(drag.x), Math.floor(drag.y), g.bottom) : null

  const squares = Array.from({ length: 64 }, (_, i) => {
    const col = i % 8
    const row = i >> 3
    const square = fromScreen(col, row, g.bottom)!
    const piece = pieceOn.get(square)
    const isTarget = g.targets.includes(square)
    const capture = isTarget && (piece || (g.selected && pieceOn.get(g.selected)?.type === 'p' && g.selected[0] !== square[0]))
    const classes = [
      'square',
      (lastMove?.from === square || lastMove?.to === square) && 'is-last',
      g.selected === square && 'is-selected',
      checkSquare === square && 'is-check',
      isTarget && (capture ? 'is-capture' : 'is-target'),
      hover === square && 'is-hover',
    ]
    return (
      <button
        key={square}
        type="button"
        data-square={square}
        className={classes.filter(Boolean).join(' ')}
        style={at(col, row)}
        tabIndex={playable && focused === square ? 0 : -1}
        aria-label={`${square}${piece ? `, ${colorName(piece.color)} ${PIECE_NAME[piece.type]}` : ''}${isTarget ? ', legal move' : ''}`}
        aria-pressed={g.selected === square}
        onFocus={() => setFocused(square)}
        // detail is 0 only for keyboard and screen reader clicks; the pointer handlers deal with the rest
        onClick={(e: MouseEvent) => e.detail === 0 && playable && choose(square)}
      />
    )
  })

  return (
    <div className="board-frame">
      <div
        ref={boardRef}
        className={`board is-${style}${playable ? ' is-playable' : ''}${g.viewPly !== null ? ' is-past' : ''}`}
        style={{ backgroundImage: `url('${boardSrc(style)}')` }}
        role="group"
        aria-label="Chess board"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => setDrag(null)}
        onKeyDown={onKeyDown}
      >
        {squares}
        {capture && (
          <img
            key={`ghost-${capture.ply}`}
            src={pieceSrc(style, capture.color, capture.type)}
            alt=""
            draggable={false}
            className="capture-ghost"
            style={captureStyle!}
            onAnimationEnd={() => style === 'classic' && setCapture(null)}
          />
        )}
        {pieces.map((p) => {
          const { col, row } = toScreen(p.square, g.bottom)
          const dragged = drag?.moved && drag.from === p.square
          const x = dragged ? drag.x - 0.5 : col
          const y = dragged ? drag.y - 0.5 : row
          return (
            <img
              key={p.id}
              src={pieceSrc(style, p.color, p.type)}
              alt=""
              draggable={false}
              className={`piece${dragged ? ' is-dragged' : ''}`}
              style={{ transform: `translate(${x * 100}%, ${y * 100}%)` }}
            />
          )
        })}
        {capture && style === 'retro' && (
          <span key={`burst-${capture.ply}`} className="capture-burst" style={captureStyle!} aria-hidden="true">
            <span onAnimationEnd={() => setCapture(null)} />
          </span>
        )}
        {g.promotion && <PromotionPicker to={g.promotion.to} color={g.turn} bottom={g.bottom} onPick={g.promote} />}
      </div>
      <div className="ranks" aria-hidden="true">
        {Array.from({ length: 8 }, (_, r) => (
          <span key={r}>{fromScreen(0, r, g.bottom)![1]}</span>
        ))}
      </div>
      <div className="files" aria-hidden="true">
        {Array.from({ length: 8 }, (_, c) => (
          <span key={c}>{fromScreen(c, 0, g.bottom)![0]}</span>
        ))}
      </div>
    </div>
  )
}
