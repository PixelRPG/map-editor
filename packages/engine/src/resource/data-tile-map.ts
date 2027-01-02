import { type Tile, TileMap } from 'excalibur'
import { isInBounds, type MapBounds, mapLeft, mapTop } from '../services/map-bounds.ts'
import { type Plane, type PlaneOptions, sizeTo } from './plane-tile-map.ts'

type Position = { -readonly [K in 'x' | 'y']: Tile[K] }

/**
 * A plane of a map that nobody looks at. It says it is as big as the map but
 * has one tile, which stands in for whichever is asked for: commands need a
 * tile to write a cell, and building all of a big map for one stroke would
 * stop the app for a moment. Never add it to a scene that is drawn.
 */
export class DataTileMap extends TileMap implements Plane {
  origin: Readonly<{ x: number; y: number }> = { x: 0, y: 0 }

  constructor(options: PlaneOptions) {
    super({ ...options, columns: 1, rows: 1 })
    this.moveEdges(options)
  }

  moveEdges(bounds: MapBounds): void {
    sizeTo(this, bounds)
    this.origin = { x: mapLeft(bounds), y: mapTop(bounds) }
  }

  override getTile(x: number, y: number): Tile | null {
    if (!isInBounds(this, x, y)) return null
    const tile = this.tiles[0]
    const position: Position = tile
    position.x = x
    position.y = y
    return tile
  }
}
