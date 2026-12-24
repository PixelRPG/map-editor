import { type Tile, TileMap, type TileMapOptions } from 'excalibur'

type Position = { -readonly [K in 'x' | 'y']: Tile[K] }
type Size = { -readonly [K in 'columns' | 'rows']: TileMap[K] }

/**
 * A plane of a map that nobody looks at. It says it is as big as the map but
 * has one tile, which stands in for whichever is asked for: commands need a
 * tile to write a cell, and building all of a big map for one stroke would
 * stop the app for a moment. Never add it to a scene that is drawn.
 */
export class DataTileMap extends TileMap {
  constructor(options: TileMapOptions) {
    super({ ...options, columns: 1, rows: 1 })
    Object.assign(this as Size, { columns: options.columns, rows: options.rows })
  }

  override getTile(x: number, y: number): Tile | null {
    if (x < 0 || y < 0 || x >= this.columns || y >= this.rows) return null
    const tile = this.tiles[0]
    const position: Position = tile
    position.x = x
    position.y = y
    return tile
  }
}
