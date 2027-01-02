import {
  changeBetween,
  cutOut,
  type Drawing,
  DrawingError,
  drawingOf,
  emptyPicture,
  GROUND_PIECES,
  joinedPicture,
  type PixelChange,
  pictureOf,
  placeOfPiece,
  withChange,
  withTileChanged,
} from '@pixelrpg/drawing'
import { TERRAIN_MASK_FULL } from '@pixelrpg/engine'

import type { PicturePlace } from './picture-edits.ts'
import type { ProjectStore } from './project-store.ts'

/** The pieces a stroke on the tile of a ground goes into, by number; `null` where it is for that picture alone. */
export function piecesOfGround(
  store: Pick<ProjectStore, 'resource' | 'pictures'>,
  place: PicturePlace,
): readonly number[] | null {
  const pieces = strokeOnGround(store, place, { cells: [] })
  return pieces && [...pieces.keys()]
}

/** As many pieces as `groundSheet` puts in a row; the last place stays free. */
const COLUMNS = 8

/**
 * What a stroke on the tile of a ground is for all of its pieces, by the number of each: the edges go along, and a
 * piece somebody drew on by hand stays. `null` where the picture is no such tile, or has edges of its own: then the
 * stroke is for that picture alone.
 */
export function strokeOnGround(
  { resource, pictures }: Pick<ProjectStore, 'resource' | 'pictures'>,
  { spriteSetId, spriteId }: PicturePlace,
  stroke: PixelChange,
): ReadonlyMap<number, PixelChange> | null {
  const grounds = resource?.spriteSets.get(spriteSetId)?.data?.terrains ?? []
  const ground = grounds.find(({ tiles }) => tiles[String(TERRAIN_MASK_FULL)] === spriteId)
  const ids = GROUND_PIECES.flatMap((mask) => ground?.tiles[String(mask)] ?? [])
  // One with fewer pieces, or with a piece in two places, is not made by the app.
  if (new Set(ids).size < GROUND_PIECES.length) return null
  const all = pictures.readTiles({ spriteSetId, spriteIds: ids, columns: 1 })
  if (!all) return null
  const tile = all[ids.indexOf(spriteId)]
  const size = { width: tile.width, height: tile.height }
  try {
    const sheet = drawingOf(joinedPicture([...all, emptyPicture(size)], COLUMNS))
    const before = drawingOf(tile, sheet.colours)
    const { sheet: now, changed } = withTileChanged(sheet, before, drawingOf(withChange(tile, stroke), sheet.colours))
    if (changed.length < 2) return null
    const pieceOf = (from: Drawing, at: number) => pictureOf(cutOut(from, { ...placeOfPiece(at, size), ...size }))
    return new Map(changed.map((at) => [ids[at], changeBetween(all[at], pieceOf(now, at))]))
  } catch (error) {
    // More colours than there are letters for.
    if (error instanceof DrawingError) return null
    throw error
  }
}
