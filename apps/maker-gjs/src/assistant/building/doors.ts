import {
  blockedTiles,
  boundsOf,
  type EntityDefinition,
  type Facing,
  isFacing,
  isInBounds,
  type LocalizedText,
  type MapData,
  type MapResource,
  nameText,
  type ObjectPlacement,
  pieceOfSprite,
  resolvePlacementDefinition,
  tileKey,
  type TileSprite,
  withNameText,
} from '@pixelrpg/engine'
import { lockOf } from '@pixelrpg/gjs/door-lock'
import {
  planDoorBack,
  readDoorTeleport,
  type Tile,
  wayOutOfDoor,
  withDoorTargetComponents,
} from '@pixelrpg/gjs/door-target'

import { doorLeftBehind, doorRoom, doorsTo, isBeside, standingRoom } from '../../services/door-sides.ts'
import type { PlacedThing } from '../../services/placed-things.ts'
import type { Asked } from '../asked.ts'
import { roomBehind } from './door-room.ts'
import { asksForLock, LOCK_FIELDS, withLock } from './door-locks.ts'
import type { Draft } from './draft.ts'
import { refuse, shown } from './faults.ts'
import { mapOnData } from './map-canvas.ts'
import { HERO, layerFor, type Place, placeAsked, placesAsked, roomFor } from './places.ts'
import { aboutOf, looks, onlyWhile, type Traits, withPart, withTraits } from './traits.ts'
import { putBack } from './whom.ts'
import type { ChangeKind, Work } from './work.ts'

const DOOR: Traits<EntityDefinition> = {
  looks: {
    about:
      'its picture, "garden#188"; then one presses in front of it. Without it nobody sees it and one walks onto it, as into the painted door of a house or at the end of a path',
    make: looks,
  },
  only_while: onlyWhile,
}

/** One end of a way. */
interface DoorPlace extends Place {
  /** Whichever way one walks into it. */
  readonly heading: Facing
}

/** A way to another place, and the way back. */
export const door: ChangeKind = {
  itself: '["map", column, row]',
  fields: {
    to: 'where one comes out, ["map", column, row]; "up", "down", "left" or "right" behind it is where one looks then',
    room: 'in place of "to": true makes a room behind the door of a house or a cave, with furniture and a door back; or the name for it',
    back: 'the door back is made by itself beside "to". false for none, ["map", column, row] for its place, true for one more where a door leads back from elsewhere',
    ...LOCK_FIELDS,
    ...aboutOf(DOOR),
    name: 'also {"en": "…", "de": "…"}; without it the name of the map it leads to',
  },
  about: [
    '"door" is where it is; a list of such places for a wide way. A door that is there already leads there from now on; without "to" it still leads where it did, and only the rest changes.',
    'look_at_place names the painted door of a house. A wall one walks into there is opened.',
  ],
  example: { door: ['village', 30, 20], to: ['garden', 20, 12] },
  begin(asked, work) {
    const at = asked.nameOf('door')
    const places = placesAsked(asked.value('door'), at, work.names)
    if (asked.has('to') && asked.has('room')) return refuse(at, 'expected "to" or "room", and not both')
    const begun = asked.has('to') || asked.has('room') ? makeDoors : changeDoors
    begun(places, asked, work)
    // An item that is made further down has its name by then. The way back stays open.
    return () => {
      if (asksForLock(asked)) lockDoors(places, asked, work)
    }
  },
}

/** What is another way with doors that still lead where they did. */
function changeDoors(places: readonly Place[], asked: Asked, work: Work): void {
  const at = asked.nameOf('door')
  if (asked.written().length === 1) refuse(at, 'expected "to", ["map", column, row], or "room": true')
  if (asked.has('back')) refuse(asked.nameOf('back'), 'goes with "to"')
  for (const place of places) {
    if (!doorOn(place.map, place, work)) {
      refuse(at, `no door is at ${place.map.id} ${place.x},${place.y} yet. "to" says where a new one leads`)
    }
    putDoor(headed(place, work), null, asked, work)
  }
}

function lockDoors(places: readonly Place[], asked: Asked, work: Work): void {
  const { names } = work
  for (const place of places) {
    const old = doorOn(place.map, place, work)
    if (!old) continue
    const entity = withLock(old.entity, asked, names)
    if (places.length > 1 && lockOf(entity)?.itemId) {
      refuse(asked.nameOf('locked'), 'an item opens one door. Lock a wide way with what the game remembers')
    }
    putBack({ entity: old.entity, there: { map: place.map, placement: old.placement } }, entity, names)
  }
}

