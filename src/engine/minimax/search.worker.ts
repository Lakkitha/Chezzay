// Runs the search in the background, so the board stays smooth while the computer thinks.
// It receives the moves played so far and the level's limits, and sends back one move.
import { Position, fromUci, toUci } from './position'
import { Searcher } from './search'
import type { SearchLimits } from './search'

export interface SearchRequest {
  id: number
  moves: string[]
  limits: SearchLimits
}

export interface SearchReply {
  id: number
  move: string | null
  error?: string
}

self.onmessage = (e: MessageEvent<SearchRequest>) => {
  const { id, moves, limits } = e.data
  let reply: SearchReply
  try {
    const position = Position.start()
    for (const uci of moves) {
      const move = fromUci(position, uci)
      if (move === null) throw new Error(`Not a legal move here: ${uci}`)
      position.make(move)
    }
    reply = { id, move: toUci(new Searcher(position).search(limits).move) }
  } catch (error) {
    reply = { id, move: null, error: String(error) }
  }
  self.postMessage(reply)
}
