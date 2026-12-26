import type { TileMap } from 'excalibur'
import { BakedChunksComponent } from '../components/baked-chunks.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { PlaneTileMap } from '../resource/plane-tile-map.ts'
import { type DepthSpan, depthSpan } from './depth-sort.ts'

/** Edges in map pixels. */
export interface PixelBox {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}

/** Which cells the tiles at hero height draw on, as it is at `revision`. */
export interface TileCover {
  readonly revision: number
  readonly tileWidth: number
  readonly tileHeight: number
  readonly cells: ReadonlySet<number>
}

/** What decides the order in which the things of a map are drawn. */
export interface DepthMap extends DepthSpan {
  /** Absent for a map that is not on screen: nobody below the hero is raised there. */
  readonly cover?: TileCover
}

/** Whoever walks stops a hair beside the edge of a tile. */
const TOUCH_PX = 0.5

/** A number, because a string for every cell somebody walks over is work for the collector. */
const cellKey = (x: number, y: number): number => y * 65536 + x

const covers = new WeakMap<TileMap, TileCover>()

/** {@link depthSpan} of an open map, with the tiles at hero height. */
export function depthMap(mapResource: MapResource): DepthMap {
  const tileMap = mapResource.getTileMapForPlane('hero')
  return { ...depthSpan(mapResource.mapData), ...(tileMap instanceof PlaneTileMap && { cover: coverOf(tileMap) }) }
}

/** Made anew only after a change of the tiles, so asking every frame costs a comparison. */
function coverOf(tileMap: PlaneTileMap): TileCover {
  const revision = tileMap.get(BakedChunksComponent)?.revision ?? 0
  const known = covers.get(tileMap)
  if (known?.revision === revision) return known
  const { tileWidth, tileHeight } = tileMap
  const cells = new Set<number>()
  for (const tile of tileMap.madeTiles()) {
    for (const { width, height } of tile.getGraphics()) {
      // A picture larger than its tile reaches to the right and, unless it hangs from the top, upwards.
      const columns = Math.ceil(width / tileWidth)
      const rows = Math.ceil(height / tileHeight)
      const top = tileMap.renderFromTopOfGraphic ? tile.y : tile.y - rows + 1
      for (let x = tile.x; x < tile.x + columns; x++) for (let y = top; y < top + rows; y++) cells.add(cellKey(x, y))
    }
  }
  const cover = { revision, tileWidth, tileHeight, cells }
  covers.set(tileMap, cover)
  return cover
}

/** Whether a tile at hero height is drawn on any cell that `box` lies on. */
export function isUnderTiles({ cells, tileWidth, tileHeight }: TileCover, box: PixelBox): boolean {
  if (cells.size === 0) return false
  const right = Math.ceil((box.right - TOUCH_PX) / tileWidth)
  const bottom = Math.ceil((box.bottom - TOUCH_PX) / tileHeight)
  const left = Math.floor((box.left + TOUCH_PX) / tileWidth)
  for (let y = Math.floor((box.top + TOUCH_PX) / tileHeight); y < bottom; y++) {
    for (let x = left; x < right; x++) if (cells.has(cellKey(x, y))) return true
  }
  return false
}
