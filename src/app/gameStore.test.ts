import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MoveRequest } from '../core/rulesEngine'
import type { Square } from '../core/board'

/** A stand-in for the engine that answers with whatever the test lines up. */
const fake = vi.hoisted(() => ({ replies: [] as (string | Error)[], asked: [] as string[], cancels: 0, score: 0 }))
vi.mock('../engine/opponent', () => ({
  MinimaxOpponent: class {
    async chooseMove(history: MoveRequest[]) {
      fake.asked.push(history.map((m) => m.from + m.to).join(' '))
      const reply = fake.replies.shift()
      if (reply instanceof Error) throw reply
      return reply ? { from: reply.slice(0, 2), to: reply.slice(2, 4) } : null
    }
    /** The score for the side to move, which is you when you offer a draw. */
    async evaluate() {
      return fake.score
    }
    cancel() {
      fake.cancels++
    }
  },
}))

const heard = vi.hoisted(() => [] as string[])
vi.mock('../audio/player', () => ({ playSounds: (names: string[]) => heard.push(...names) }))

import { computerAcceptsDraw, useGame } from './gameStore'
import { resultText, statusText } from '../ui/text'
import { getOpening, getView } from './view'
import { SOUNDS } from '../audio/sounds'
import { findLevel } from '../engine/levels'

const easy = findLevel('easy')
const game = () => useGame.getState()
const sans = () => game().history.map((m) => m.san).join(' ')
const move = (m: string) => game().tryMove(m.slice(0, 2) as Square, m.slice(2) as Square)
const wait = () => vi.advanceTimersByTimeAsync(1000)

beforeEach(() => {
  vi.useFakeTimers()
  fake.replies = []
  fake.asked = []
  heard.length = 0
})

describe('against the computer', () => {
  it('answers your move, and only sees the moves played', async () => {
    fake.replies = ['e7e5']
    game().startGame('w', easy, true)
    move('e2e4')
    expect(sans()).toBe('e4')
    await wait()
    expect(sans()).toBe('e4 e5')
    expect(fake.asked).toEqual(['e2e4'])
  })

  it('moves first when you play Black', async () => {
    fake.replies = ['d2d4']
    game().startGame('b', easy, true)
    await wait()
    expect(sans()).toBe('d4')
    expect(game()).toMatchObject({ bottom: 'b', turn: 'b' })
  })

  it('does not let you move its pieces or play out of turn', async () => {
    game().startGame('w', easy, true)
    move('e7e5')
    expect(game().notice?.text).toBe('You can only move your own pieces.')
    move('e2e4')
    move('d2d4')
    expect(game().notice?.text).toBe('It’s Black’s turn.')
    expect(sans()).toBe('e4')
  })

  it('undo takes back your move and its reply', async () => {
    fake.replies = ['e7e5']
    game().startGame('w', easy, true)
    move('e2e4')
    await wait()
    game().undo()
    expect(game()).toMatchObject({ history: [], turn: 'w' })
  })

  it('undo while it is thinking drops the late reply', async () => {
    fake.replies = ['e7e5']
    game().startGame('w', easy, true)
    move('e2e4')
    game().undo()
    await wait()
    expect(sans()).toBe('')
  })

  it('undo never removes its opening move when you play Black', async () => {
    fake.replies = ['d2d4']
    game().startGame('b', easy, true)
    await wait()
    game().undo()
    expect(sans()).toBe('d4')
  })

  it('leaving for the start screen and coming back asks again', async () => {
    fake.replies = ['e7e5', 'c7c5']
    game().startGame('w', easy, true)
    move('e2e4')
    game().openSetup()
    await wait()
    expect(sans()).toBe('e4')
    game().resume()
    await wait()
    expect(sans()).toBe('e4 c5')
  })

  it('reports an engine failure and can try again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    fake.replies = [new Error('no engine'), 'e7e5']
    game().startGame('w', easy, true)
    move('e2e4')
    await wait()
    expect(game().engineFailed).toBe(true)
    game().retryComputer()
    await wait()
    expect(game().engineFailed).toBe(false)
    expect(sans()).toBe('e4 e5')
  })
})

it('two players: the computer stays out of it', async () => {
  game().startGame('b', null, true)
  move('e2e4')
  move('e7e5')
  await wait()
  expect(sans()).toBe('e4 e5')
  expect(fake.asked).toEqual([])
})

