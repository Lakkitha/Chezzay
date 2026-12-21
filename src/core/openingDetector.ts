// Names the opening by looking up positions, so different move orders reach the same name.
export type OpeningsTable = Record<string, [eco: string, name: string]>

export interface Opening {
  eco: string
  name: string
  isGambit: boolean
  /** False once the game has moved past the last named position. */
  inBook: boolean
}

/** `positions` runs from the start of the game to now; the last named one wins. */
export function detectOpening(positions: string[], table: OpeningsTable): Opening | null {
  for (let i = positions.length - 1; i >= 0; i--) {
    const hit = table[positions[i]]
    if (hit) {
      const [eco, name] = hit
      return { eco, name, isGambit: /gambit/i.test(name), inBook: i === positions.length - 1 }
    }
  }
  return null
}
