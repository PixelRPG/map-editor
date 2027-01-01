import {
  blockedTiles,
  boundsOf,
  drawnSize,
  type EntityDefinition,
  freeArrival,
  houseAt,
  type HouseOnMap,
  isClosedFor,
  layHouse,
  type MapData,
  pieceOfSprite,
  type PieceArea,
  resolvePlacementDefinition,
  resolveText,
  takeHouse,
  tileKey,
  type ListPlace,
  type ListPlaces,
  listPlaces,
  type LookedAtHouse,
  looksWithHouse,
  withLooks,
  withZonesMoved,
  waysWith,
  withArrivals,
} from '@pixelrpg/engine'
import { groundNameAt, namesInPiece } from '@pixelrpg/engine/stage'

import type { Asked } from '../asked.ts'
import { boxWords } from '../place-words.ts'
import { putAreas } from './areas.ts'
import { type Built, stepAside } from './buildings.ts'
import { refuse } from './faults.ts'
import { MapCanvas, mapOnData } from './map-canvas.ts'
import type { HouseThere } from './painted-words.ts'
import { bringSheet } from './palette.ts'
import { type Place, placeAsked } from './places.ts'
import type { Work } from './work.ts'

/** Where a house stands that this call moved, and where it stood. */
export interface HouseMoved extends HouseThere {
  readonly from: { readonly mapId: string; readonly area: PieceArea }
  /** The ids of what went along. */
  readonly things: readonly string[]
}

/** `move` takes the name of somebody, or the place of a house. */
export const isHouseMeant = (value: unknown): boolean => Array.isArray(value)

