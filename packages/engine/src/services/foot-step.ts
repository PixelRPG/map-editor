/**
 * Steps in pixels over a map of tiles, for whoever walks freely and has no
 * collider: enemies, and things that are pushed.
 *
 * Such a walker is a small box around the point it stands on, whatever the
 * size of its picture. The box is smaller than a tile, so it fits through a
 * doorway one tile wide without being lined up with it to the pixel.
 *
 * A frame moves the walker first and asks here afterwards, before anything is
 * drawn ({@link confineStep}). So a push, a late frame and an ordinary step
 * obey the same rule, and none of them can add up to a way into a wall.
 */

import type { FootPoint } from './actor-tile.ts'

/** Half the side of the box, as a share of a tile. */
export const HALF_BOX = 3 / 8
/** Below this, in px, two edges are the same one. */
const EDGE_PX = 0.001
/** How far ahead {@link isBlockedAhead} feels, in px. */
const PROBE_PX = 1

/** Whether the walker may enter tile `(x, y)`. Never asked for a tile it is in already. */
export type CanEnter = (x: number, y: number) => boolean

export interface TileSize {
  width: number
  height: number
}

/** The tile at the box's edge that faces `dir`; an edge on the border still belongs to the near side. */
function edgeTile(edge: number, size: number, dir: number): number {
  return dir > 0 ? Math.ceil((edge - EDGE_PX) / size) - 1 : Math.floor((edge + EDGE_PX) / size)
}

/**
 * How far a walk from `from` toward `to` gets on one axis. `size` is a tile
 * along it, `across` and `crossSize` are where the walker is on the other
 * axis; `open(along, cross)` asks for a tile.
 */
function reach(
  from: number,
  to: number,
  size: number,
  across: number,
  crossSize: number,
  open: (along: number, cross: number) => boolean,
): number {
  const dir = Math.sign(to - from)
  if (dir === 0) return to
  // Its middle enters no closed tile either: one it has an edge in may have been taken since.
  const row = Math.floor(across / crossSize)
  const last = Math.floor(to / size)
  let end = to
  for (let tile = Math.floor(from / size) + dir; (last - tile) * dir >= 0; tile += dir) {
    if (open(tile, row)) continue
    end = dir > 0 ? tile * size - EDGE_PX : (tile + 1) * size
    break
  }
  const half = HALF_BOX * size
  const crossHalf = HALF_BOX * crossSize
  const firstRow = edgeTile(across - crossHalf, crossSize, -1)
  const lastRow = edgeTile(across + crossHalf, crossSize, 1)
  const lastTile = edgeTile(end + dir * half, size, dir)
  for (let tile = edgeTile(from + dir * half, size, dir) + dir; (lastTile - tile) * dir >= 0; tile += dir) {
    for (let cross = firstRow; cross <= lastRow; cross++) {
      if (!open(tile, cross)) return dir > 0 ? tile * size - half : (tile + 1) * size + half
    }
  }
  return end
}

function reachX(from: FootPoint, toX: number, y: number, size: TileSize, canEnter: CanEnter): number {
  return reach(from.x, toX, size.width, y, size.height, canEnter)
}

function reachY(from: FootPoint, toY: number, x: number, size: TileSize, canEnter: CanEnter): number {
  return reach(from.y, toY, size.height, x, size.width, (along, cross) => canEnter(cross, along))
}

/**
 * Take back what a step from `from` to `to` went too far: `to` becomes the
 * place the walker gets to, each axis on its own, so it slides along a wall.
 */
export function confineStep(from: FootPoint, to: FootPoint, size: TileSize, canEnter: CanEnter): void {
  to.x = reachX(from, to.x, from.y, size, canEnter)
  to.y = reachY(from, to.y, to.x, size, canEnter)
}

/** Whether something closed is right in front of the walker at `at`, along `axis` toward `dir` (-1 or 1). */
export function isBlockedAhead(
  at: FootPoint,
  axis: 'x' | 'y',
  dir: number,
  size: TileSize,
  canEnter: CanEnter,
): boolean {
  const got =
    axis === 'x'
      ? reachX(at, at.x + dir * PROBE_PX, at.y, size, canEnter)
      : reachY(at, at.y + dir * PROBE_PX, at.x, size, canEnter)
  return Math.abs(got - at[axis]) < 2 * EDGE_PX
}
