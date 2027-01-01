import { isFigure } from '../entity/convert.ts'
import { getComponentData, resolvePlacementDefinition } from '../entity/data-access.ts'
import { onlyTalks } from '../entity/only-talks.ts'
import type { ActionData, ComponentData, EntityDefinition, ObjectPlacement, ZoneData } from '../types/data/index.ts'
import type { BuildingCell } from './find-building.ts'
import { zonesOfHouse } from './house-belongings.ts'
import { type BuildingOnMap, roomForBuilding } from './lay-building.ts'
import { boundsOf } from './map-bounds.ts'
import { cellsOfPiece } from './map-piece.ts'
import { buildingsOn, type HouseMap, type HouseOnMap, pictureAt, thingsOfHouse } from './move-house.ts'

/** What goes with the houses that make room for another one. */
export interface GoesWithHouses {
  readonly things: readonly ObjectPlacement[]
  /** Those of `things` that lead somewhere. */
  readonly doors: readonly ObjectPlacement[]
  readonly zones: readonly ZoneData[]
}

/** What a house can have on it. Anything else, also what a later version brings, is only there. */
const PARTS: ReadonlySet<string> = new Set([
  ...['visual', 'collision', 'presence', 'trigger', 'dialogue', 'actions', 'teleport'],
])

/**
 * What is left without its house when `building` is laid on a map: of every house and every picture that goes
 * as a whole the light in its window, what one reads there, its door and its area. Nobody is taken away, nor what
 * somebody can find, nor what is `needed` elsewhere or came with the building, its `own`. Ask before it is laid.
 */
export function goesWithHouses(
  on: Pick<HouseMap, 'map' | 'buildingsOf'>,
  library: readonly EntityDefinition[],
  building: BuildingOnMap,
  needed: () => ReadonlySet<string>,
  own: ReadonlySet<string> = new Set(),
): GoesWithHouses {
  const { map } = on
  const gone = housesGone(on, building)
  const around = new Map(gone.flatMap((house) => thingsOfHouse(map, house)).map((one) => [one.id, one]))
  const parts = [...around.values()].flatMap((placement) => {
    const thing = own.has(placement.id) ? null : resolvePlacementDefinition(placement, library)
    return thing && isPartOfHouse(thing) ? [{ placement, isDoor: componentsOf(thing).some(isWay) }] : []
  })
  const stay = parts.length > 0 ? needed() : new Set()
  const goes = parts.filter(({ placement }) => !stay.has(placement.id))
  return {
    things: goes.map(({ placement }) => placement),
    doors: goes.flatMap(({ placement, isDoor }) => (isDoor ? [placement] : [])),
    zones: [...new Set(gone.flatMap(({ area }) => zonesOfHouse(map.mapData, area)))],
  }
}

/** The houses, and the pictures of several tiles, of which nothing stands any more. Half a house is still one. */
function housesGone(on: Pick<HouseMap, 'map' | 'buildingsOf'>, building: BuildingOnMap): HouseOnMap[] {
  const { map } = on
  const request = { ...building, bounds: boundsOf(map.mapData) }
  const taken = [...roomForBuilding(map, request), ...cellsOfPiece(map, request)].flatMap(
    ({ layerId, tileX: x, tileY: y, sprites, previousSprites }) =>
      previousSprites
        .filter((was) => !sprites.some((left) => isSame(left, was)))
        .map(({ spriteSetId, spriteId }) => ({ layerId, x, y, spriteSetId, spriteId })),
  )
  const keys = new Set(taken.map(keyOf))
  const finder = buildingsOn(on)
  const found = new Map<string, HouseOnMap>()
  const seen = new Set<BuildingCell>()
  for (const { x, y } of new Map(taken.map((one) => [`${one.x},${one.y}`, one])).values()) {
    const plan = finder.at(x, y)
    const pictures = finder
      .cellsAt(x, y)
      .filter((cell) => !seen.has(cell) && !plan?.cells.includes(cell))
      .flatMap((cell) => pictureAt(map, finder, cell) ?? [])
    for (const house of [...(plan ? [{ ...plan, above: plan.plan.above ?? 0 }] : []), ...pictures]) {
      for (const cell of house.cells) seen.add(cell)
      const { area, spriteSetId } = house
      found.set(`${spriteSetId} ${Object.values(area)}`, house)
    }
  }
  // A ridge above the hero stays where somebody builds below it, and is no house.
  return [...found.values()].filter(({ cells }) => {
    const standing = cells.filter(({ plane }) => plane !== 'overlay')
    return standing.length > 0 && standing.every((cell) => keys.has(keyOf(cell)))
  })
}

function isPartOfHouse(thing: EntityDefinition): boolean {
  if (isFigure(thing)) return false
  const all = componentsOf(thing)
  // What begins by itself is about the map.
  if (!all.every(({ type }) => PARTS.has(type)) || getComponentData(thing, 'trigger')?.on === 'auto') return false
  return all.some(isWay) || all.every((one) => one.type !== 'actions' || onlyTalks(listOf(one)))
}

const componentsOf = ({ components, states = [] }: EntityDefinition): readonly ComponentData[] => [
  ...components,
  ...states.flatMap((state) => state.components),
]

const isWay = ({ type }: ComponentData): boolean => type === 'teleport'

const listOf = ({ actions }: ComponentData) => (Array.isArray(actions) ? (actions as ActionData[]) : [])

type Taken = Pick<BuildingCell, 'layerId' | 'spriteId' | 'spriteSetId' | 'x' | 'y'>

const keyOf = ({ layerId, x, y, spriteSetId, spriteId }: Taken) => `${layerId} ${x},${y} ${spriteSetId}#${spriteId}`

const isSame = (a: Pick<Taken, 'spriteId' | 'spriteSetId'>, b: Pick<Taken, 'spriteId' | 'spriteSetId'>) =>
  a.spriteSetId === b.spriteSetId && a.spriteId === b.spriteId
