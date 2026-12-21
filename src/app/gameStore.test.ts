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

import { canUndo, computerAcceptsDraw, useGame } from './gameStore'
import { findControl, timeLeft } from './clock'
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

describe('chess clock', () => {
  const start = (control: string, undoAllowed = false) => game().startGame('w', null, undoAllowed, findControl(control))
  const left = (color: 'w' | 'b') => timeLeft(game().clock!, color, performance.now())
  const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms)

  it('is only for two players', () => {
    game().startGame('w', easy, false, findControl('5+0'))
    expect(game().clock).toBeNull()
    game().startGame('w', null, false)
    expect(game().clock).toBeNull()
  })

  it('waits for White’s first move, then runs for the side to move', async () => {
    start('5+0')
    await tick(30_000)
    expect(left('w')).toBe(300_000)
    move('e2e4')
    await tick(5000)
    expect(left('b')).toBe(295_000)
    expect(left('w')).toBe(300_000)
  })

  it('gives the mover its increment', async () => {
    start('3+2')
    move('e2e4')
    await tick(4000)
    move('e7e5')
    expect(left('w')).toBe(182_000)
    expect(left('b')).toBe(178_000)
  })

  it('keeps running while looking back and during a draw offer', async () => {
    start('5+0')
    move('e2e4')
    game().view(0)
    void game().offerDraw()
    await tick(10_000)
    expect(left('b')).toBe(290_000)
  })

  it('ends the game when a flag falls, with a warning first', async () => {
    start('1+0')
    move('e2e4')
    heard.length = 0
    await tick(50_000)
    expect(heard).toEqual(['low-time'])
    await tick(10_000)
    expect(game().status).toEqual({ over: true, result: 'timeout', winner: 'w' })
    expect(statusText(game())).toBe('Black’s time ran out. White wins.')
    expect(heard).toEqual(['low-time', 'win'])
    expect(game().clock?.running).toBeNull()
  })

  it('warns each side only once', async () => {
    start('1+0')
    move('e2e4')
    await tick(55_000)
    move('e7e5')
    move('d2d4')
    heard.length = 0
    await tick(1000)
    expect(heard).toEqual([])
  })

  it('stops when the game ends another way', async () => {
    start('5+0')
    move('e2e4')
    await tick(1000)
    game().resign()
    await tick(10_000)
    expect(left('b')).toBe(299_000)
  })

  it('pausing holds the clocks and refuses moves', async () => {
    start('5+0')
    move('e2e4')
    await tick(1000)
    game().toggleClockPause()
    await tick(600_000)
    move('e7e5')
    expect(game().notice?.text).toBe('The clocks are paused.')
    expect(sans()).toBe('e4')
    expect(game().status.over).toBe(false)
    expect(left('b')).toBe(299_000)
    game().toggleClockPause()
    await tick(1000)
    move('e7e5')
    expect(sans()).toBe('e4 e5')
    expect(left('b')).toBe(298_000)
  })

  it('pauses by itself on the start screen', async () => {
    start('5+0')
    move('e2e4')
    game().openSetup()
    await tick(600_000)
    game().resume()
    expect(game().clock?.paused).toBe(true)
    expect(left('b')).toBe(300_000)
  })

  it('undo puts both clocks back as they were before the move', async () => {
    start('3+2', true)
    move('e2e4')
    await tick(5000)
    move('e7e5')
    await tick(7000)
    game().undo()
    expect(sans()).toBe('e4')
    expect(left('w')).toBe(182_000)
    expect(left('b')).toBe(175_000)
    await tick(1000)
    expect(left('b')).toBe(174_000)
    game().undo()
    expect(game().clock).toMatchObject({ running: null, left: { w: 180_000, b: 180_000 } })
  })

  it('a flag fall cannot be undone', async () => {
    start('1+0', true)
    move('e2e4')
    await tick(60_000)
    expect(canUndo(game())).toBe(false)
    game().undo()
    expect(game().status).toMatchObject({ result: 'timeout' })
    expect(sans()).toBe('e4')
  })

  it('a flag that fell unnoticed ends the game on the next move', () => {
    start('1+0')
    move('e2e4')
    // A minute passes, but the timer never got to run.
    vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 61_000)
    move('e7e5')
    vi.mocked(performance.now).mockRestore()
    expect(sans()).toBe('e4')
    expect(game().status).toMatchObject({ result: 'timeout', winner: 'w' })
  })

  it('is saved with the game, and the time away doesn’t count', async () => {
    const stored = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => stored.get(k) ?? null,
      setItem: (k: string, v: string) => stored.set(k, v),
    })
    start('3+2', true)
    move('e2e4')
    await tick(5000)
    move('e7e5')
    await tick(3000)
    game().toggleClockPause()
    game().toggleClockPause()
    await tick(60_000) // the page is closed here
    vi.resetModules()
    const reloaded = (await import('./gameStore')).useGame
    const clock = reloaded.getState().clock!
    expect(reloaded.getState().history.map((m) => m.san)).toEqual(['e4', 'e5'])
    expect(timeLeft(clock, 'w', performance.now())).toBe(179_000)
    expect(timeLeft(clock, 'b', performance.now())).toBe(177_000)
    reloaded.getState().undo()
    expect(timeLeft(reloaded.getState().clock!, 'b', performance.now())).toBe(175_000)
    reloaded.getState().startGame('w', null, false)
    vi.unstubAllGlobals()
  })

  it('loads saves without a clock', async () => {
    const save = { version: 1, bottom: 'w', moves: [{ from: 'e2', to: 'e4' }], drawClaimed: false }
    vi.stubGlobal('localStorage', { getItem: (k: string) => (k.endsWith('game') ? JSON.stringify(save) : null), setItem() {} })
    vi.resetModules()
    const reloaded = (await import('./gameStore')).useGame
    expect(reloaded.getState()).toMatchObject({ clock: null, screen: 'game' })
    vi.unstubAllGlobals()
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
