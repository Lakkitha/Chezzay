import { useEffect, useMemo, useRef, useState } from 'react'
import { canUndo, isPlayersTurn, useGame } from '../app/gameStore'
import { colorName } from '../core/board'
import type { Color } from '../core/board'
import { getOpening, shownPly } from '../app/view'
import { useReview } from '../app/review'
import { Players } from './Players'
import { MoveMark, ReviewActions, ReviewPanel, markNote, useFinishedReview } from './Review'
import { resultText } from './text'

export function ScoreSheet() {
  const game = useGame()
  const { status, undo, flip, openSetup, claimDraw, undoAllowed, soundOn, toggleSound } = game
  const claim = status.over || !isPlayersTurn(game) ? null : status.claim
  const [confirmingResign, setConfirmingResign] = useState(false)
  if (confirmingResign && status.over) setConfirmingResign(false)
  // The review takes the opening's place while it runs, and afterwards until you ask for the opening back.
  const reviewShown = useReview((s) => s.status.phase === 'running' || (s.status.phase !== 'idle' && s.open))
  return (
    <section className="sheet" aria-label="Score sheet">
      <Players />
      {reviewShown ? <ReviewPanel /> : <OpeningPanel />}
      <MoveList />
      <ReplayControls />
      {confirmingResign ? (
        <ConfirmResign onDone={() => setConfirmingResign(false)} />
      ) : status.over ? (
        <ReviewActions />
      ) : (
        <EndOptions onResign={() => setConfirmingResign(true)} />
      )}
      <div className="actions">
        {claim && (
          <button type="button" className="button is-claim" onClick={claimDraw}>
            Claim draw: {claim === 'threefold' ? 'position repeated three times' : '50 moves without progress'}
          </button>
        )}
        {undoAllowed && (
          <button type="button" className="button" onClick={undo} disabled={!canUndo(game)}>
            Undo
          </button>
        )}
        <button type="button" className="button" aria-label="Flip board" onClick={flip}>
          Flip
        </button>
        <button type="button" className="button" onClick={toggleSound}>
          {soundOn ? 'Mute' : 'Unmute'}
        </button>
        <button type="button" className="button" onClick={openSetup}>
          New game
        </button>
      </div>
    </section>
  )
}

/** Resign and offer a draw, while the game is still going. */
function EndOptions({ onResign }: { onResign(): void }) {
  const game = useGame()
  const { drawOffer, offerDraw, level } = game
  const canOffer = isPlayersTurn(game) && !drawOffer
  return (
    <div className="actions end-options">
      <button type="button" className="button" onClick={() => void offerDraw()} disabled={!canOffer}>
        {drawOffer?.computerThinking ? 'Offering a draw…' : 'Offer draw'}
      </button>
      <button type="button" className="button is-resign" onClick={onResign} disabled={!!drawOffer}>
        {level ? 'Resign' : `Resign for ${colorName(game.turn)}`}
      </button>
    </div>
  )
}

function ConfirmResign({ onDone }: { onDone(): void }) {
  const { resign, level, turn } = useGame()
  const yes = useRef<HTMLButtonElement>(null)
  useEffect(() => yes.current?.focus(), [])
  return (
    <div className="actions confirm-resign" role="group" aria-label="Confirm resignation">
      <p>{level ? 'Resign this game?' : `Resign for ${colorName(turn)}?`}</p>
      <button
        type="button"
        className="button is-resign"
        ref={yes}
        onClick={() => {
          resign()
          onDone()
        }}
      >
        Resign
      </button>
      <button type="button" className="button" onClick={onDone}>
        Keep playing
      </button>
    </div>
  )
}

