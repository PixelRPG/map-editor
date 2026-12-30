import type { MapResource } from '../resource/MapResource.ts'
import { isTileOpen } from '../services/tile-entry.ts'
import { picturesAt } from '../services/tile-surface.ts'
import type { TileArea } from './tile-area.ts'

/** Ground that hangs together: how many tiles, and the corners of the box around them. */
export interface OpenPatch {
  readonly tiles: number
  readonly from: readonly [x: number, y: number]
  readonly to: readonly [x: number, y: number]
}

export interface TileReach {
  has(x: number, y: number): boolean
  /** What is left of the ground, the largest patch first. */
  readonly left: readonly OpenPatch[]
}

type At = readonly [x: number, y: number]
const keyOf = ([x, y]: At) => `${x},${y}`

/**
 * Where one gets to on foot from where the heroes stand, walls and gates as they
 * are now. `leadsTo` says which other tiles of the same map a tile leads to.
 */
export function reachIn(
  mapResource: MapResource,
  { x: left, y: top, columns, rows }: TileArea,
  heroes: readonly { readonly x: number; readonly y: number }[],
  leadsTo: (x: number, y: number) => readonly { readonly tileX: number; readonly tileY: number }[],
): TileReach {
  const isGround = ([x, y]: At) =>
    x >= left &&
    y >= top &&
    x < left + columns &&
    y < top + rows &&
    isTileOpen(mapResource, x, y, true) &&
    !picturesAt(mapResource, x, y).next().done
  const jumps = ([x, y]: At) => leadsTo(x, y).map(({ tileX, tileY }) => [tileX, tileY] as const)
  const reached = spread(
    heroes.map(({ x, y }) => [x, y] as const),
    isGround,
    jumps,
  )
  const seen = new Set(reached.keys())
  const patches: OpenPatch[] = []
  for (let i = 0; i < columns * rows; i++) {
    const at = [left + (i % columns), top + Math.floor(i / columns)] as const
    if (seen.has(keyOf(at)) || !isGround(at)) continue
    const patch = spread([at], isGround, () => [])
    for (const key of patch.keys()) seen.add(key)
    patches.push(boxAround([...patch.values()]))
  }
  return { has: (x, y) => reached.has(keyOf([x, y])), left: patches.sort((a, b) => b.tiles - a.tiles) }
}

function spread(from: readonly At[], isGround: (at: At) => boolean, jumps: (at: At) => readonly At[]) {
  const found = new Map(from.map((at) => [keyOf(at), at]))
  // Grows while it is read.
  for (const at of found.values()) {
    const [x, y] = at
    const beside: readonly At[] = [
      [x + 1, y],
      [x - 1, y],
      [x, y + 1],
      [x, y - 1],
    ]
    for (const next of [...beside.filter(isGround), ...jumps(at)])
      if (!found.has(keyOf(next))) found.set(keyOf(next), next)
  }
  return found
}

function boxAround(tiles: readonly At[]): OpenPatch {
  const [xs, ys] = [tiles.map(([x]) => x), tiles.map(([, y]) => y)]
  const corner = (of: (...all: number[]) => number) =>
    [xs.reduce((a, b) => of(a, b)), ys.reduce((a, b) => of(a, b))] as const
  return { tiles: tiles.length, from: corner(Math.min), to: corner(Math.max) }
}
