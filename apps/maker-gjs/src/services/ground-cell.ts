import { copyTileSprite, type MapData, PaintCellsCommand } from '@pixelrpg/engine'

import type { PictureRef } from './sheet-users.ts'

/** One cell of a layer of a map. */
export interface GroundCell {
  readonly layerId: string
  readonly tileX: number
  readonly tileY: number
}

const isAt =
  ({ tileX, tileY }: GroundCell) =>
  ({ x, y }: { x: number; y: number }) =>
    x === tileX && y === tileY

const spritesAt = ({ layers }: MapData, cell: GroundCell) =>
  (layers.find(({ id }) => id === cell.layerId)?.sprites ?? []).filter(isAt(cell)).map(copyTileSprite)

/** Whether the picture `ref` still lies on top there. */
export function liesOnTop(map: MapData, cell: GroundCell, ref: PictureRef): boolean {
  const top = spritesAt(map, cell).at(-1)
  return top?.spriteSetId === ref.spriteSetId && top.spriteId === ref.spriteId
}

/** Lay the picture `now` where `before` lies on top, walls and all; `null` when something else lies there by now. */
export function layInstead(
  map: MapData,
  cell: GroundCell,
  before: PictureRef,
  now: PictureRef,
): PaintCellsCommand | null {
  if (!liesOnTop(map, cell, before)) return null
  const previousSprites = spritesAt(map, cell)
  // An animation would show the pictures it always had.
  const { animationId: _, ...top } = previousSprites[previousSprites.length - 1]
  const sprites = [...previousSprites.slice(0, -1), { ...top, spriteSetId: now.spriteSetId, spriteId: now.spriteId }]
  const { layerId, tileX, tileY } = cell
  return new PaintCellsCommand({
    layerId,
    label: { verb: 'paint' },
    cells: [{ tileX, tileY, sprites, previousSprites }],
  })
}