function ReplayControls() {
  const game = useGame()
  const { history, viewPly, replaying, view, toggleReplay } = game
  const ply = shownPly(game)

  // The left and right arrow keys step through the moves, except where they already do something else.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as Element).closest?.('.board.is-playable, input') || e.ctrlKey || e.altKey || e.metaKey) return
      const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
      if (!step) return
      const state = useGame.getState()
      const next = shownPly(state) + step
      if (next >= 0 && next <= state.history.length) state.view(next)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const atStart = ply === 0
  const atEnd = viewPly === null
  return (
    <div className="replay" role="group" aria-label="Replay">
      <button type="button" aria-label="First position" title="First position" disabled={atStart} onClick={() => view(0)}>
        <Icon path="M6 5v14M19 5l-9 7 9 7z" />
      </button>
      <button type="button" aria-label="Previous move" title="Previous move" disabled={atStart} onClick={() => view(ply - 1)}>
        <Icon path="M16 5l-9 7 9 7z" />
      </button>
      <button type="button" className="replay-toggle" disabled={history.length === 0} onClick={toggleReplay}>
        {replaying ? 'Pause' : 'Replay'}
      </button>
      <button type="button" aria-label="Next move" title="Next move" disabled={atEnd} onClick={() => view(ply + 1)}>
        <Icon path="M8 5l9 7-9 7z" />
      </button>
      <button type="button" className="replay-live" disabled={atEnd} onClick={() => view(null)}>
        Back to game
      </button>
    </div>
  )
}

const Icon = ({ path }: { path: string }) => (
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
    <path d={path} fill="currentColor" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
  </svg>
)

function OpeningPanel() {
  const history = useGame((s) => s.history)
  const positions = useGame((s) => s.positions)
  const viewPly = useGame((s) => s.viewPly)
  const opening = useMemo(() => getOpening({ history, positions, viewPly }), [history, positions, viewPly])
  if (!opening) {
    return (
      <div className="opening is-empty" aria-live="polite">
        <p>Play a move and the opening’s name appears here.</p>
      </div>
    )
  }
  return (
    <div className="opening" aria-live="polite">
      <p className="opening-meta">
        <span className="eco" title="ECO code, from the Encyclopaedia of Chess Openings">{opening.eco}</span>
        {opening.isGambit && <span className="gambit">Gambit</span>}
        {!opening.inBook && <span className="out-of-book">Out of book</span>}
      </p>
      <h2>{opening.name}</h2>
    </div>
  )
}

function MoveList() {
  const game = useGame()
  const { history, status, level, player, viewPly, view } = game
  const who = (color: Color) => (level ? ` (${color === player ? 'you' : level.name})` : '')
  const box = useRef<HTMLDivElement>(null)
  const ply = shownPly(game)
  const review = useFinishedReview()
  useEffect(() => {
    const list = box.current
    if (!list) return
    const row = list.querySelector('.is-shown')?.closest('tr')
    if (viewPly === null) list.scrollTop = list.scrollHeight
    else list.scrollTop = row ? row.offsetTop - list.clientHeight / 2 : 0
  }, [ply, viewPly, status.over])

  const result = resultText(game)
  const rows = Array.from({ length: Math.ceil(history.length / 2) }, (_, i) => history.slice(i * 2, i * 2 + 2))
  const cell = (index: number) => {
    const move = history[index]
    const reviewed = review?.moves[index]
    const note = reviewed ? markNote(reviewed) : null
    return (
      <td className={index === ply - 1 ? 'is-shown' : undefined}>
        {move && (
          <button type="button" title={note ?? 'Show this position'} aria-label={note ? `${move.san}. ${note}` : undefined} onClick={() => view(index + 1)}>
            {move.san}
            {reviewed?.mark && <MoveMark mark={reviewed.mark} />}
          </button>
        )}
      </td>
    )
  }
  return (
    <div className="moves" ref={box} tabIndex={0} role="region" aria-label="Moves">
      <table>
        <thead>
          <tr>
            <th scope="col"><span className="visually-hidden">Move number</span></th>
            <th scope="col">White{who('w')}</th>
            <th scope="col">Black{who('b')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((_, i) => (
            <tr key={i}>
              <th scope="row">{i + 1}.</th>
              {cell(i * 2)}
              {cell(i * 2 + 1)}
            </tr>
          ))}
        </tbody>
      </table>
      {result && <p className="result">{result}</p>}
    </div>
  )
}
