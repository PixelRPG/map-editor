import type Gtk from '@girs/gtk-4.0'
import { DrawingError, drawingOf, groundWithEdge, pictureOf, withEdge } from '@pixelrpg/drawing'
import { presentNewGround } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import { drawPicture } from './draw-picture.ts'
import { tileSize } from './drawing-around.ts'
import { freeGroundName, type GroundPlace, keepGround } from './own-grounds.ts'
import type { ProjectStore } from './project-store.ts'

interface WhoAsks {
  /** Told once it is in the game. */
  onKept(ground: GroundPlace): void
  /** Say why there can be none. */
  say(words: string): void
}

/**
 * Let the person draw one tile of a ground, and say what it is called and what edge it has: the app makes all its
 * pieces. Whoever closes the question is back at the drawing.
 */
export async function drawNewGround(store: ProjectStore, parent: Gtk.Widget, { onKept, say }: WhoAsks): Promise<void> {
  const { width, height } = tileSize(store)
  // Its pieces are made of quarters of a tile.
  if (width % 2 || height % 2) {
    say(_('The tiles of this game have an odd size. They cannot get edges.'))
    return
  }
  let kept: GroundPlace | null = null
  const title = _('Your own ground')
  await drawPicture(store, parent, () => kept && onKept(kept), {
    title,
    id: 'ground',
    isGround: true,
    pictures: [{ name: title }],
    async keep([picture], { ground }) {
      if (!picture) return null
      try {
        const tile = drawingOf(picture)
        // Translators: what a ground is called that somebody drew and gave no name.
        const name = freeGroundName(store, _('My ground'))
        const look = {
          name,
          ground,
          pictureOf: (edge: Parameters<typeof withEdge>[1]) => pictureOf(withEdge(tile, edge)),
        }
        const answer = await presentNewGround(parent, look)
        if (!answer) return null
        kept = await keepGround(store, { pieces: groundWithEdge(tile, answer.edge), name: answer.name })
        return kept && { spriteSetId: kept.spriteSetId, spriteId: 0 }
      } catch (error) {
        if (!(error instanceof DrawingError)) throw error
        say(_('It has too many colours for a ground. Use fewer.'))
        return null
      }
    },
  })
}
