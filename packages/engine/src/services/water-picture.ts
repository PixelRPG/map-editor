import { isWater } from '@pixelrpg/drawing'
import type { MapResource } from '../resource/MapResource.ts'
import type { FootPoint, TileCoord } from './actor-tile.ts'
import { isOpenWater } from './open-water.ts'
import { pixelsOf, type SheetPixels } from './sheet-pixels.ts'
import { picturesAt } from './tile-surface.ts'

/** So far below the middle of the water something goes under. */
const LINE_PX = 3
/** Of a tile with less water than this nobody can say where it is. */
const LEAST_SHARE = 0.1

/** The water of a map as it is painted, in px of the map. */
export interface WaterPicture {
  /** Whether one sees water there. */
  readonly isWater: (x: number, y: number) => boolean
  /** The middle of the water on `tile`, and a little below it: there something goes under. */
  readonly lineOn: (tile: TileCoord) => FootPoint
}

/** A shore tile is water, and half of it is grass: where the water is, only the picture says. */
export function waterPicture(map: MapResource): WaterPicture {
  const { tileWidth, tileHeight } = map.mapData
  const size = { width: tileWidth, height: tileHeight }
  const known = new Map<string, Uint8Array | null>()
  const cellAt = (tile: TileCoord): Uint8Array | null => {
    const name = `${tile.tileX},${tile.tileY}`
    let cell = known.get(name)
    if (cell === undefined) {
      cell = isOpenWater(map, tile) ? waterOn(map, tile, size) : null
      known.set(name, cell)
    }
    return cell
  }
  return {
    isWater(x, y) {
      const [left, top] = [Math.floor(x), Math.floor(y)]
      const tile = { tileX: Math.floor(left / tileWidth), tileY: Math.floor(top / tileHeight) }
      const at = (top - tile.tileY * tileHeight) * tileWidth + left - tile.tileX * tileWidth
      return cellAt(tile)?.[at] === 1
    },
    lineOn(tile) {
      const cell = cellAt(tile) ?? new Uint8Array(tileWidth * tileHeight).fill(1)
      const { left, top, right, bottom } = boxOf(cell, tileWidth)
      return {
        x: tile.tileX * tileWidth + (left + right) / 2,
        y: tile.tileY * tileHeight + Math.min(Math.round((top + bottom) / 2) + LINE_PX, bottom - 1),
      }
    },
  }
}

interface Size {
  readonly width: number
  readonly height: number
}

/** 1 where there is water; all of the tile where the pictures do not say it, or it has a colour of its own. */
function waterOn(map: MapResource, { tileX, tileY }: TileCoord, size: Size): Uint8Array {
  const { width, height } = size
  const layers = [...picturesAt(map, tileX, tileY)].flatMap(({ spriteSetId, spriteId, plane }) => {
    const sprite = plane === 'overlay' ? null : map.getSpriteSetResource(spriteSetId)?.sprites[spriteId]
    const pixels = sprite?.image.isLoaded ? pixelsOf(sprite.image.image) : null
    return sprite && pixels ? [{ pixels, from: sprite.sourceView }] : []
  })
  const cell = new Uint8Array(width * height)
  let count = 0
  for (let at = 0; at < cell.length; at++) {
    const [x, y] = [at % width, Math.floor(at / width)]
    const seen = layers.map(({ pixels, from }) => wordAt(pixels, from, x, y, size)).find((word) => word >>> 24 > 127)
    if (seen === undefined || !isWaterWord(seen)) continue
    cell[at] = 1
    count++
  }
  return count < cell.length * LEAST_SHARE ? cell.fill(1) : cell
}

/** The pixel at `(x, y)` of a tile, 0 where its picture does not reach. A picture larger than the tile begins at its upper edge. */
function wordAt(
  { words, width }: SheetPixels,
  from: Size & { readonly x: number; readonly y: number },
  x: number,
  y: number,
  { height }: Size,
): number {
  const row = from.height - height + y
  return x < from.width && row >= 0 ? words[(from.y + row) * width + from.x + x] : 0
}

const wordsKnown = new Map<number, boolean>()

/** A word has its bytes the other way round. */
function isWaterWord(word: number): boolean {
  let is = wordsKnown.get(word)
  if (is === undefined) {
    const hex = [word & 255, (word >> 8) & 255, (word >> 16) & 255].map((value) => value.toString(16).padStart(2, '0'))
    is = isWater(`#${hex.join('')}`)
    wordsKnown.set(word, is)
  }
  return is
}

/** Where there is water on a tile, `right` and `bottom` just behind it. */
function boxOf(cell: Uint8Array, width: number) {
  const box = { left: width, top: cell.length / width, right: 0, bottom: 0 }
  cell.forEach((isWet, at) => {
    if (!isWet) return
    const [x, y] = [at % width, Math.floor(at / width)]
    box.left = Math.min(box.left, x)
    box.right = Math.max(box.right, x + 1)
    box.top = Math.min(box.top, y)
    box.bottom = y + 1
  })
  return box
}
