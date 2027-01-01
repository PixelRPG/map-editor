import {
  blockedTiles,
  boundsOf,
  doorwayOf,
  houseAt,
  housesThatGo,
  type HouseWay,
  type HouseOnMap,
  isClosedFor,
  layHouse,
  type MapData,
  onMap,
  pieceOfSprite,
  type PieceArea,
  resolvePlacementDefinition,
  takeHouse,
  tileKey,
  type ListPlaces,
  listPlaces,
  type LookedAtHouse,
  looksWithHouse,
  withLooks,
  withZonesMoved,
  zonesOfHouse,
  withArrivals,
} from '@pixelrpg/engine'
import { groundNameAt, namesInPiece } from '@pixelrpg/engine/stage'

import { type ListOwner, listOwners, waysToHouse } from '../../services/list-owners.ts'
import type { Asked } from '../asked.ts'
import { boxWords } from '../place-words.ts'
import { putAreas } from './areas.ts'
import { type Built, stepAside } from './buildings.ts'
import { refuse } from './faults.ts'
import { takeAlong } from './gone-houses.ts'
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
  const inTheWay = housesThatGo(onto.houses, { stamp: hand.stamp, origin: onMap(wanted, area, bounds) }).map((one) => ({
    ...one,
    name: one.name ?? pictureName(one, work),
  }))
  const laid = layHouse(onto.houses, hand, wanted, library)
  onto.done()

  const places = listPlaces(draft.data, draft.maps)
  const order = from.map.objectPlacements?.map(({ id }) => id) ?? []
  const gone = new Set(hand.things.map(({ id }) => id))
  from.map.objectPlacements = from.map.objectPlacements?.filter(({ id }) => !gone.has(id))
  const painted = mapOnData(to.map, sheets)
  ground.set(to.map.id, painted)
  if (isOtherMap) ground.set(from.map.id, mapOnData(from.map, sheets))

  const own = { own: gone, zones: isOtherMap ? [] : zonesOfHouse(from.map, area) }

  const { x, y } = laid.area
  const said = boxWords(boxOf(laid.area))
  const where = isOtherMap ? `on ${to.map.id} ` : ''
  const along = [...new Set(laid.things.flatMap((thing) => resolvePlacementDefinition(thing, library)?.name ?? []))]
  const nearest = x !== wanted.x || y !== wanted.y ? ' That is as near as it fits on the map.' : ''
  draft.notes.push(
    `${name} ${boxWords(boxOf(area))} stands ${where}at ${said} now${along.length > 0 ? `, with ${along.join(', ')}` : ''}.${nearest}`,
  )
  takeAlong(inTheWay, { map: to.map, resource: painted, work }, own)
  // Asked before its own things are there, for a start in a room came with it.
  const doorway = doorwayOf(house, hand.things, library)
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
  return () => leadThere(way, work)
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
function leadThere(way: HouseWay, { names, ground }: Work): void {
  const { data, maps, notes } = names.draft
  const leads = waysToHouse(way, data.entityLibrary ?? [], ground.get(way.to.mapId))
  for (const owner of listOwners(data, maps, listPlaces(data, maps))) {
    const told = new Set<string>()
    const now = withArrivals(owner.record, (at) => {
      const to = leads(owner.onMaps)(at)
      if (to) told.add(`${to.mapId} ${to.tileX},${to.tileY}`)
      return to
    })
    if (told.size === 0) continue
    put(now, owner, names.draft)
    notes.push(`"${owner.name}"${whereIs(owner)} leads to ${[...told].join(' and ')} now.`)
  }
}

function whereIs(owner: ListOwner): string {
  if (owner.kind === 'placement') return ` at ${owner.mapId} ${owner.record.tileX},${owner.record.tileY}`
  return owner.onMaps.length > 0 ? ` on ${owner.onMaps.join(', ')}` : ''
}

/** Lets the camera of every scene that showed the house look at it where it is now, and says where that is not certain. */
function lookThere(house: LookedAtHouse, places: ListPlaces, { names }: Work): void {
  const { data, maps, notes } = names.draft
  const way = looksWithHouse(house)
  const gone = new Set(house.things.map(({ id }) => id))
  for (const owner of listOwners(data, maps, places)) {
    const isGone = owner.kind === 'placement' && gone.has(owner.record.id)
    const { isCertain, moved } = way(isGone ? [{ mapId: house.mapId, placementId: owner.record.id }] : owner.runsAt)
    const seen = new Set<string>()
    const now = withLooks(owner.record, (at) => {
      const to = moved(at)
      const { tileX, tileY } = (isCertain && to) || at
      if (to) seen.add(`${tileX},${tileY}`)
      return isCertain ? to : null
    })
    if (seen.size === 0) continue
    const tiles = [...seen].join(' and ')
    if (isCertain) {
      put(now, owner, names.draft)
      notes.push(`The camera of "${owner.name}" looks at ${tiles} now.`)
    } else {
      notes.push(
        `The camera of "${owner.name}" still looks at ${tiles}, for that scene may run on another map than the house.`,
      )
    }
  }
}

/** Puts a record into the draft in the place of `owner`'s. */
function put(
  now: ListOwner['record'],
  { kind, record: { id }, ...owner }: ListOwner,
  { data, maps }: Work['names']['draft'],
): void {
  const into = <T extends { id: string }>(list: readonly T[] | undefined) =>
    list?.map((one) => (one.id === id ? (now as unknown as T) : one))
  if (kind === 'entity') data.entityLibrary = into(data.entityLibrary)
  else if (kind === 'item') data.items = into(data.items)
  else if (kind === 'routine') data.routines = into(data.routines)
  else {
    for (const map of maps) {
      if ('mapId' in owner && map.id === owner.mapId) map.objectPlacements = into(map.objectPlacements)
    }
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
