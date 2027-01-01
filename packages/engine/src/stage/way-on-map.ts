import type { MapResource } from '../resource/MapResource.ts'
import { isTileOpen } from '../services/tile-entry.ts'

export type MapTile = readonly [x: number, y: number]

/** A way over the whole map, which the walk after a tap looks for only near the hero. */
export interface WayOnMap {
  /** From the first step to the last tile, which is the goal or the one nearest to it. */
  readonly tiles: readonly MapTile[]
  /** Where it ends, also when there is no step to take. */
  readonly end: MapTile
  readonly arrives: boolean
}

/**
 * The shortest way over tiles one gets onto now. `isAvoided`: a door one would be gone through.
 * `isOpened`: shut now, and would be open once what stands there is gone.
 */
export function wayOnMap(
  map: MapResource,
  from: MapTile,
  isGoal: (tile: MapTile) => boolean,
  goal: MapTile,
  isAvoided: (tile: MapTile) => boolean = () => false,
  isOpened: (tile: MapTile) => boolean = () => false,
): WayOnMap {
  const cameFrom = new Map<string, MapTile | null>([[from.join(), null]])
  const waiting: MapTile[] = [from]
  const farness = ([x, y]: MapTile) => (x - goal[0]) ** 2 + (y - goal[1]) ** 2
  let nearest = from
  // Grows while it is read.
  for (const at of waiting) {
    if (isGoal(at)) return { tiles: wayBack(cameFrom, at), end: at, arrives: true }
    if (farness(at) < farness(nearest)) nearest = at
    const [x, y] = at
    const beside: readonly MapTile[] = [
      [x + 1, y],
      [x - 1, y],
      [x, y + 1],
      [x, y - 1],
    ]
    for (const next of beside) {
      if (cameFrom.has(next.join())) continue
      if (!isGoal(next) && isAvoided(next)) continue
      if (!isTileOpen(map, next[0], next[1], true) && !isOpened(next)) continue
      cameFrom.set(next.join(), at)
      waiting.push(next)
    }
  }
  return { tiles: wayBack(cameFrom, nearest), end: nearest, arrives: false }
}

function wayBack(cameFrom: ReadonlyMap<string, MapTile | null>, end: MapTile): MapTile[] {
  const tiles: MapTile[] = []
  for (let at: MapTile | null = end; at; at = cameFrom.get(at.join()) ?? null) tiles.push(at)
  return tiles.reverse().slice(1)
}
