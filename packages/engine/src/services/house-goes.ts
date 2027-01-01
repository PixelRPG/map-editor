import { isFigure } from '../entity/convert.ts'
import { getComponentData, resolvePlacementDefinition } from '../entity/data-access.ts'
import { onlyTalks } from '../entity/only-talks.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { ActionData, ComponentData, EntityDefinition, ObjectPlacement, ZoneData } from '../types/data/index.ts'
import type { BuildingCell } from './find-building.ts'
import { zonesOfHouse } from './house-belongings.ts'
import { type BuildingOnMap, roomForBuilding } from './lay-building.ts'
import { boundsOf } from './map-bounds.ts'
import { cellsOfPiece } from './map-piece.ts'
import {
  buildingsOn,
  type HouseInHand,
  type HouseMap,
  type HouseOnMap,
  pictureAt,
  thingsOfHouse,
} from './move-house.ts'

/** What goes with the houses that make room for another one. */
export interface GoesWithHouses {
  readonly things: readonly ObjectPlacement[]
  /** Those of `things` that lead somewhere. */
  readonly doors: readonly ObjectPlacement[]
  /** What would go as well if nothing else in the game needed it. */
  readonly kept: readonly ObjectPlacement[]
  readonly zones: readonly ZoneData[]
}

/** As much of a house as one has to know when it goes. */
export type HouseThatGoes = Pick<HouseOnMap, 'above' | 'area'>

/** What a house can have on it. Anything else, also what a later version brings, is only there. */
const PARTS: ReadonlySet<string> = new Set([
  ...['visual', 'collision', 'presence', 'trigger', 'dialogue', 'actions', 'teleport'],
])

/**
 * What is left without its house when `building` is laid on a map, see {@link partsOfHouses}. What came with the
 * building is its `own`. Ask before it is laid.
 */
export function goesWithHouses(
  on: Pick<HouseMap, 'map' | 'buildingsOf'>,
  library: readonly EntityDefinition[],
  building: BuildingOnMap,
  needed: () => ReadonlySet<string>,
  own: ReadonlySet<string> = new Set(),
): GoesWithHouses {
  return partsOfHouses(on.map, library, housesThatGo(on, building), needed, own)
}

/**
 * Of every house and every picture that goes as a whole the light in its window, what one reads there, its door and
 * its area. Nobody is taken away, nor what somebody can find, nor what is `needed` elsewhere or is somebody's `own`.
 */
export function partsOfHouses(
  map: MapResource,
  library: readonly EntityDefinition[],
  houses: readonly HouseThatGoes[],
  needed: () => ReadonlySet<string>,
  own: ReadonlySet<string> = new Set(),
): GoesWithHouses {
  const around = new Map(houses.flatMap((house) => thingsOfHouse(map, house)).map((one) => [one.id, one]))
  const parts = [...around.values()].flatMap((placement) => {
    const thing = own.has(placement.id) ? null : resolvePlacementDefinition(placement, library)
    return thing && isPartOfHouse(thing) ? [{ placement, isDoor: componentsOf(thing).some(isWay) }] : []
  })
  const stay: ReadonlySet<string> = parts.length > 0 ? needed() : new Set()
  const [kept = [], goes = []] = [true, false].map((isKept) =>
    parts.filter(({ placement }) => stay.has(placement.id) === isKept),
  )
  return {
    things: goes.map(({ placement }) => placement),
    doors: goes.flatMap(({ placement, isDoor }) => (isDoor ? [placement] : [])),
    kept: kept.map(({ placement }) => placement),
    zones: [...new Set(houses.flatMap(({ area }) => zonesOfHouse(map.mapData, area)))],
  }
}

/** `hand` with only what is a part of the house: nobody is there twice, and nothing can be found twice. */
export function withPartsOnly(
  map: MapResource,
  library: readonly EntityDefinition[],
  house: HouseThatGoes,
  { stamp, things }: HouseInHand,
): HouseInHand {
  const parts = new Set(partsOfHouses(map, library, [house], () => new Set()).things.map(({ id }) => id))
  const piece = {
    ...stamp.piece,
    things: (stamp.piece.things ?? []).filter(({ placement }) => parts.has(placement.id)),
  }
  return { stamp: { ...stamp, piece }, things: things.filter(({ id }) => parts.has(id)) }
}

/** The houses, and the pictures of several tiles, of which nothing stands once `building` is laid. Half a house is still one. */
export function housesThatGo(on: Pick<HouseMap, 'map' | 'buildingsOf'>, building: BuildingOnMap): HouseOnMap[] {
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
