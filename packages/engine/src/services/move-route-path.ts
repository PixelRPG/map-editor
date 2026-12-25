/**
 * Where a move route goes, as far as the map alone decides it. The system
 * walks by the same tile rule; the editor draws the way from it.
 */

import type { MapResource } from '../resource/MapResource.ts'
import type { Facing } from '../types/data/Facing.ts'
import { MOVE_ROUTE_MAX_MS, MOVE_WALK_MAX_TILES, type MoveStep } from '../types/data/move-route.ts'
import { DIR_DX, DIR_DY, DIR_OF, directionToward, FACING_OF, stepToward } from '../utils/npc-walk.ts'
import type { TileCoord } from './actor-tile.ts'
import { isInsideEdge, isTileOpen } from './tile-entry.ts'

/** Whether the map lets a route enter `(x, y)`. Through walls, only its edge stops one; a hero `swims`. `from` is where the walker stands. */
export function isRouteTileOpen(
  mapResource: MapResource,
  x: number,
  y: number,
  throughWalls: boolean,
  swims = false,
  from?: Readonly<TileCoord>,
): boolean {
  return throughWalls ? isInsideEdge(mapResource, x, y, from) : isTileOpen(mapResource, x, y, swims, from)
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

/**
 * The stops of a round, by index, that somebody who starts on `start` does not
 * get to. They walk straight at the next stop and find no way around a wall,
 * so a stop is missed when it is in one, or when something stands before it.
 *
 * Two times round, because the way back to the first stop is another one than
 * the way there from `start`. An enemy walks by pixels and slides along walls
 * (`HostileAiSystem`); for it this is a close guess.
 */
export function missedStops(
  start: Readonly<TileCoord>,
  stops: readonly TileCoord[],
  canEnter: (x: number, y: number) => boolean,
): Set<number> {
  const missed = new Set<number>()
  let { tileX, tileY } = start
  for (let i = 0; i < stops.length * 2; i++) {
    const goal = stops[i % stops.length]
    // Every step comes closer. Counted all the same: on a part of a tile nobody ever arrives.
    let left = Math.abs(goal.tileX - tileX) + Math.abs(goal.tileY - tileY)
    for (; left > 0; left--) {
      const dir = stepToward(goal.tileX - tileX, goal.tileY - tileY, tileX, tileY, canEnter)
      if (dir < 0) break
      tileX += DIR_DX[dir]
      tileY += DIR_DY[dir]
    }
    if (tileX !== goal.tileX || tileY !== goal.tileY) missed.add(i % stops.length)
  }
  return missed
}

/**
 * `steps` after one tap that adds `added`. One more tile in the direction of
 * the last walk lengthens it, so five taps on "up" read as one walk of five.
 */
export function addMoveStep(steps: readonly MoveStep[], added: MoveStep): MoveStep[] {
  const last = steps[steps.length - 1]
  if (added.kind === 'walk' && last?.kind === 'walk' && last.dir === added.dir) {
    const tiles = last.tiles + added.tiles
    if (tiles <= MOVE_WALK_MAX_TILES) return [...steps.slice(0, -1), { ...last, tiles }]
  }
  return [...steps, added]
}

/**
 * `steps` going on from `from` to `to` by the shortest way round what is in the
 * way, with few turns; `null` when there is none. `canEnter` says which tiles
 * are open, and has to end somewhere: at the edge of the map.
 */
export function withWayTo(
  steps: readonly MoveStep[],
  from: Readonly<TileCoord>,
  to: Readonly<TileCoord>,
  canEnter: (x: number, y: number) => boolean,
): MoveStep[] | null {
  const key = (x: number, y: number) => `${x},${y}`
  if (!canEnter(to.tileX, to.tileY)) return null
  // Outwards from the goal, so every tile knows how far it still is.
  const left = new Map([[key(to.tileX, to.tileY), 0]])
  const queue = [{ x: to.tileX, y: to.tileY }]
  const start = key(from.tileX, from.tileY)
  for (let i = 0; i < queue.length && !left.has(start); i++) {
    const { x, y } = queue[i]
    for (let dir = 0; dir < 4; dir++) {
      const at = { x: x + DIR_DX[dir], y: y + DIR_DY[dir] }
      const name = key(at.x, at.y)
      if (left.has(name) || (name !== start && !canEnter(at.x, at.y))) continue
      left.set(name, (left.get(key(x, y)) ?? 0) + 1)
      queue.push(at)
    }
  }
  const length = left.get(start)
  if (length === undefined) return null
  let way = [...steps]
  let { tileX: x, tileY: y } = from
  let heading = -1
  for (let togo = length - 1; togo >= 0; togo--) {
    // Straight on while that comes closer, else along the longer side first.
    const longer = directionToward(to.tileX - x, to.tileY - y, false)
    const closer = (dir: number) => dir >= 0 && left.get(key(x + DIR_DX[dir], y + DIR_DY[dir])) === togo
    heading = [heading, longer, 0, 1, 2, 3].find(closer) ?? -1
    way = addMoveStep(way, { kind: 'walk', dir: FACING_OF[heading], tiles: 1 })
    x += DIR_DX[heading]
    y += DIR_DY[heading]
  }
  return way
}
