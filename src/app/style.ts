// Which look the pieces and board have: the smooth classic set or the retro arcade set.
// Both are made in Blender (Blender-work/). Kept apart from the other settings so starting a game,
// which rewrites those, never resets it.
import { create } from 'zustand'
import type { Color, PieceType } from '../core/board'

export type SetStyle = 'classic' | 'retro'

export const SET_STYLES: { id: SetStyle; name: string }[] = [
  { id: 'classic', name: 'Classic' },
  { id: 'retro', name: 'Retro arcade' },
]

const KEY = 'localized-chess/style'

function load(): SetStyle {
  try {
    return localStorage.getItem(KEY) === 'retro' ? 'retro' : 'classic'
  } catch {
    return 'classic'
  }
}

interface StyleState {
  style: SetStyle
  setStyle(style: SetStyle): void
}

export const useSetStyle = create<StyleState>((set) => ({
  style: load(),
  setStyle(style) {
    set({ style })
    try {
      localStorage.setItem(KEY, style)
    } catch {
      // Storage blocked: the choice lasts until the page is reloaded.
    }
  },
}))

const base = (style: SetStyle) => (style === 'retro' ? '/retro' : '')

export const pieceSrc = (style: SetStyle, color: Color, type: PieceType) => `${base(style)}/pieces/${color}${type}.png`
export const boardSrc = (style: SetStyle) => `${base(style)}/board.png`

/** Shorthand for components: the image for a piece in the chosen style. */
export function usePieceSrc() {
  const style = useSetStyle((s) => s.style)
  return (color: Color, type: PieceType) => pieceSrc(style, color, type)
}
