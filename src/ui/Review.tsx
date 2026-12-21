// Post-game review on the score sheet: the button, the panel with each side's marks, and the marks themselves.
import { useState } from 'react'
import type { MouseEvent } from 'react'
import { useGame } from '../app/gameStore'
import { MATE_WORTH, isMate, useReview, worth } from '../app/review'
import type { GameReview, Mark, MoveReview } from '../app/review'
import { shownPly } from '../app/view'
import { colorName } from '../core/board'
import type { Color } from '../core/board'
import './Review.css'

const MARK_NAME: Record<Mark, string> = { '??': 'Blunder', '?': 'Mistake', '?!': 'Inaccuracy', '!': 'Good move' }
const MARK_PLURAL: Record<Mark, string> = { '??': 'Blunders', '?': 'Mistakes', '?!': 'Inaccuracies', '!': 'Good moves' }
const MARK_CLASS: Record<Mark, string> = { '??': 'is-blunder', '?': 'is-mistake', '?!': 'is-inaccuracy', '!': 'is-good' }
const MARKS: Mark[] = ['??', '?', '?!', '!']

/** "18." for White's move, "18..." for Black's. */
const moveNumber = (ply: number) => `${Math.ceil(ply / 2)}${ply % 2 ? '.' : '...'}`

/** The finished review, or null. */
export const useFinishedReview = () => useReview((s) => (s.status.phase === 'done' ? s.status.review : null))

/** The tooltip for a marked move, such as "Blunder. Best was 18. Rd1." Null for unmarked moves. */
export function markNote(m: MoveReview): string | null {
  if (!m.mark) return null
  if (m.mark === '!') return m.good === 'punish' ? 'Good move. It punishes the mistake.' : 'Good move. Every other move was clearly worse.'
  return `${MARK_NAME[m.mark]}.${m.bestSan ? ` Best was ${moveNumber(m.ply)} ${m.bestSan}.` : ''}`
}

/** What the engine thought of a move, in a sentence. */
function moveComment(m: MoveReview): string {
  const played = `${moveNumber(m.ply)} ${m.san}`
  if (m.forced) return `${played}: the only legal move.`
  if (m.mark) return `${played}${m.mark} ${markNote(m)}`
  if (m.playedBest || !m.bestSan) return `${played}: the engine’s choice too.`
  return `${played}: fine. The engine preferred ${moveNumber(m.ply)} ${m.bestSan}.`
}

export function MoveMark({ mark }: { mark: Mark }) {
  return (
    <span className={`review-mark ${MARK_CLASS[mark]}`} aria-hidden="true">
      {mark}
    </span>
  )
}

/** The review's button in the score sheet's actions, once the game is over. */
export function ReviewActions() {
  const hasMoves = useGame((s) => s.history.length > 0)
  const { status, open, start, cancel, setOpen } = useReview()
  const running = status.phase === 'running'
  const label = running ? 'Cancel' : status.phase === 'done' ? (open ? 'Show opening' : 'Show review') : status.phase === 'failed' ? 'Try again' : 'Review game'
  const act = () => {
    if (running) cancel()
    else if (status.phase === 'done') setOpen(!open)
    else start()
  }
  return (
    <div className="actions review-actions">
      {running && (
        <span className="review-progress-text">
          Reviewing… {status.done} / {status.total}
        </span>
      )}
      {/* One button whose job changes, so focus stays put as the review moves along. */}
      <button type="button" className="button" onClick={act} disabled={!hasMoves} aria-label={running ? 'Cancel review' : undefined}>
        {label}
      </button>
      <span className="visually-hidden" role="status">
        {running ? 'Reviewing the game.' : status.phase === 'done' ? 'Review done.' : status.phase === 'failed' ? 'The review stopped.' : ''}
      </span>
    </div>
  )
}

