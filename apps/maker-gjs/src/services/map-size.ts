import {
  type Arrival,
  contentOutside,
  fillOf,
  findArrivals,
  type GameProjectData,
  isInBounds,
  type MapBounds,
  type MapData,
  MAX_MAP_SIDE,
  MIN_MAP_SIDE,
  mapLeft,
  mapTop,
  resolvePlacementDefinition,
} from '@pixelrpg/engine'

/** How many tiles a map gets on each side; below 0 it loses some there. */
export interface SideChange {
  readonly top: number
  readonly bottom: number
  readonly left: number
  readonly right: number
}

export const NO_CHANGE: SideChange = { top: 0, bottom: 0, left: 0, right: 0 }

/** What goes when a map is cut. */
export interface CutLoss {
  readonly things: number
  /** Cells with more on them than the plain ground. */
  readonly tiles: number
  /** Zones that lose a part, or all. */
  readonly zones: number
}

/** Why a map cannot be cut like this: somebody would stand outside of it. */
export type CutBlock =
  | { readonly kind: 'start' }
  /** `from`: the name of the map with the door; `null` for an item or a routine. */
  | { readonly kind: 'arrival'; readonly from: string | null }

/** The edges of `map` after `change`. */
export function boundsAfter(map: MapBounds, { top, bottom, left, right }: SideChange): MapBounds {
  return {
    columns: map.columns + left + right,
    rows: map.rows + top + bottom,
    origin: { x: mapLeft(map) - left, y: mapTop(map) - top },
  }
}

/** The least and the most one side can change while the opposite one changes by `other`. */
export function sideLimits(length: number, other: number): { lower: number; upper: number } {
  return { lower: MIN_MAP_SIDE - length - other, upper: MAX_MAP_SIDE - length - other }
}

/**
 * What a cut of `map` takes and what forbids it. Reads the map once, so that
 * every step of a number can be asked for right away.
 */
export function cutCheck(
  map: MapData,
  data: Pick<GameProjectData, 'entityLibrary' | 'items' | 'routines'>,
  maps: readonly MapData[],
): (bounds: MapBounds) => { loss: CutLoss; block: CutBlock | null } {
  const worked = workedCells(map)
  const starts = (map.objectPlacements ?? []).filter((thing) =>
    resolvePlacementDefinition(thing, data.entityLibrary ?? [])?.components.some(
      (part) => part.type === 'spawn-point' && (part.spawnId ?? 'player') === 'player',
    ),
  )
  const arrivals = findArrivals(data, maps).filter((arrival) => arrival.mapId === map.id)
  const places = new Map(map.objectPlacements?.map((thing) => [thing.id, thing]))
  const plain: MapData = { ...map, layers: [] }

  return (bounds) => {
    const isCut = (x: number, y: number) => isInBounds(map, x, y) && !isInBounds(bounds, x, y)
    const { things, zones } = contentOutside(plain, bounds)
    // A door that goes with the cut leads nobody any more.
    const isLeft = ({ from }: Arrival) => {
      const door = from?.mapId === map.id ? places.get(from.placementId) : undefined
      return !door || !isCut(door.tileX, door.tileY)
    }
    const arrival = arrivals.find((way) => isCut(way.tileX, way.tileY) && isLeft(way))
    const from = maps.find(({ id }) => id === arrival?.from?.mapId)?.name ?? null
    const isStartCut = starts.some(({ tileX, tileY }) => isCut(tileX, tileY))
    return {
      loss: {
        things: things.length,
        tiles: worked.filter(([x, y]) => isCut(x, y)).length,
        zones: zones.length,
      },
      block: isStartCut ? { kind: 'start' } : arrival ? { kind: 'arrival', from } : null,
    }
  }
}

/** The cells somebody did something on: more, or something else, than the ground new cells get. */
function workedCells(map: MapData): [x: number, y: number][] {
  const fill = fillOf(map)
  const cells = new Map<number, [number, number]>()
  const width = 2 * MAX_MAP_SIDE
  for (const layer of map.layers) {
    for (const { x, y, spriteSetId, spriteId } of layer.sprites ?? []) {
      const { sprite, layerId } = fill ?? {}
      if (layerId === layer.id && sprite?.spriteSetId === spriteSetId && sprite.spriteId === spriteId) continue
      if (isInBounds(map, x, y)) cells.set((y - mapTop(map)) * width + (x - mapLeft(map)), [x, y])
    }
  }
  return [...cells.values()]
}
