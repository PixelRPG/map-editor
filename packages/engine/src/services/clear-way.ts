import type { TileCoord } from './actor-tile.ts'

/** Half the width of whoever walks, in tiles: the corner of a wall is in the way too. */
const HALF_WIDTH = 0.2
const STEP = 0.2

/**
 * Whether somebody can walk straight from the middle of `from` to the middle of
 * `to`. `isOpen` is asked for every tile on the way, not for the first one.
 */
export function isWayClear(from: TileCoord, to: TileCoord, isOpen: (tileX: number, tileY: number) => boolean): boolean {
  const [dx, dy] = [to.tileX - from.tileX, to.tileY - from.tileY]
  const length = Math.hypot(dx, dy)
  const [asideX, asideY] = length > 0 ? [(-dy / length) * HALF_WIDTH, (dx / length) * HALF_WIDTH] : [0, 0]
  for (let gone = STEP; gone < length + STEP; gone += STEP) {
    const share = Math.min(1, gone / length)
    for (const side of [-1, 0, 1]) {
      const x = Math.floor(from.tileX + 0.5 + dx * share + asideX * side)
      const y = Math.floor(from.tileY + 0.5 + dy * share + asideY * side)
      if ((x !== from.tileX || y !== from.tileY) && !isOpen(x, y)) return false
    }
  }
  return true
}
