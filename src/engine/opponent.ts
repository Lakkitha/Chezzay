// The computer opponent: our own minimax engine, running in a background worker on this device.
import type { PromotionPiece, Square } from '../core/board'
import type { MoveRequest } from '../core/rulesEngine'
import type { Level } from './levels'
import type { SearchReply, SearchRequest } from './minimax/search.worker'
import workerUrl from './minimax/search.worker?worker&url'

export interface Opponent {
  /** Resolves to null if the search was cancelled. Rejects if the engine can't run. */
  chooseMove(history: MoveRequest[], level: Level): Promise<MoveRequest | null>
  cancel(): void
}

/** Far longer than any level takes. */
const GIVE_UP_MS = 30_000

const toUci = (m: MoveRequest) => m.from + m.to + (m.promotion ?? '')

/**
 * Starts the worker from a blob so that it inherits the Content Security Policy in index.html.
 * A worker started straight from a file would follow its own rules instead.
 * The blob then loads the engine's code, which the policy allows only from this app itself ('self').
 */
function startWorker(): Worker {
  const url = new URL(workerUrl, location.href).href
  const blob = new Blob([`import ${JSON.stringify(url)}`], { type: 'text/javascript' })
  return new Worker(URL.createObjectURL(blob), { type: 'module' })
}

export class MinimaxOpponent implements Opponent {
  private worker: Worker | null = null
  private nextId = 0
  private pending: { id: number; resolve(move: MoveRequest | null): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> } | null = null

  chooseMove(history: MoveRequest[], level: Level) {
    this.cancel()
    return new Promise<MoveRequest | null>((resolve, reject) => {
      const id = ++this.nextId
      const timer = setTimeout(() => this.fail('The engine did not answer in time.'), GIVE_UP_MS)
      this.pending = { id, resolve, reject, timer }
      try {
        this.worker ??= this.start()
        const request: SearchRequest = { id, moves: history.map(toUci), limits: level.engine }
        this.worker.postMessage(request)
      } catch (error) {
        this.fail(String(error))
      }
    })
  }

  /** A search can't be interrupted from outside, so cancelling throws the worker away. */
  cancel() {
    if (!this.pending) return
    clearTimeout(this.pending.timer)
    this.pending.resolve(null)
    this.pending = null
    this.worker?.terminate()
    this.worker = null
  }

  private start() {
    const worker = startWorker()
    worker.onmessage = (e: MessageEvent<SearchReply>) => {
      const { id, move, error } = e.data
      if (!this.pending || this.pending.id !== id) return
      if (error || !move) return this.fail(error ?? 'The engine found no move.')
      const { resolve, timer } = this.pending
      clearTimeout(timer)
      this.pending = null
      resolve({
        from: move.slice(0, 2) as Square,
        to: move.slice(2, 4) as Square,
        promotion: (move[4] as PromotionPiece | undefined) || undefined,
      })
    }
    worker.onerror = (e) => this.fail(e.message || 'The engine stopped.')
    return worker
  }

  private fail(message: string) {
    this.worker?.terminate()
    this.worker = null
    const pending = this.pending
    this.pending = null
    if (!pending) return
    clearTimeout(pending.timer)
    pending.reject(new Error(message))
  }
}