function makeDoors(places: readonly Place[], asked: Asked, work: Work): void {
  const at = asked.nameOf('door')
  const [first] = places
  const from = headed(first, work)
  const made = asked.has('room')
    ? roomBehind(asked, from, work, { definition: backDoor(from, asked, work), out: wayOut(from, at, work) })
    : null
  const target = made ?? targetAsked(asked, from, work)
  for (const place of places) putDoor(headed(place, work), target, asked, work)
  if (!made) wayBack(from, target, asked, work)
}

function targetAsked(asked: Asked, { heading }: DoorPlace, work: Work): DoorPlace {
  const [value, at] = [asked.value('to'), asked.nameOf('to')]
  const [facing, isLong] = Array.isArray(value) ? [value[3], value.length === 4] : []
  if (isLong && !isFacing(facing)) return refuse(at, `expected up, down, left or right, not ${shown(facing)}`)
  const place = placeAsked(isLong ? (value as unknown[]).slice(0, 3) : value, at, work.names)
  // Whoever arrives in a wall, or on another door, does not get on.
  roomFor(HERO, place, at, work)
  return { ...place, heading: isLong ? facing : heading }
}

/** `place` with the way one walks into it: up into a house, and out at the nearest edge of a map. */
function headed(place: Place, work: Work): DoorPlace {
  const { map, x, y } = place
  const { x: left, y: top } = map.origin ?? { x: 0, y: 0 }
  const walls = blockedTiles(groundOf(map, work), [
    { tileX: x, tileY: y - 1 },
    { tileX: x, tileY: y + 1 },
  ])
  const [above, below] = [walls.has(tileKey(x, y - 1)), walls.has(tileKey(x, y + 1))]
  if (above !== below) return { ...place, heading: above ? 'up' : 'down' }
  const edges: readonly [Facing, number][] = [
    ['up', y - top],
    ['down', top + map.rows - 1 - y],
    ['left', x - left],
    ['right', left + map.columns - 1 - x],
  ]
  const [nearest, distance] = edges.toSorted((a, b) => a[1] - b[1])[0]
  return { ...place, heading: distance <= AT_EDGE ? nearest : 'up' }
}

/** So near to the edge a way leads out over it. */
const AT_EDGE = 2

/** The map as it is by now in this call, for its walls and its things. */
function groundOf(map: MapData, { ground, sheets }: Work): MapResource {
  const known = ground.get(map.id)
  if (known?.mapData === map) return known
  const resource = mapOnData(map, sheets)
  ground.set(map.id, resource)
  return resource
}

const libraryOf = ({ names }: Work) => names.draft.data.entityLibrary ?? []

/** Where one comes out of a door, or refused: then nobody could go in either. */
function wayOut({ map, x, y, heading }: DoorPlace, at: string, work: Work): { tile: Tile; facing: Facing } {
  const out = wayOutOfDoor(standingRoom(groundOf(map, work), libraryOf(work), { x, y }), heading)
  return out ?? refuse(at, `nobody gets to ${x},${y} on ${map.id}: nothing beside it is free`)
}

/** What a door is called that nobody named: as the map it leads to, in all its languages. */
function mapName(id: string, { data, languages }: Draft): LocalizedText {
  return nameText(data.maps.find((one) => one.id === id) ?? { name: id }, languages)
}

/** Without `to` the door is there, and leads where it did. */
function putDoor(from: DoorPlace, to: DoorPlace | null, asked: Asked, work: Work): void {
  const { draft } = work.names
  const { map, x, y } = from
  const at = asked.nameOf('door')
  const old = doorOn(map, { x, y }, work)
  const called = asked.has('name') ? draft.words(asked.value('name'), asked.nameOf('name')) : undefined
  const name = called ?? (old || !to ? undefined : mapName(to.map.id, draft))
  const begun = old?.entity ?? { id: '', name: '', components: [] }
  const named = name === undefined ? begun : withNameText(begun, name, draft.languages)
  const looking = withTraits(named, DOOR, asked, work)
  const whole = old ? looking : finished(looking)
  const entity = to ? withTarget(whole, to) : whole
  if (old) {
    putBack({ entity: old.entity, there: { map, placement: old.placement } }, entity, work.names)
    if (to) noteLeftBehind({ mapId: map.id, placement: old.placement }, draft)
    // Somebody may have painted a wall over it since.
    openFor(entity, from, work)
  } else {
    lay(entity, from, at, work)
  }
  wayOut(from, at, work)
}

