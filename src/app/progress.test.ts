import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MoveRequest } from '../core/rulesEngine'
import type { Square } from '../core/board'

/** A stand-in for the engine that answers with whatever the test lines up. */
const fake = vi.hoisted(() => ({ replies: [] as string[] }))
vi.mock('../engine/opponent', () => ({
  MinimaxOpponent: class {
    async chooseMove(_: MoveRequest[]) {
      const reply = fake.replies.shift()
      return reply ? { from: reply.slice(0, 2), to: reply.slice(2, 4) } : null
    }
    async evaluate() {
      return 0
    }
    cancel() {}
  },
}))

const heard = vi.hoisted(() => [] as string[])
vi.mock('../audio/player', () => ({ playSounds: (names: string[]) => heard.push(...names) }))

import { useGame } from './gameStore'
import { useProgress } from './progress'
import { findLevel } from '../engine/levels'

const easy = findLevel('easy')
const game = () => useGame.getState()
const progress = () => useProgress.getState()
const unlockedIds = () => Object.keys(progress().record.achievements).sort()
const shown = () => progress().unlocked.map((u) => u.achievement.id)
const move = (m: string) => game().tryMove(m.slice(0, 2) as Square, m.slice(2) as Square)
const wait = () => vi.advanceTimersByTimeAsync(2000)

beforeEach(() => {
  vi.useFakeTimers()
  fake.replies = []
  heard.length = 0
  progress().reset()
})

describe('with a friend', () => {
  it('a fool’s mate counts for Black, unlocks two achievements and plays the jingle once', async () => {
    game().startGame('w', null, false)
    for (const m of ['f2f3', 'e7e5', 'g2g4', 'd8h4']) move(m)
    expect(progress().record.friend).toEqual({ white: 0, black: 1, drawn: 0 })
    expect(shown()).toEqual(['checkmate', 'quick-mate'])
    await wait()
    expect(heard.filter((s) => s === 'achievement')).toHaveLength(1)
  })

  it('a move unlocks an achievement as it is played', () => {
    game().startGame('w', null, false)
    for (const m of ['e2e4', 'a7a6', 'e4e5', 'd7d5', 'e5d6']) move(m)
    expect(unlockedIds()).toEqual(['en-passant'])
  })

  it('a game left unfinished counts for nothing', () => {
    game().startGame('w', null, false)
    move('e2e4')
    game().startGame('w', null, false)
    expect(progress().record.friend).toEqual({ white: 0, black: 0, drawn: 0 })
  })
})

describe('against the computer', () => {
  /** You play White and the computer walks into mate: 1. e4 f6 2. d4 g5 3. Qh5#. */
  const winQuickly = async (undoAllowed = false) => {
    fake.replies = ['f7f6', 'g7g5']
    game().startGame('w', easy, undoAllowed)
    move('e2e4')
    await wait()
    move('d2d4')
    await wait()
    move('d1h5')
  }

  it('a win counts for its level and unlocks it', async () => {
    await winQuickly()
    expect(game().status).toMatchObject({ result: 'checkmate', winner: 'w' })
    expect(progress().record.computer.easy).toEqual({ won: 1, drawn: 0, lost: 0 })
    expect(progress().record).toMatchObject({ streak: 1, bestStreak: 1 })
    expect(unlockedIds()).toEqual(['beat-easy', 'checkmate', 'quick-mate'])
  })

  it('a game counts once, even when its ending is undone and played again', async () => {
    await winQuickly(true)
    game().undo()
    expect(game().status.over).toBe(false)
    move('d1h5')
    expect(game().status.over).toBe(true)
    expect(progress().record.computer.easy).toEqual({ won: 1, drawn: 0, lost: 0 })
  })

  it('undoing a loss and winning instead still counts the loss, and unlocks nothing', async () => {
    fake.replies = ['f7f6', 'g7g5']
    game().startGame('w', easy, true)
    move('e2e4')
    await wait()
    game().resign()
    expect(progress().record.computer.easy).toEqual({ won: 0, drawn: 0, lost: 1 })
    game().undo() // takes back the resignation
    move('d2d4')
    await wait()
    move('d1h5')
    expect(game().status).toMatchObject({ result: 'checkmate', winner: 'w' })
    expect(progress().record.computer.easy).toEqual({ won: 0, drawn: 0, lost: 1 })
    expect(unlockedIds()).toEqual([])
  })

  it('the computer taking your queen doesn’t make you a Queen Hunter', async () => {
    fake.replies = ['d7d5', 'c8g4']
    game().startGame('w', easy, false)
    move('e2e4') // 1... d5
    await wait()
    move('d1g4') // 2... Bxg4
    await wait()
    expect(game().history.at(-1)).toMatchObject({ color: 'b', captured: 'q' })
    expect(unlockedIds()).toEqual([])
  })

  it('a resignation ends the winning run', async () => {
    await winQuickly()
    game().startGame('w', easy, false)
    game().resign()
    expect(progress().record).toMatchObject({ streak: 0, bestStreak: 1 })
  })
})

it('erasing the record clears everything', async () => {
  game().startGame('w', null, false)
  for (const m of ['f2f3', 'e7e5', 'g2g4', 'd8h4']) move(m)
  progress().reset()
  expect(progress().record.friend).toEqual({ white: 0, black: 0, drawn: 0 })
  expect(unlockedIds()).toEqual([])
  expect(progress().unlocked).toEqual([])
})