/** Shown in place of the opening's name while there is a review to see. */
export function ReviewPanel() {
  const status = useReview((s) => s.status)
  if (status.phase === 'idle') return null
  if (status.phase === 'running') {
    return (
      <div className="review">
        <h2>Reviewing the game</h2>
        <p className="review-lead">The engine goes through every move and marks the ones that mattered.</p>
        <progress className="review-progress" max={status.total} value={status.done} aria-label="Review progress" />
      </div>
    )
  }
  if (status.phase === 'failed') {
    return (
      <div className="review">
        <h2>Review stopped</h2>
        <p className="review-lead">{status.message} Try again, or carry on without it.</p>
      </div>
    )
  }
  return <Finished review={status.review} />
}

function Finished({ review }: { review: GameReview }) {
  const ply = useGame(shownPly)
  const viewed = review.moves[ply - 1]
  return (
    <div className="review">
      <h2 className="visually-hidden">Game review</h2>
      <table className="review-summary">
        <thead>
          <tr>
            <th scope="col">
              <span className="visually-hidden">Side</span>
            </th>
            {MARKS.map((mark) => (
              <th scope="col" key={mark} title={MARK_PLURAL[mark]}>
                <MoveMark mark={mark} />
                <span className="visually-hidden">{MARK_PLURAL[mark]}</span>
              </th>
            ))}
            <th scope="col" title="Average loss per move, in hundredths of a pawn">
              Avg. loss
            </th>
          </tr>
        </thead>
        <tbody>
          {(['w', 'b'] as Color[]).map((color) => (
            <tr key={color}>
              <th scope="row">{colorName(color)}</th>
              {MARKS.map((mark) => (
                <td key={mark} className={review.summary[color].marks[mark] ? undefined : 'is-zero'}>
                  {review.summary[color].marks[mark]}
                </td>
              ))}
              <td>{review.summary[color].averageLoss}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ScoreLine white={review.white} moves={review.moves} ply={ply} />
      <p className="review-note" aria-live="polite">
        {viewed ? moveComment(viewed) : 'Pick a move to see what the engine thought of it.'}
      </p>
    </div>
  )
}

const WIDTH = 300
const HEIGHT = 44

function scoreText(score: number) {
  if (isMate(score)) return score > 0 ? 'White can force mate' : 'Black can force mate'
  const pawns = Math.abs(score / 100).toFixed(1)
  if (pawns === '0.0') return 'Level'
  return `${score > 0 ? 'White' : 'Black'} +${pawns}`
}

/** White’s advantage over the game, on the same curve as the marks, so small edges show and mates sit at the ends. Click to see that position. */
function ScoreLine({ white, moves, ply }: { white: number[]; moves: MoveReview[]; ply: number }) {
  const view = useGame((s) => s.view)
  const [hover, setHover] = useState<number | null>(null)
  const last = white.length - 1
  if (last < 1) return null
  const x = (i: number) => (i / last) * WIDTH
  const y = (score: number) => HEIGHT / 2 - (worth(score) / MATE_WORTH) * (HEIGHT / 2 - 2)
  const line = white.map((s, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(s).toFixed(1)}`).join('')
  const area = `${line}L${WIDTH} ${HEIGHT / 2}L0 ${HEIGHT / 2}Z`
  const plyAt = (e: MouseEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    return Math.max(0, Math.min(last, Math.round(((e.clientX - box.left) / box.width) * last)))
  }
  const shown = hover ?? ply
  const move = moves[shown - 1]
  return (
    <figure className="review-line">
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none"
        role="img"
        aria-label="Score over the game, from White’s side. Use the move list to step through it."
        onClick={(e) => view(plyAt(e))}
        onMouseMove={(e) => setHover(plyAt(e))}
        onMouseLeave={() => setHover(null)}
      >
        <path className="review-line-area" d={area} />
        <line className="review-line-zero" x1="0" x2={WIDTH} y1={HEIGHT / 2} y2={HEIGHT / 2} />
        <path className="review-line-score" d={line} />
        <line className="review-line-now" x1={x(shown)} x2={x(shown)} y1="0" y2={HEIGHT} />
      </svg>
      <figcaption aria-hidden="true">
        <span>{move ? `${moveNumber(shown)} ${move.san}` : 'Start'}</span>
        <span>{scoreText(white[shown])}</span>
      </figcaption>
    </figure>
  )
}