describe('resigning and draw offers', () => {
  it('against the computer, you resign and it wins', () => {
    game().startGame('w', easy, true)
    heard.length = 0
    game().resign()
    expect(game().status).toEqual({ over: true, result: 'resignation', winner: 'b' })
    expect(statusText(game())).toBe('You resigned. The computer wins.')
    expect(resultText(game())).toBe('0–1')
    expect(heard).toEqual(['lose'])
  })

  it('two players: the side to move resigns', () => {
    game().startGame('w', null, false)
    move('e2e4')
    game().resign()
    expect(game().status).toMatchObject({ result: 'resignation', winner: 'w' })
    expect(statusText(game())).toBe('Black resigns. White wins.')
  })

  it('undo takes back a resignation first', () => {
    game().startGame('w', null, true)
    move('e2e4')
    game().resign()
    game().undo()
    expect(game().status.over).toBe(false)
    expect(sans()).toBe('e4')
  })

  it('two players: the other side accepts or declines', () => {
    game().startGame('w', null, false)
    move('e2e4')
    void game().offerDraw()
    expect(game().drawOffer).toEqual({ by: 'b', computerThinking: false })
    game().answerDraw(false)
    expect(game()).toMatchObject({ drawOffer: null, status: { over: false } })
    expect(game().notice?.text).toBe('White declines the draw.')
    void game().offerDraw()
    game().answerDraw(true)
    expect(game().status).toEqual({ over: true, result: 'draw', reason: 'agreement' })
    expect(resultText(game())).toBe('½–½')
  })

  it('two players: moving withdraws the offer', () => {
    game().startGame('w', null, false)
    void game().offerDraw()
    move('e2e4')
    expect(game().drawOffer).toBeNull()
  })

  it('the computer accepts when it is worse, and declines early on when it is level', async () => {
    game().startGame('w', easy, false)
    fake.score = 0
    void game().offerDraw()
    expect(game().drawOffer).toEqual({ by: 'w', computerThinking: true })
    await wait()
    expect(game()).toMatchObject({ drawOffer: null, status: { over: false } })
    expect(game().notice?.text).toBe('The computer declines your draw offer.')

    fake.score = 300 // you are three pawns up, so the computer is three pawns down
    void game().offerDraw()
    await wait()
    expect(game().status).toEqual({ over: true, result: 'draw', reason: 'agreement' })
    expect(statusText(game())).toBe('Draw agreed.')
  })

  it('the computer takes a level draw after move 20, but never one it is winning', () => {
    expect(computerAcceptsDraw(0, 39)).toBe(false)
    expect(computerAcceptsDraw(0, 40)).toBe(true)
    expect(computerAcceptsDraw(60, 80)).toBe(false)
    expect(computerAcceptsDraw(-150, 2)).toBe(true)
  })
})

describe('undo is chosen before the game', () => {
  it('does nothing when it was not allowed', () => {
    game().startGame('w', null, false)
    move('e2e4')
    game().undo()
    expect(sans()).toBe('e4')
  })
})

describe('looking back and replaying', () => {
  const start = () => {
    game().startGame('w', null, false)
    for (const m of ['e2e4', 'e7e5', 'f2f4', 'e5f4']) move(m)
    heard.length = 0
  }
  const onBoard = (square: string) => getView(game()).pieces.find((p) => p.square === square)

  it('shows an earlier position and its opening, without touching the game', () => {
    start()
    game().view(3)
    expect(onBoard('f4')).toMatchObject({ color: 'w', type: 'p' })
    expect(getOpening(game())?.name).toBe("King's Gambit")
    expect(sans()).toBe('e4 e5 f4 exf4')
    game().view(null)
    expect(game().viewPly).toBeNull()
    expect(onBoard('f4')).toMatchObject({ color: 'b' })
  })

  it('plays the game through with its sounds and ends on the live game', async () => {
    start()
    game().toggleReplay()
    expect(game()).toMatchObject({ viewPly: 0, replaying: true })
    await vi.advanceTimersByTimeAsync(2000)
    expect(game().viewPly).toBe(2)
    await vi.advanceTimersByTimeAsync(5000)
    expect(game()).toMatchObject({ viewPly: null, replaying: false })
    expect(heard).toEqual(['move-p', 'move-p', 'move-p', 'capture-p'])
  })

  it('pauses, and picks up from there', async () => {
    start()
    game().toggleReplay()
    await vi.advanceTimersByTimeAsync(1000)
    game().toggleReplay()
    await vi.advanceTimersByTimeAsync(5000)
    expect(game()).toMatchObject({ viewPly: 1, replaying: false })
    game().toggleReplay()
    await vi.advanceTimersByTimeAsync(1000)
    expect(game().viewPly).toBe(2)
  })

  it('keeps showing the past when the computer moves, in silence', async () => {
    fake.replies = ['e7e5']
    game().startGame('w', easy, false)
    move('e2e4')
    game().view(0)
    heard.length = 0
    await wait()
    expect(sans()).toBe('e4 e5')
    expect(game().viewPly).toBe(0)
    expect(heard).toEqual([])
  })
})

describe('sounds', () => {
  const hear = (moves: string) => {
    game().startGame('w', null, false)
    const all = moves.split(' ')
    for (const m of all.slice(0, -1)) move(m)
    heard.length = 0
    move(all.at(-1)!)
    return heard.join(' ')
  }
  it.each([
    ['e2e4', 'move-p'],
    ['g1f3', 'move-n'],
    ['e2e4 e7e5 f1c4', 'move-b'],
    ['a2a4 a7a5 a1a3', 'move-r'],
    ['e2e4 e7e5 d1h5', 'move-q'],
    ['e2e4 e7e5 e1e2', 'move-k'],
    ['e2e4 d7d5 e4d5', 'capture-p'],
    ['e2e4 d7d5 e4d5 d8d5 b1c3 a7a6 c3d5', 'capture-q'],
    ['e2e4 a7a6 e4e5 d7d5 e5d6', 'en-passant'],
    ['e2e4 e7e5 g1f3 g8f6 f1e2 f8e7 e1g1', 'castle'],
    ['e2e4 d7d5 f1b5', 'move-b check'],
    ['f2f3 e7e5 g2g4 d8h4', 'move-q win'],
    ['e2e5', 'refused'],
  ])('%s', (moves, expected) => expect(hear(moves)).toBe(expected))

  it('gives every event its own sound', () => {
    const tunes = Object.values(SOUNDS).map((s) => JSON.stringify(s))
    expect(new Set(tunes).size).toBe(tunes.length)
  })

  it('stays silent when muted', () => {
    game().startGame('w', null, false)
    game().toggleSound()
    heard.length = 0
    move('e2e4')
    expect(heard).toEqual([])
    game().toggleSound()
  })
})
