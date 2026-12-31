import {
  blockedTiles,
  boundsOf,
  type EntityDefinition,
  initialSaveRecord,
  isInBounds,
  isThere,
  makePlacementId,
  type MapData,
  type ObjectPlacement,
  presenceCondition,
  resolvePlacementDefinition,
  tileKey,
} from '@pixelrpg/engine'

import { isInTheWay } from '../../services/door-sides.ts'
import { refuse, shown } from './faults.ts'
import type { Names } from './names.ts'
import type { Work } from './work.ts'

export interface Place {
  readonly map: MapData
  readonly x: number
  readonly y: number
}

/** A place as `["Village", 6, 9]`: a map, a column and a row. */
export function placeAsked(value: unknown, at: string, names: Names): Place {
  const [name, x, y] = Array.isArray(value) && value.length === 3 ? value : []
  if (!Number.isInteger(x) || !Number.isInteger(y))
    return refuse(at, `expected ["map", column, row], not ${shown(value)}`)
  const id = names.get('map', name, at)
  const map = names.draft.maps.find((one) => one.id === id)
  return map ? { map, x, y } : refuse(at, `the file of the map "${name}" cannot be read`)
}

/** One place, or a list of them. */
export function placesAsked(value: unknown, at: string, names: Names): Place[] {
  const isList = Array.isArray(value) && Array.isArray(value[0])
  return isList ? value.map((one, i) => placeAsked(one, `${at}[${i}]`, names)) : [placeAsked(value, at, names)]
}

/** So far around a tile that cannot be, free ones are looked for, and so many are told. */
const [AROUND, TOLD] = [3, 3]

/** Puts `defId` on a tile somebody can stand on, or refuses with the free ones beside it. */
export function putThere(defId: string, { map, x, y }: Place, at: string, { names, ground }: Work): void {
  const { columns, rows, origin } = map
  const [left, top] = [origin?.x ?? 0, origin?.y ?? 0]
  if (!isInBounds(boundsOf(map), x, y)) {
    refuse(
      at,
      `${x},${y} is not on ${map.id}: columns ${left} to ${left + columns - 1}, rows ${top} to ${top + rows - 1}`,
    )
  }
  const resource = ground.get(map.id)
  const { entityLibrary: library = [], flags } = names.draft.data
  const beginning = initialSaveRecord(flags)
  const inTheWay = (column: number, row: number) =>
    (map.objectPlacements ?? [])
      .filter(({ tileX, tileY }) => tileX === column && tileY === row)
      .map((one) => resolvePlacementDefinition(one, library))
      .filter((thing) => thing !== null)
      .filter(isInTheWay)
  const isThereAtFirst = (thing: EntityDefinition) => isThere({ id: '' }, thing, beginning)
  const isNewThere = library.filter(({ id }) => id === defId).some(isThereAtFirst)
  const meets = (thing: EntityDefinition) =>
    !presenceCondition(thing.components) || (isNewThere && isThereAtFirst(thing))
  const whyNot = (column: number, row: number): string | null => {
    if (!isInBounds(boundsOf(map), column, row)) return 'the edge'
    const thing = inTheWay(column, row).find(meets)
    if (thing) return `where "${thing.name}" is`
    const isWall = resource && blockedTiles(resource, [{ tileX: column, tileY: row }]).has(tileKey(column, row))
    return isWall ? 'a wall' : null
  }
  const why = whyNot(x, y)
  if (why) {
    const isFree = ([column, row]: [number, number]) => !whyNot(column, row) && inTheWay(column, row).length === 0
    const near = tilesAround(x, y).filter(isFree)
    const free = near.slice(0, TOLD).map((tile) => tile.join(','))
    refuse(at, `${x},${y} on ${map.id} is ${why}. Free beside it: ${free.join(' · ') || 'nothing'}`)
  }
  const [atTimes] = inTheWay(x, y)
  if (atTimes)
    names.draft.notes.push(
      `At times "${atTimes.name}" is at ${map.id} ${x},${y} as well: "only_while" keeps them apart.`,
    )
  const placement: ObjectPlacement = { id: makePlacementId(x, y), layerId: layerFor(map), tileX: x, tileY: y, defId }
  map.objectPlacements = [...(map.objectPlacements ?? []), placement]
}

/** The tiles around one, the nearest first. */
function tilesAround(x: number, y: number): [number, number][] {
  const steps = Array.from({ length: 2 * AROUND + 1 }, (_, i) => i - AROUND)
  const far = ([column, row]: readonly [number, number]) => (column - x) ** 2 + (row - y) ** 2
  return steps.flatMap((dy) => steps.map((dx): [number, number] => [x + dx, y + dy])).sort((a, b) => far(a) - far(b))
}

/** Where the things of a map lie: the layer that has most of them, else the first at the height of the hero. */
function layerFor({ layers, objectPlacements = [] }: MapData): string {
  const count = Map.groupBy(objectPlacements, ({ layerId }) => layerId)
  const most = layers.toSorted((a, b) => (count.get(b.id)?.length ?? 0) - (count.get(a.id)?.length ?? 0))[0]
  const isUsed = count.has(most.id)
  return isUsed ? most.id : (layers.find(({ plane }) => plane === undefined || plane === 'hero') ?? most).id
}
