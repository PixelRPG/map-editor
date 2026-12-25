import { type Tile, TileMap } from 'excalibur'
import { isInBounds } from '../services/map-bounds.ts'
import type { PlaneOptions } from './plane-tile-map.ts'

type Position = { -readonly [K in 'x' | 'y']: Tile[K] }
type Size = { -readonly [K in 'columns' | 'rows']: TileMap[K] }

/**
 * A plane of a map that nobody looks at. It says it is as big as the map but
 * has one tile, which stands in for whichever is asked for: commands need a
 * tile to write a cell, and building all of a big map for one stroke would
 * stop the app for a moment. Never add it to a scene that is drawn.
 */
export class DataTileMap extends TileMap {
  readonly origin: Readonly<{ x: number; y: number }>

  constructor(options: PlaneOptions) {
    super({ ...options, columns: 1, rows: 1 })
    Object.assign(this as Size, { columns: options.columns, rows: options.rows })
    this.origin = { x: options.origin?.x ?? 0, y: options.origin?.y ?? 0 }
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