/** A house, or a tree, with all that is in it and on it. The tile that was named comes to "to". */
export function moveHouse(asked: Asked, work: Work): () => void {
  if (asked.has('at')) asked.refuse('at', 'is for somebody with a name: "move" says where the house is')
  if (!asked.has('to')) asked.refuse('to', 'is missing')
  const { names, sheets, ground } = work
  const { draft } = names
  const from = placeAsked(asked.value('move'), asked.nameOf('move'), names)
  const to = placeAsked(asked.value('to'), asked.nameOf('to'), names)
  const isOtherMap = from.map !== to.map
  const canvas = openCanvas(from.map, asked.nameOf('move'), work)
  const house = houseAt(canvas.houses, from) ?? refuse(asked.nameOf('move'), whyNone(from, canvas, work))
  const { area, above } = house
  const bounds = boundsOf(to.map)
  const at = asked.nameOf('to')
  if (bounds.columns < area.columns || bounds.rows < area.rows) {
    refuse(at, `${to.map.id} is ${bounds.columns}x${bounds.rows}, and the house is ${area.columns}x${area.rows}`)
  }
  const name = house.name ?? pictureName(house, work)
  const hand = takeHouse(canvas.houses, house)
  if (isOtherMap) canvas.done()
  const used = hand.stamp.piece.layers.flatMap(({ cells }) => cells.flat().map(({ spriteSetId }) => spriteSetId))
  if (isOtherMap) for (const id of new Set(used)) bringSheet(to.map, id, sheets)
  const onto = isOtherMap ? openCanvas(to.map, at, work) : canvas
  if (isClosedFor(onto.houses, hand)) refuse(at, `a layer of ${to.map.id} that ${name} needs is locked or hidden`)
  const library = draft.data.entityLibrary ?? []
  const wanted = { x: to.x - (from.x - area.x), y: to.y - (from.y - area.y) }
  const laid = layHouse(onto.houses, hand, wanted, library)
  onto.done()

  const places = listPlaces(draft.data, draft.maps)
  const order = from.map.objectPlacements?.map(({ id }) => id) ?? []
  const gone = new Set(hand.things.map(({ id }) => id))
  from.map.objectPlacements = from.map.objectPlacements?.filter(({ id }) => !gone.has(id))
  const painted = mapOnData(to.map, sheets)
  ground.set(to.map.id, painted)
  if (isOtherMap) ground.set(from.map.id, mapOnData(from.map, sheets))

  const { x, y } = laid.area
  const said = boxWords(boxOf(laid.area))
  const where = isOtherMap ? `on ${to.map.id} ` : ''
  const along = [...new Set(laid.things.flatMap((thing) => resolvePlacementDefinition(thing, library)?.name ?? []))]
  const nearest = x !== wanted.x || y !== wanted.y ? ' That is as near as it fits on the map.' : ''
  draft.notes.push(
    `${name} ${boxWords(boxOf(area))} stands ${where}at ${said} now${along.length > 0 ? `, with ${along.join(', ')}` : ''}.${nearest}`,
  )
  // Asked before its own things are there, for a start in a room came with it.
  const doorway = house.plan && drawnSize(house.plan, area).door
  const stamp = { ...hand.stamp, ...(doorway ? { doorway } : {}) }
  stepAside({ name, stamp, origin: { x, y } }, { map: to.map, painted, work })
  if (laid.things.length > 0) {
    const all = [...(to.map.objectPlacements ?? []), ...laid.things]
    // On its own map everything keeps its turn.
    to.map.objectPlacements = isOtherMap ? all : all.toSorted((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
  }

  const old = { mapId: from.map.id, area }
  followBuilt(draft.built, old, { mapId: to.map.id, area: laid.area })
  draft.movedHouses.push({ mapId: to.map.id, name, area: laid.area, plan: { above }, from: old, things: [...gone] })

  const zones = withZonesMoved(from.map, to.map, area, laid.area)
  putAreas(from.map, zones.from)
  putAreas(to.map, zones.to)
  lookThere({ mapId: from.map.id, area, to: { mapId: to.map.id, x, y }, things: hand.things }, places, work)

  const way = { mapId: from.map.id, from: house, to: { mapId: to.map.id, x, y }, things: hand.things }
  // By then the doors of the call lead somewhere.
  return () => leadThere(waysWith(way, library), to.map, work)
}

/** One that the same call built is told where it is in the end. */
function followBuilt(built: Built[], old: HouseMoved['from'], now: HouseMoved['from']): void {
  const [dx, dy] = [now.area.x - old.area.x, now.area.y - old.area.y]
  const at = built.findIndex(({ mapId, area: { x, y } }) => mapId === old.mapId && x === old.area.x && y === old.area.y)
  if (at < 0) return
  const { way, ...one } = built[at]
  built[at] = { ...one, ...now, ...(way ? { way: { x: way.x + dx, y: way.y + dy } } : {}) }
}

/** Leads all ways that went to the house to where it is now, and says which. */
function leadThere(wayOf: ReturnType<typeof waysWith>, map: MapData, { names, ground }: Work): void {
  const { draft } = names
  const { data, maps, notes } = draft
  const library = data.entityLibrary ?? []
  const painted = ground.get(map.id)
  const led = <T>(one: T, onMaps: readonly string[], who: string): T => {
    const told = new Set<string>()
    const now = withArrivals(one, (at) => {
      const to = wayOf(onMaps)(at)
      if (!to) return null
      // Inside all is as it was; before the door something else may stand.
      const free =
        painted && !to.isInside
          ? freeArrival(painted, library, { x: to.tileX, y: to.tileY })
          : { x: to.tileX, y: to.tileY }
      told.add(`${map.id} ${free.x},${free.y}`)
      return { mapId: to.mapId, tileX: free.x, tileY: free.y }
    })
    if (told.size > 0) notes.push(`${who} leads to ${[...told].join(' and ')} now.`)
    return now
  }
  const called = (thing: EntityDefinition | null | undefined) => `"${thing?.name ?? ''}"`
  data.entityLibrary = data.entityLibrary?.map((entity) => {
    const on = maps.flatMap(({ id, objectPlacements = [] }) =>
      objectPlacements.some(({ defId }) => defId === entity.id) ? [id] : [],
    )
    return led(entity, on, `${called(entity)}${on.length > 0 ? ` on ${on.join(', ')}` : ''}`)
  })
  data.items = data.items?.map((item) => led(item, [], `"${item.name}"`))
  data.routines = data.routines?.map((routine) => led(routine, [], `"${routine.name}"`))
  for (const one of maps) {
    one.objectPlacements = one.objectPlacements?.map((thing) =>
      led(
        thing,
        [one.id],
        `${called(resolvePlacementDefinition(thing, library))} at ${one.id} ${thing.tileX},${thing.tileY}`,
      ),
    )
  }
}

/** Lets the camera of every scene that showed the house look at it where it is now, and says where that is not certain. */
function lookThere(house: LookedAtHouse, places: ListPlaces, { names }: Work): void {
  const { data, maps, notes } = names.draft
  const way = looksWithHouse(house)
  const gone = new Set(house.things.map(({ id }) => id))
  const led = <T>(one: T, name: string | undefined, runsAt: readonly ListPlace[] | null): T => {
    const { isCertain, moved } = way(runsAt)
    const seen = new Set<string>()
    const now = withLooks(one, (at) => {
      const to = moved(at)
      const { tileX, tileY } = (isCertain && to) || at
      if (to) seen.add(`${tileX},${tileY}`)
      return isCertain ? to : null
    })
    const tiles = [...seen].join(' and ')
    if (seen.size > 0 && isCertain) notes.push(`The camera of "${name}" looks at ${tiles} now.`)
    else if (seen.size > 0) {
      notes.push(
        `The camera of "${name}" still looks at ${tiles}, for that scene may run on another map than the house.`,
      )
    }
    return now
  }
  data.entityLibrary = data.entityLibrary?.map((entity) => led(entity, entity.name, places.ofEntity(entity.id)))
  data.items = data.items?.map((item) => led(item, resolveText(item.name, 'en', 'en'), null))
  data.routines = data.routines?.map((routine) => led(routine, routine.name, places.ofRoutine(routine.id)))
  for (const map of maps) {
    map.objectPlacements = map.objectPlacements?.map((thing) => {
      const name = resolvePlacementDefinition(thing, data.entityLibrary ?? [])?.name
      return led(thing, name, [{ mapId: gone.has(thing.id) ? house.mapId : map.id, placementId: thing.id }])
    })
  }
}

function openCanvas(map: MapData, at: string, { sheets, names }: Work): MapCanvas {
  const canvas = new MapCanvas(map, sheets, names.draft.mark)
  return canvas.open('ground').length > 0
    ? canvas
    : refuse(at, `the ground of ${map.id} is locked in the maker, or hidden`)
}

/** What is there in the place of a house. */
function whyNone({ map, x, y }: Place, { resource }: MapCanvas, { names }: Work): string {
  const library = names.draft.data.entityLibrary ?? []
  const [there] = (map.objectPlacements ?? [])
    .filter(({ tileX, tileY }) => tileX === x && tileY === y)
    .flatMap((one) => resolvePlacementDefinition(one, library)?.name ?? [])
  const isWall = blockedTiles(resource, [{ tileX: x, tileY: y }]).has(tileKey(x, y))
  const lies = groundNameAt(resource, x, y) ?? (isWall ? 'a wall' : 'the ground')
  const byName = there ? `. By name it goes: {"move": "${there}", "to": …}` : ''
  return `no house and no tree is at ${map.id} ${x},${y}, only ${lies}${byName}`
}

function pictureName({ spriteSetId, cells }: HouseOnMap, { sheets }: Work): string {
  const sheet = sheets.get(spriteSetId)?.data
  const [first] = cells
  const found = sheet && first && pieceOfSprite(sheet, first.spriteId)
  return (found && namesInPiece(sheet.sprites, found.piece).name) || `${spriteSetId}#${first?.spriteId}`
}

const boxOf = ({ x, y, columns, rows }: PieceArea) => ({ from: [x, y], to: [x + columns - 1, y + rows - 1] }) as const
