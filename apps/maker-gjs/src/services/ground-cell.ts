import { copyTileSprite, type MapData, PaintCellsCommand } from '@pixelrpg/engine'

import type { PictureRef, PieceRef } from './sheet-users.ts'

/** One cell of a layer of a map. */
export interface GroundCell {
  readonly layerId: string
  readonly tileX: number
  readonly tileY: number
}

/** One cell that shows the picture `now` in place of `before`. */
export interface Exchange {
  readonly cell: GroundCell
  readonly before: PictureRef
  readonly now: PictureRef
}

/** A tile of a picture of several, and where it lies. */
export interface LyingTile {
  readonly cell: GroundCell
  /** Its place in the picture, row by row. */
  readonly at: number
}

const isAt =
  ({ tileX, tileY }: GroundCell) =>
  ({ x, y }: { x: number; y: number }) =>
    x === tileX && y === tileY

const isOf =
  (ref: PictureRef) =>
  ({ spriteSetId, spriteId }: PictureRef) =>
    spriteSetId === ref.spriteSetId && spriteId === ref.spriteId

const spritesAt = ({ layers }: MapData, cell: GroundCell) =>
  (layers.find(({ id }) => id === cell.layerId)?.sprites ?? []).filter(isAt(cell)).map(copyTileSprite)

/** Whether the picture `ref` still lies on top there. */
export function liesOnTop(map: MapData, cell: GroundCell, ref: PictureRef): boolean {
  const top = spritesAt(map, cell).at(-1)
  return top !== undefined && isOf(ref)(top)
}

/**
 * The tiles of `piece` that stand together with the one at `cell`: each on the
 * layer of that one, or else on the highest other one that is not locked. The
 * crown of a tree is often on a layer of its own.
 */
export function tilesStanding(map: MapData, cell: GroundCell, picture: PictureRef, piece: PieceRef): LyingTile[] {
  const { spriteSetId, spriteIds, columns } = piece
  const own = spriteIds.indexOf(picture.spriteId)
  const [left, top] = [cell.tileX - (own % columns), cell.tileY - Math.floor(own / columns)]
  const others = map.layers.filter(({ id, locked }) => id !== cell.layerId && !locked).map(({ id }) => id)
  const layerIds = [cell.layerId, ...others.reverse()]
  return spriteIds.flatMap((spriteId, at): LyingTile[] => {
    const place = { tileX: left + (at % columns), tileY: top + Math.floor(at / columns) }
    const layerId = layerIds.find((id) =>
      spritesAt(map, { ...place, layerId: id }).some(isOf({ spriteSetId, spriteId })),
    )
    return layerId === undefined ? [] : [{ cell: { ...place, layerId }, at }]
  })
}

/** Exchange pictures of the ground, walls and all, as one step. A cell where the old one is gone by now stays as it is; `null` when none is left. */
export function layInstead(map: MapData, exchanges: readonly Exchange[]): PaintCellsCommand | null {
  const cells = exchanges.flatMap(({ cell: { layerId, tileX, tileY }, before, now }) => {
    const previousSprites = spritesAt(map, { layerId, tileX, tileY })
    const at = previousSprites.findLastIndex(isOf(before))
    if (at < 0) return []
    // An animation would show the pictures it always had.
    const { animationId: _, ...old } = previousSprites[at]
    const sprites = previousSprites.with(at, { ...old, spriteSetId: now.spriteSetId, spriteId: now.spriteId })
    return [{ layerId, tileX, tileY, sprites, previousSprites }]
  })
  if (cells.length === 0) return null
  return new PaintCellsCommand({ layerId: cells[0].layerId, label: { verb: 'paint' }, cells })
}
