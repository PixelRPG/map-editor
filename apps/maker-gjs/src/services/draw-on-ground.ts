import type Gtk from '@girs/gtk-4.0'
import { picturesAt } from '@pixelrpg/engine'
import { type CellsAround, loadPictureSheet } from '@pixelrpg/gjs'

import { drawOnPicture } from './draw-on-picture.ts'
import type { GroundCell } from './ground-cell.ts'
import type { ProjectStore } from './project-store.ts'
import type { PictureRef } from './sheet-users.ts'

/** Draw on the picture that lies on top at `cell`, everywhere or there alone. Alone is one step of the map, with an Undo there. */
export function drawOnGround(
  store: ProjectStore,
  parent: Gtk.Widget,
  { mapId, cell, picture }: { mapId: string; cell: GroundCell; picture: PictureRef },
): Promise<void> {
  const place = {
    isStored: true,
    isThere: () => store.liesOnGround(mapId, cell, picture),
    cells: () => cellsAround(store, mapId, cell),
    onCopied: (copy: PictureRef) => void store.layOnGround(mapId, cell, picture, copy),
  }
  return drawOnPicture(store, parent, picture, { place, onClosed() {} })
}

/** The cell with the eight around it, as somebody sees them on the map; `null` for the picture that lies on top at `cell`. */
async function cellsAround(
  store: ProjectStore,
  mapId: string,
  { layerId, tileX, tileY }: GroundCell,
): Promise<CellsAround> {
  const map = store.resource?.maps.get(mapId)
  if (!map) return []
  const places = [-1, 0, 1].flatMap((down) => [-1, 0, 1].map((right) => [tileX + right, tileY + down] as const))
  const cells = places.map(([x, y]) => [...picturesAt(map, x, y)].reverse())
  const ids = [...new Set(cells.flat().map(({ spriteSetId }) => spriteSetId))]
  const load = async (id: string) => [id, await loadPictureSheet(store.resource?.spriteSets.get(id))] as const
  const sheets = new Map(await Promise.all(ids.map(load)))
  return cells.map((pictures, at) => {
    const own = at === 4 ? pictures.findLastIndex((picture) => picture.layerId === layerId) : -1
    return pictures.flatMap(({ spriteSetId, spriteId }, index) => {
      if (index === own) return [null]
      const sprite = sheets.get(spriteSetId)?.getSprite(spriteId)
      if (!sprite?.sourceTexture) return []
      const { x, y, width, height } = sprite
      return [{ texture: sprite.sourceTexture, area: { x, y, width, height } }]
    })
  })
}
