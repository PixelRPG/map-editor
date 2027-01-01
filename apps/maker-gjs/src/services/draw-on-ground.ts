import type Gtk from '@girs/gtk-4.0'
import { picturesAt } from '@pixelrpg/engine'
import type { CellsAround } from '@pixelrpg/gjs'

import { copyPicture, copyPiece } from './copy-picture.ts'
import { drawOn, type PlaceOfPicture } from './draw-on-picture.ts'
import { type Exchange, type GroundCell, type LyingTile, tilesStanding } from './ground-cell.ts'
import { tilesOf } from './picture-edits.ts'
import type { ProjectStore } from './project-store.ts'
import { sheetNow } from './sheet-now.ts'
import type { PictureRef, PieceRef } from './sheet-users.ts'
import { wholePicture } from './whole-picture.ts'

export interface GroundPicture {
  readonly mapId: string
  readonly cell: GroundCell
  /** The one that lies on top there. */
  readonly picture: PictureRef
  /** Just this tile, also where it is a part of a larger picture. */
  readonly isAlone?: boolean
}

/** Draw on the picture that lies on top at `cell`, everywhere or there alone. Alone is one step of the map, with an Undo there. */
export async function drawOnGround(
  store: ProjectStore,
  parent: Gtk.Widget,
  { mapId, cell, picture, isAlone = false }: GroundPicture,
  onClosed?: Parameters<typeof drawOn>[4],
): Promise<void> {
  if (!store.liesOnGround(mapId, cell, picture)) return
  const { spriteSetId, spriteId } = picture
  const sheet = store.resource?.spriteSets.get(spriteSetId)
  const map = store.resource?.maps.get(mapId)?.mapData
  const whole = sheet?.data && map && !isAlone ? wholePicture({ data: sheet.data, path: sheet.path }, picture) : null
  const tiles = whole && map ? tilesStanding(map, cell, picture, whole) : [{ cell, at: 0 }]
  const piece: PieceRef = whole ?? { spriteSetId, spriteIds: [spriteId], columns: 1 }
  const place: PlaceOfPicture = {
    isStored: true,
    isPart: tiles.length < piece.spriteIds.length,
    isOnMap: true,
    isThere: () => store.liesOnGround(mapId, cell, picture),
    async copy() {
      const copy = whole ? await copyPiece(store, whole) : await copyPicture(store, picture)
      if (!copy) return null
      const own = tilesOf(copy)
      const exchanges = tiles.map(
        ({ cell, at }): Exchange => ({
          cell,
          before: { spriteSetId, spriteId: piece.spriteIds[at] },
          now: { spriteSetId: copy.spriteSetId, spriteId: own[at] },
        }),
      )
      const cells = cellsAround(store, mapId, tiles, piece)
      return { place: copy, cells, take: () => void store.layOnGround(mapId, exchanges) }
    },
  }
  return drawOn(store, parent, whole ?? picture, place, onClosed)
}

/** The cells the picture stands in with those around it, as somebody sees them on the map; `null` for each tile of the picture that is there. */
function cellsAround(
  store: ProjectStore,
  mapId: string,
  tiles: readonly LyingTile[],
  { spriteSetId, spriteIds, columns }: PieceRef,
): CellsAround | undefined {
  const map = store.resource?.maps.get(mapId)
  if (!map) return undefined
  const [{ cell, at }] = tiles
  const [left, top] = [cell.tileX - (at % columns) - 1, cell.tileY - Math.floor(at / columns) - 1]
  const [across, down] = [columns + 2, Math.ceil(spriteIds.length / columns) + 2]
  const places = Array.from({ length: across * down }, (_, i) => [left + (i % across), top + Math.floor(i / across)])
  const cells = places.map(([x, y]) => [...picturesAt(map, x, y)].reverse())
  const ids = [...new Set(cells.flat().map((picture) => picture.spriteSetId))]
  const sheets = new Map(ids.map((id) => [id, sheetNow(store, id)]))
  return {
    columns: across,
    cells: cells.map((pictures, i) => {
      const [x, y] = places[i]
      const tile = tiles.find((one) => one.cell.tileX === x && one.cell.tileY === y)
      const own = pictures.findLastIndex(
        (picture) =>
          picture.layerId === tile?.cell.layerId &&
          picture.spriteSetId === spriteSetId &&
          picture.spriteId === spriteIds[tile.at],
      )
      return pictures.flatMap((picture, index) => {
        if (index === own) return [null]
        const sprite = sheets.get(picture.spriteSetId)?.getSprite(picture.spriteId)
        if (!sprite?.sourceTexture) return []
        const { x, y, width, height } = sprite
        return [{ texture: sprite.sourceTexture, area: { x, y, width, height } }]
      })
    }),
  }
}