/** With what makes it go off: a step onto one that nobody sees, a press before one that is in the way. */
function finished(entity: EntityDefinition): EntityDefinition {
  const isSeen = entity.components.some(({ type }) => type === 'visual')
  const { components } = isSeen
    ? withPart(withPart(entity, { type: 'collision' }), { type: 'trigger', on: 'action-button' })
    : withPart(entity, { type: 'trigger', on: 'walk-onto' })
  const [template, icon] = isSeen ? ['door', 'go-next-symbolic'] : ['teleport', 'mail-forward-symbolic']
  return { ...entity, components, editorData: { template, icon } }
}

function withTarget(entity: EntityDefinition, { map, x, y, heading }: DoorPlace): EntityDefinition {
  const teleport = { type: 'teleport', targetMapId: map.id, targetTileX: x, targetTileY: y, facing: heading } as const
  return { ...entity, components: withDoorTargetComponents(entity.components, teleport) }
}

/** Puts a door that is only there on its tile, and opens the wall one walks into with it. */
function lay(entity: EntityDefinition, place: Place, at: string, work: Work): void {
  const { map, x, y } = place
  // A door may be in a wall; on somebody, or beyond the edge, it may not.
  roomFor({ ...entity, components: [] }, place, at, work)
  openFor(entity, place, work)
  const to = readDoorTeleport(entity.components)?.targetMapId
  const id = work.names.draft.newPlacementId(`door-to-${to}`)
  const placement: ObjectPlacement = { id, layerId: layerFor(map), tileX: x, tileY: y, inline: { ...entity, id } }
  map.objectPlacements = [...(map.objectPlacements ?? []), placement]
}

/** Opens the wall one walks into with a door nobody sees. */
function openFor({ components }: EntityDefinition, place: Place, work: Work): void {
  if (components.some(({ type }) => type === 'visual') || !openWall(place, work)) return
  const { map, x, y } = place
  const looks = isPaintedDoor(place, work) ? '' : ' and still looks like a wall: a ground painted there shows the way'
  work.names.draft.notes.push(`The wall at ${map.id} ${x},${y} is open now${looks}.`)
}

/** Whether a tile is a part of a painted house, whose door one sees. */
const isPaintedDoor = ({ map, x, y }: Place, { sheets }: Work): boolean =>
  map.layers.some(({ sprites = [] }) =>
    sprites.some((one) => one.x === x && one.y === y && pieceOfSprite(sheets.get(one.spriteSetId)?.data, one.spriteId)),
  )

/** Lets one walk onto a tile, whatever is painted there. */
function openWall({ map, x, y }: Place, work: Work): boolean {
  if (blockedTiles(groundOf(map, work), [{ tileX: x, tileY: y }]).size === 0) return false
  const isWall = ({ spriteSetId, spriteId, solid }: TileSprite) => {
    const known = work.sheets.get(spriteSetId)?.data?.sprites.find(({ id }) => id === spriteId)
    return solid ?? (known?.solid === true || known?.colliders !== undefined)
  }
  map.layers = map.layers.map((layer) => ({
    ...layer,
    sprites: layer.sprites?.map((sprite) =>
      sprite.x === x && sprite.y === y && isWall(sprite) ? { ...sprite, solid: false } : sprite,
    ),
  }))
  work.ground.set(map.id, mapOnData(map, work.sheets))
  return true
}

export function doorOn(
  map: MapData,
  { x, y }: Tile,
  work: Work,
): { placement: ObjectPlacement; entity: EntityDefinition } | null {
  for (const placement of map.objectPlacements ?? []) {
    if (placement.tileX !== x || placement.tileY !== y) continue
    const entity = resolvePlacementDefinition(placement, libraryOf(work))
    if (entity && readDoorTeleport(entity.components)) return { placement, entity }
  }
  return null
}

/** Whether there is a door on that tile that leads to a map. */
export const leadsSomewhere = (map: MapData, tile: Tile, work: Work): boolean =>
  Boolean(readDoorTeleport(doorOn(map, tile, work)?.entity.components)?.targetMapId)

