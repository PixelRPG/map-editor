import type Gtk from '@girs/gtk-4.0'
import { isClear, type Picture, type Size, tilesOfPicture } from '@pixelrpg/drawing'
import { usualAbove } from '@pixelrpg/engine'
import { presentPictureDialog } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import { drawingAround } from './drawing-around.ts'
import { keepDrawing } from './own-drawings.ts'
import { keepPiece, type PieceStore } from './own-pieces.ts'
import type { PiecePlace } from './picture-edits.ts'
import type { ProjectStore } from './project-store.ts'
import { UnfinishedDrawing } from './unfinished-drawing.ts'

interface Tiles {
  readonly columns: number
  readonly rows: number
}

/** The first is on the page at once, so nobody has to choose. */
const SIZES: readonly Tiles[] = [
  { columns: 1, rows: 1 },
  { columns: 2, rows: 1 },
  { columns: 1, rows: 2 },
  { columns: 2, rows: 2 },
  // A hut with its door in the middle, and one with a wall beside it.
  { columns: 3, rows: 3 },
  { columns: 5, rows: 4 },
]

/**
 * Let the person draw a new picture to paint maps with, of one tile or a few.
 * Each size has a page of its own, so nothing is lost by looking at another
 * one: all that was drawn is kept. `onKept` gets the last of them.
 */
export async function drawToPaint(
  store: ProjectStore,
  parent: Gtk.Widget,
  onKept: (place: PiecePlace) => void,
): Promise<void> {
  const resource = store.resource
  if (!resource) return
  const { ramps, around } = await drawingAround(store)
  // Meanwhile another game was opened, or the place that asked is gone.
  if (store.resource !== resource || !parent.get_root()) return
  const { tile } = around
  const papers = SIZES.map((tiles) => ({
    tiles,
    draft: new UnfinishedDrawing(resource.path, ['tiles', `${tiles.columns}x${tiles.rows}`]),
  }))
  const kept = new Set<Picture>()
  presentPictureDialog(parent, {
    size: tile,
    papers: papers.map(({ tiles, draft }) => ({
      tiles,
      name: nameOf(tiles),
      unfinished: draft.read({ width: tiles.columns * tile.width, height: tiles.rows * tile.height }),
    })),
    ramps,
    around,
    onDrawn: (at, picture) => papers[at].draft.write(picture),
    async onDone(pictures) {
      // It stays kept beside its own game, and the page begins with it there.
      if (store.resource !== resource) return true
      let last: PiecePlace | null = null
      for (const [at, picture] of pictures.entries()) {
        const { tiles, draft } = papers[at]
        // Kept already, where a later one could not be stored and somebody tries again.
        if (picture && !isClear(picture) && !kept.has(picture)) {
          const place = await keep(store, picture, tiles, tile)
          if (!place) return false
          kept.add(picture)
          last = place
        }
        draft.forget()
      }
      if (last && store.resource === resource) onKept(last)
      return true
    },
  })
}

// Translators: how large a picture is, across and down.
const nameOf = ({ columns, rows }: Tiles): string =>
  _('Tiles: %1$s × %2$s').replace('%1$s', String(columns)).replace('%2$s', String(rows))

async function keep(store: PieceStore, picture: Picture, { columns, rows }: Tiles, tile: Size) {
  if (columns * rows === 1) {
    const place = await keepDrawing(store, picture)
    return place && { spriteSetId: place.spriteSetId, spriteIds: [place.spriteId], columns }
  }
  const above = usualAbove(rows)
  // As with a picture somebody marks on a sheet: whoever goes behind it does not walk through its foot.
  const isFoot = (one: Picture, at: number) => above > 0 && Math.floor(at / columns) >= above && !isClear(one)
  const tiles = tilesOfPicture(picture, tile).map((one, at) => ({
    picture: one,
    like: isFoot(one, at) ? { solid: true } : undefined,
  }))
  return keepPiece(store, { tiles, columns, above })
}
