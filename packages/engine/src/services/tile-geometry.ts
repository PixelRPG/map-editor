/**
 * Pure tile↔world coordinate math. Kept Excalibur-free (plain `{x, y}`
 * in/out) so it unit-tests under the node target; callers wrap the result
 * in a `Vector` where one is needed.
 */

/** A 2D point — structurally compatible with Excalibur's `Vector` / `TileMap.pos`. */
export interface Point2 {
  x: number
  y: number
}

/**
 * World position of the CENTRE of tile `(tileX, tileY)` on a tilemap whose
 * top-left origin is `origin` and whose cells are `tileWidth × tileHeight`.
 *
 * The `+ 0.5` is what makes this the tile *centre* (not its top-left
 * corner) — the right anchor for a cursor dot or a flash outline that
 * should sit in the middle of the tile. Distinct from the corner formula
 * (`origin + coord * size`) used by the placement-preview ghosts.
 */
export function tileToWorldCenter(
  origin: Point2,
  tileWidth: number,
  tileHeight: number,
  tileX: number,
  tileY: number,
): Point2 {
  return {
    x: origin.x + (tileX + 0.5) * tileWidth,
    y: origin.y + (tileY + 0.5) * tileHeight,
  }
}

/**
 * Tile the world point `(worldX, worldY)` falls into on a grid of
 * `tileWidth × tileHeight` cells whose origin is `(0, 0)`.
 *
 * Deliberately unclamped: the editor wants to know when the pointer is
 * just past the map's edge (the OSD coord readout shows it; clearing on
 * out-of-canvas is the caller's decision), so negative coordinates and
 * coordinates beyond `columns`/`rows` are real results. Pair with
 * `isInBounds` where a bounded answer is needed. Callers
 * with a non-zero grid origin subtract it before calling.
 */
export function worldToTile(worldX: number, worldY: number, tileWidth: number, tileHeight: number): Point2 {
  return {
    x: Math.floor(worldX / tileWidth),
    y: Math.floor(worldY / tileHeight),
  }
}