/** One like the door that was asked for, called as the map that one is on. It leads nowhere yet. */
function backDoor({ map }: Place, asked: Asked, work: Work): EntityDefinition {
  const { draft } = work.names
  const begun = withNameText({ id: '', name: '', components: [] }, mapName(map.id, draft), draft.languages)
  return finished(withTraits(begun, DOOR, asked, work))
}

/** Lays the door back beside where one arrives, unless one leads back from there already. */
function wayBack(from: DoorPlace, to: DoorPlace, asked: Asked, work: Work): void {
  const { draft } = work.names
  const at = asked.nameOf('back')
  const back = asked.value('back')
  if (back === false) return
  const there = Array.isArray(back) ? null : backAlready(from, to, work)
  if (there && (there.isBeside || back !== true)) {
    const more = there.isBeside ? '' : '; "back": true makes one here as well'
    draft.notes.push(`${there.words} leads back to ${from.map.id} already${more}.`)
    return
  }
  const out = wayOut(from, asked.nameOf('door'), work)
  const entity = withTarget(backDoor(from, asked, work), { ...from, ...out.tile, heading: out.facing })
  const place = asked.has('back') && back !== true ? backAsked(back, at, to, work) : backBeside(entity, from, to, work)
  if (place) lay(entity, place, at, work)
  else draft.notes.push(`No door back was made: nothing beside ${to.map.id} ${to.x},${to.y} is free for it.`)
}

/** The door that leads back from where one arrives, the one beside it before any other. */
function backAlready(from: DoorPlace, to: DoorPlace, work: Work) {
  const doors = doorsTo(from.map.id, groundOf(to.map, work), libraryOf(work))
  const beside = doors.find(({ placement: { tileX: x, tileY: y } }) => isBeside({ x, y }, to))
  const there = beside ?? doors[0]
  if (!there) return null
  const { tileX, tileY } = there.placement
  return { words: `"${there.name}" at ${to.map.id} ${tileX},${tileY}`, isBeside: beside !== undefined }
}

function backAsked(value: unknown, at: string, to: DoorPlace, { names }: Work): Place {
  const place = placeAsked(value, at, names)
  if (place.map !== to.map) return refuse(at, `has to be on ${to.map.id}, where one comes out`)
  // One would go back the moment one arrives.
  return place.x === to.x && place.y === to.y ? refuse(at, 'has to be another tile than "to"') : place
}

function backBeside(entity: EntityDefinition, from: DoorPlace, to: DoorPlace, work: Work): Place | null {
  const [source, arrival] = [from, to].map(({ map, x, y }) => ({ resource: groundOf(map, work), tile: { x, y } }))
  const { map } = to
  const gap = gapBehind(to, arrival.resource)
  if (gap) return { map, ...gap }
  const plan = planDoorBack({
    source: standingRoom(source.resource, libraryOf(work), source.tile),
    arrival: doorRoom(arrival.resource, libraryOf(work), arrival.tile, entity),
    facing: to.heading,
  })
  return plan && { map, ...plan.placeAt }
}

/**
 * The tile in the outer wall of a room behind who comes in, `null` where there is
 * none. Nobody painted a gap there, and the door back belongs into the wall and
 * not in the middle of the floor.
 */
function gapBehind({ map, x, y, heading }: DoorPlace, resource: MapResource): Tile | null {
  const [right, down] = { up: [0, 1], down: [0, -1], left: [1, 0], right: [-1, 0] }[heading]
  const [behind, further] = [1, 3].map((steps) => ({ x: x + right * steps, y: y + down * steps }))
  const isOuter = isInBounds(boundsOf(map), behind.x, behind.y) && !isInBounds(boundsOf(map), further.x, further.y)
  const isTaken = map.objectPlacements?.some(({ tileX, tileY }) => tileX === behind.x && tileY === behind.y)
  const isWall = blockedTiles(resource, [{ tileX: behind.x, tileY: behind.y }]).size > 0
  return isOuter && isWall && !isTaken ? behind : null
}

/** Says of a door that is gone or leads elsewhere which one still comes out where it was. */
export function noteLeftBehind(gone: PlacedThing, { data, maps, notes }: Draft): void {
  const left = doorLeftBehind(gone, maps, data.entityLibrary)
  if (!left) return
  const { tileX, tileY } = left.placement
  const name = resolvePlacementDefinition(left.placement, data.entityLibrary ?? [])?.name
  const { tileX: x, tileY: y } = gone.placement
  notes.push(`"${name}" at ${left.mapId} ${tileX},${tileY} still leads to ${gone.mapId}, beside ${x},${y}.`)
}
