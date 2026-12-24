/**
 * Where a move route goes, as far as the map alone decides it. The system
 * walks by the same tile rule; the editor draws the way from it.
 */

import type { MapResource } from '../resource/MapResource.ts'
import type { Facing } from '../types/data/Facing.ts'
import { MOVE_ROUTE_MAX_MS, type MoveStep } from '../types/data/move-route.ts'
import { DIR_DX, DIR_DY, DIR_OF } from '../utils/npc-walk.ts'
import type { TileCoord } from './actor-tile.ts'
import { isOnMap, isTileOpen } from './tile-entry.ts'

/** Whether the map lets a route enter `(x, y)`. Through walls, only its edge stops one; a hero `swims`. */
export function isRouteTileOpen(
  mapResource: MapResource,
  x: number,
  y: number,
  throughWalls: boolean,
  swims = false,
): boolean {
  return throughWalls ? isOnMap(mapResource, x, y) : isTileOpen(mapResource, x, y, swims)
}

/** A walk that stops short: the last tile reached and the way it could not go on. */
export interface WalkCut extends TileCoord {
  dir: Facing
}

export interface WalkPath {
  /** Every tile stood on, the start first; the last one is where the walker ends up. */
  tiles: TileCoord[]
  cuts: WalkCut[]
}

/**
 * The way of one route from `start` over a map where `canEnter` says which
 * tiles are open, by the rules of `MoveRouteSystem`: a blocked walk step is
 * over, the route goes on, and a route ends at `MOVE_ROUTE_MAX_MS`.
 */
export function traceWalk(
  start: Readonly<TileCoord>,
  steps: readonly MoveStep[],
  canEnter: (x: number, y: number) => boolean,
  tileMs: number,
): WalkPath {
  let { tileX, tileY } = start
  const path: WalkPath = { tiles: [{ tileX, tileY }], cuts: [] }
  let leftMs = MOVE_ROUTE_MAX_MS
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]
    if (step.kind === 'walk') {
      const dir = DIR_OF[step.dir]
      for (let walked = 0; walked < step.tiles; walked++) {
        const x = tileX + DIR_DX[dir]
        const y = tileY + DIR_DY[dir]
        const open = canEnter(x, y)
        if (!open || !(tileMs <= leftMs)) {
          path.cuts.push({ tileX, tileY, dir: step.dir })
          if (open) return path
          break
        }
        leftMs -= tileMs
        tileX = x
        tileY = y
        path.tiles.push({ tileX, tileY })
      }
    } else if (step.kind === 'pause' && step.ms > 0) {
      if (step.ms > leftMs) {
        // The time runs out in this pause: whatever walk comes next never starts.
        const next = steps.slice(i + 1).find((later) => later.kind === 'walk')
        if (next) path.cuts.push({ tileX, tileY, dir: next.dir })
        return path
      }
      leftMs -= step.ms
    }
  }
  return path
}
