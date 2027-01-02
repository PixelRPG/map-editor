import { isWaterInLight } from '@pixelrpg/drawing'
import type { Actor, Scene } from 'excalibur'
import { CarriableComponent } from '../components/carriable.component.ts'
import { MovementComponent } from '../components/movement.component.ts'
import { SpriteRefComponent } from '../components/sprite-ref.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { type FootPoint, type TileCoord, tileOfPoint } from './actor-tile.ts'
import { keyOfTile } from './blocked-tiles.ts'
import { bodiesOnTile } from './bodies-on-tile.ts'
import { isOpenWater } from './open-water.ts'
import { pixelsOf, type SheetPixels } from './sheet-pixels.ts'
import type { PixelBox } from './tile-cover.ts'
import { type PictureAt, picturesAt } from './tile-surface.ts'

/** So far below the middle of the water something goes under. */
const LINE_PX = 3
/** Of a tile with less water than this nobody can say where it is. */
const LEAST_SHARE = 0.1
/** So much water something likes to have to each side, and below it, in px. */
const ROOM_BESIDE = 8
const ROOM_BELOW = 2
/** So far beside its tile it may fall in for that. */
const ASIDE_PX = 8

/** The water of a map as it is painted, in px of the map. */
export interface WaterPicture {
  /** Whether one sees water there. */
  readonly isWater: (x: number, y: number) => boolean
  /** In the water on `tile`, a little below its middle: there something goes under. Where that is at an edge, as far from it as need be. */
  readonly lineOn: (tile: TileCoord) => FootPoint
}

/** A shore tile is water, and half of it is grass; a well is mostly stone: where the water is, only the picture says. */
export function waterPicture(scene: Scene, map: MapResource): WaterPicture {
  const { tileWidth, tileHeight } = map.mapData
  const size = { width: tileWidth, height: tileHeight }
  const painted = new Map<string, PaintedWater | null>()
  const paintedAt = (tile: TileCoord): PaintedWater | null => {
    const name = keyOfTile(tile)
    let water = painted.get(name)
    if (water === undefined) {
      water = isOpenWater(scene, map, tile) ? waterOn(scene, map, tile, size) : null
      painted.set(name, water)
    }
    return water
  }
  const isPlain = (tile: TileCoord): boolean => (paintedAt(tile)?.count ?? 0) >= tileWidth * tileHeight * LEAST_SHARE
  const whole = new Uint8Array(tileWidth * tileHeight).fill(1)
  const cellAt = (tile: TileCoord): Uint8Array | null => {
    const water = paintedAt(tile)
    if (!water) return null
    // The rest of an opening may be a few px on the next tile.
    const isSeen = isPlain(tile) || (water.count > 0 && around(tile).some(isPlain))
    return isSeen ? water.cell : whole
  }
  const isWater = (x: number, y: number): boolean => {
    const [left, top] = [Math.floor(x), Math.floor(y)]
    const tile = tileOfPoint(map, { x: left, y: top })
    const at = (top - tile.tileY * tileHeight) * tileWidth + left - tile.tileX * tileWidth
    return cellAt(tile)?.[at] === 1
  }
  return {
    isWater,
    lineOn(tile) {
      const cell = cellAt(tile) ?? whole
      const { left, top, right, bottom } = boxOf(cell, tileWidth)
      const [x, y] = [tile.tileX * tileWidth, tile.tileY * tileHeight]
      const middle = {
        x: x + (left + right) / 2,
        y: y + Math.min(Math.round((top + bottom) / 2) + LINE_PX, bottom - 1),
      }
      if (roomAt(isWater, middle) === ALL_ROOM) return middle
      const area = {
        left: x - ASIDE_PX,
        top: y - ASIDE_PX,
        right: x + tileWidth + ASIDE_PX,
        bottom: y + tileHeight + ASIDE_PX,
      }
      const own = [...cell.keys()].filter((at) => cell[at] === 1)
      return roomiest(isWater, middle, {
        area,
        from: own.map((at) => [x + (at % tileWidth), y + Math.floor(at / tileWidth)]),
      })
    },
  }
}

interface Size {
  readonly width: number
  readonly height: number
}

/** 1 where there is water on a tile, and how often. */
interface PaintedWater {
  readonly cell: Uint8Array
  readonly count: number
}

const around = ({ tileX, tileY }: TileCoord): TileCoord[] =>
  [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((x) => ({ tileX: tileX + x, tileY: tileY + y })))

type IsWater = WaterPicture['isWater']

const ALL_ROOM = ROOM_BESIDE + ROOM_BELOW

/** How much water there is to the narrower side of a point and below it, as far as it counts. */
function roomAt(isWater: IsWater, { x, y }: FootPoint): number {
  const reach = (most: number, dx: number, dy: number): number => {
    let px = 0
    while (px < most && isWater(x + dx * (px + 1), y + dy * (px + 1))) px++
    return px
  }
  if (!isWater(x, y)) return -1
  return Math.min(reach(ROOM_BESIDE, -1, 0), reach(ROOM_BESIDE - 1, 1, 0) + 1) + reach(ROOM_BELOW, 0, 1)
}

/** The point with the most room in the water that hangs together with `from`, the nearest to `middle` of those. */
function roomiest(
  isWater: IsWater,
  middle: FootPoint,
  { area, from }: { readonly area: PixelBox; readonly from: readonly (readonly [number, number])[] },
): FootPoint {
  const isFar = (x: number, y: number) => x < area.left || x >= area.right || y < area.top || y >= area.bottom
  const seen = new Set(from.map(String))
  const edge = [...from]
  let best = { ...middle, room: roomAt(isWater, middle), away: 0 }
  for (let next = edge.pop(); next; next = edge.pop()) {
    const [x, y] = next
    const [room, away] = [roomAt(isWater, { x, y }), Math.hypot(x - middle.x, y - middle.y)]
    if (room > best.room || (room === best.room && away < best.away)) best = { x, y, room, away }
    for (const beside of [
      [x - 1, y],
      [x + 1, y],
      [x, y - 1],
      [x, y + 1],
    ] as const) {
      if (seen.has(String(beside)) || isFar(...beside) || !isWater(...beside)) continue
      seen.add(String(beside))
      edge.push(beside)
    }
  }
  return { x: best.x, y: best.y }
}

/** The water one sees on a tile. */
function waterOn(scene: Scene, map: MapResource, tile: TileCoord, size: Size): PaintedWater {
  const { width, height } = size
  const layers = picturesFromTop(scene, map, tile).flatMap(({ spriteSetId, spriteId }) => {
    const sprite = map.getSpriteSetResource(spriteSetId)?.sprites[spriteId]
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
  return { cell, count }
}

/** What is painted on a tile, below the things that were placed there for good: a plank, coins, a gap in a bridge. */
function picturesFromTop(
  scene: Scene,
  map: MapResource,
  tile: TileCoord,
): Pick<PictureAt, 'spriteSetId' | 'spriteId'>[] {
  const things = bodiesOnTile(scene, tile, SpriteRefComponent).filter(
    (one) => !one.has(CarriableComponent) && !one.has(MovementComponent),
  )
  return [
    ...(things.toReversed() as Actor[]).sort((a, b) => b.z - a.z).map((one) => one.get(SpriteRefComponent)),
    ...[...picturesAt(map, tile.tileX, tile.tileY)].filter(({ plane }) => plane !== 'overlay'),
  ]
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
    is = isWaterInLight(`#${hex.join('')}`)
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
