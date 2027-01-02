import {
  BUILT_IN_GAME_SYSTEMS,
  type ComponentData,
  type EntityDefinition,
  type GameProjectData,
  isPerson,
  type MapData,
  type ObjectPlacement,
  resolvePlacementDefinition,
  resolveText,
  sameBounds,
  sameJsonValue,
  startFlags,
  type LocalizedText,
} from '@pixelrpg/engine'
import { readDoorTeleport } from '@pixelrpg/gjs/door-target'

import { placesOf } from '../../services/placed-things.ts'
import type { GameFacts } from '../game-facts.ts'
import { areasTold } from './areas.ts'
import { bridgeTold } from './bridges.ts'
import { lockedTold } from './door-locks.ts'
import type { PlaceChange } from '../../services/built-step.ts'
import type { ChangedRecord } from '../../services/step-records.ts'
import type { MapChange, WholeMap } from '../../services/step-maps.ts'
import type { Difference } from './difference.ts'
import { airTold, airWords } from './map-air.ts'
import { edgesTold, lostWith } from './maps-that-go.ts'
import type { NameChange } from './names-changed.ts'
import { movesTold } from './picture-moves.ts'
import type { SizeChange } from './sizes.ts'
import { whoPlaysTold } from './who-plays.ts'

/** The fields of a call that a component belongs to, where they have one. */
const FIELD_OF: Readonly<Record<string, string>> = {
  visual: 'looks',
  'npc-route': 'moves',
  dialogue: 'talk',
  actions: 'talk',
  presence: 'only_while',
  item: 'gives',
  trigger: 'starts',
  collision: 'blocks',
  carriable: 'carried',
  teleport: 'to',
  'spawn-point': 'where the hero looks',
  movement: 'speed',
  hostile: 'enemy',
  weapon: 'fights',
  stats: 'hearts',
  hurtbox: 'hearts',
  invulnerable: 'hearts',
}

/** And where a component holds several of them, by what in it is another way. */
const FIELD_IN: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  'npc-route': { waypoints: 'round' },
  hostile: { behaviour: 'moves', dropItemId: 'leaves', dropChance: 'leaves', respawn: 'comes_back' },
}

/** The same for what an item, a task or a memory is made of. */
const PART_OF: Readonly<Record<string, string>> = {
  title: 'name',
  icon: 'looks',
  slot: 'worn',
  modifiers: 'strength or protects',
  note: 'help',
  showWhen: 'from',
  doneWhen: 'done',
}

/** What a call did, by name and place: `New: Baker (person) at village 6,9`. */
export function differenceWords(
  before: GameFacts,
  after: GameFacts,
  {
    records,
    maps,
    places,
    systems,
    start,
    sizes = [],
    names = [],
    airs = [],
    areas = [],
    floors = [],
    bridges = [],
    moves = [],
  }: Difference,
  /** The ids of what went along with a house or made way for one, which is told with the house. */
  along: ReadonlySet<string> = new Set(),
): string[] {
  const all = [
    ...maps.map((change) => mapTold(change, after)),
    ...names.map((change) => nameTold(change)),
    ...whoPlaysTold(before.data, after.data).map((words): Told => ({ title: 'Changed', words })),
    ...sizes.map((size) => sizeTold(size, before, after)),
    ...bridges.map((one): Told => ({ title: 'Changed', words: bridgeTold(one) })),
    ...moves.map((one): Told => ({ title: 'Changed', words: movesTold(one) })),
    ...airs.map((air): Told => ({ title: 'Changed', words: `the map ${air.mapId}: ${airTold(air, after)}` })),
    ...areas.flatMap(areasTold),
    ...floors.map(({ mapId }): Told => ({ title: 'Changed', words: `the map ${mapId}: its ground` })),
    ...records.map((change) => recordTold(change, after)),
    ...movesTogether(places).map((change) => placeTold(change, before, after, along)),
  ]
  const titled = (['New', 'Changed', 'Gone'] as const).flatMap((title) => {
    const told = [...new Set(all.filter((one) => one?.title === title).map((one) => one?.words))]
    return told.length > 0 ? [`${title}: ${told.join(' · ')}.`] : []
  })
  const on = Object.entries(systems?.after ?? {}).filter(
    ([id, { enabled }]) => enabled && !systems?.before?.[id]?.enabled && !BUILT_IN_GAME_SYSTEMS[id]?.editor.base,
  )
  const began = start?.before ? `, not on ${start.before}` : ''
  const begins = start?.after ? [`The game begins on ${startTold(start.after, after)} now${began}.`] : []
  return [...titled, ...begins, ...(on.length > 0 ? [`Switched on for it: ${on.map(([id]) => id).join(', ')}.`] : [])]
}

function startTold(mapId: string, { data, maps }: GameFacts): string {
  const [flag] = startFlags(
    maps.find(({ id }) => id === mapId),
    data.entityLibrary ?? [],
  )
  return flag ? `${mapId} ${tileOf(flag)}` : mapId
}

interface Told {
  readonly title: 'New' | 'Changed' | 'Gone'
  readonly words: string
}

const titleOf = ({ before, after }: { readonly before: unknown; readonly after: unknown }): Told['title'] =>
  before ? (after ? 'Changed' : 'Gone') : 'New'

const KINDS = { flags: 'the game remembers', items: 'item', tasks: 'task', routines: 'scene' } as const

function recordTold(change: ChangedRecord, after: GameFacts): Told {
  const title = titleOf(change)
  if (change.list !== 'entityLibrary') {
    const entry = (change.after ?? change.before) as { name?: LocalizedText; title?: LocalizedText }
    const parts = change.before && change.after ? `: ${partsChanged(change.before, change.after).join(', ')}` : ''
    return { title, words: `${KINDS[change.list]} "${resolveText(entry.name ?? entry.title, 'en', 'en')}"${parts}` }
  }
  const entity = (change.after ?? change.before) as EntityDefinition
  const kind = isPerson(entity) ? 'person' : 'thing'
  if (change.before && change.after) {
    return { title, words: `${entity.name} (${kind}): ${fieldsChanged(change.before, change.after).join(', ')}` }
  }
  const at = placesOf(entity.id, after.maps).map(({ mapId, placement }) => `${mapId} ${tileOf(placement)}`)
  const where = title === 'Gone' ? '' : at.length > 0 ? ` at ${at.join(' and ')}` : ', on no map yet'
  return { title, words: `${entity.name} (${kind})${where}` }
}

/** A map with the doors and the like on it, which no list of the game has. */
function mapTold({ id, before, after }: MapChange, facts: GameFacts): Told {
  const { reference, data } = (after ?? before) as WholeMap
  const own = (data.objectPlacements ?? []).flatMap((one) =>
    one.inline ? [`${calledThere(one.inline, facts.data)} at ${tileOf(one)}`] : [],
  )
  const size = [`${data.columns} columns`, `${data.rows} rows`, ...airWords(data, facts)].join(', ')
  const words = `the map ${reference.name ?? id} (${id})`
  if (!after) return { title: 'Gone', words }
  return { title: 'New', words: `${words}, ${size}${own.length > 0 ? `, with ${own.join(' and ')}` : ''}` }
}

function nameTold({ mapId, before, after }: NameChange): Told {
  const [was, is] = [before, after].map((text) => resolveText(text, 'en', 'en'))
  const now = was === is ? 'has other words for its name in another language' : `is called "${is}" now, not "${was}"`
  return { title: 'Changed', words: `${mapId === null ? 'the game' : `the map ${mapId}`} ${now}` }
}

function sizeTold(size: SizeChange, before: GameFacts, after: GameFacts): Told {
  const [was, is] = [before, after].map(({ maps }) => maps.find(({ id }) => id === size.mapId))
  const isCut = !sameBounds(size.room, size.after)
  const lost = was && isCut ? lostWith(withoutMoved(was, is), size.after, before) : []
  const gone = lost.length > 0 ? `, and gone with it ${lost.join(', ')}` : ''
  return { title: 'Changed', words: `the map ${size.mapId}: ${edgesTold(size.after)}${gone}` }
}

/** `was` without whoever walked off the part that went. */
function withoutMoved(was: MapData, is?: MapData): MapData {
  const there = new Set(is?.objectPlacements?.map(({ id }) => id))
  return { ...was, objectPlacements: was.objectPlacements?.filter(({ id }) => !there.has(id)) }
}

/** A door is mostly called as the map it leads to, so it says that it is one. */
function calledThere(entity: EntityDefinition, data: GameProjectData): string {
  const { targetMapId, targetTileX: x, targetTileY: y } = readDoorTeleport(entity.components) ?? {}
  if (!targetMapId) return `"${entity.name}"`
  const locked = lockedTold(entity, data).map((words) => `, which ${words}`)
  return `the door "${entity.name}" to ${targetMapId} ${x},${y}${locked.join('')}`
}

/** What became of the lock of a door, which would be a talk otherwise. */
function lockChanged(
  [old, before]: [EntityDefinition, GameFacts],
  [now, after]: [EntityDefinition, GameFacts],
): string[] {
  const [was, is] = [lockedTold(old, before.data), lockedTold(now, after.data)]
  if (sameJsonValue(was, is)) return []
  return is.length > 0 ? is : ['is open for everybody']
}

type Moved = PlaceChange & { readonly fromMap?: string }

/** Whoever goes to another map is gone from one and new on the other, and that is one move. */
function movesTogether(places: readonly PlaceChange[]): Moved[] {
  const cameFrom = new Map(places.filter(({ after }) => !after).map((one) => [one.id, one]))
  const went = new Set(places.filter(({ before, id }) => !before && cameFrom.has(id)).map(({ id }) => id))
  return places
    .filter(({ after, id }) => after || !went.has(id))
    .map((one): Moved => {
      const from = one.before ? undefined : cameFrom.get(one.id)
      return from ? { ...one, before: from.before, fromMap: from.mapId } : one
    })
}

/** `null` for a place that comes or goes with whoever stands there, or went with a house or out of its way: it was told with them. */
function placeTold(
  { mapId, fromMap, before: was, after: is }: Moved,
  before: GameFacts,
  after: GameFacts,
  along: ReadonlySet<string>,
): Told | null {
  const [old, now] = [was && definitionOf(was, before), is && definitionOf(is, after)]
  const thing = now ?? old
  const [name, called] = [
    thing?.name ?? 'something',
    thing ? calledThere(thing, (now ? after : before).data) : 'something',
  ]
  const title = titleOf({ before: was, after: is })
  if (!is && was && along.has(was.id)) return null
  if (!was || !is) {
    const { defId } = (is ?? was) as ObjectPlacement
    const isTold = [before, after].some(({ data }) => defId && !data.entityLibrary?.some(({ id }) => id === defId))
    return isTold ? null : { title, words: `${called} at ${mapId} ${tileOf((is ?? was) as ObjectPlacement)}` }
  }
  const isThereStill = !fromMap && tileOf(was) === tileOf(is)
  const moved = isThereStill ? [] : [`from ${fromMap ? `${fromMap} ` : ''}${tileOf(was)}`]
  const lock = old && now ? lockChanged([old, before], [now, after]) : []
  const fields = old && now ? fieldsChanged(old, now).filter((field) => lock.length === 0 || field !== 'talk') : []
  if (along.has(is.id) && lock.length === 0 && fields.every((field) => field === 'round')) return null
  return { title, words: `${name} at ${mapId} ${tileOf(is)}: ${[...moved, ...lock, ...fields].join(', ')}` }
}

const tileOf = ({ tileX, tileY }: ObjectPlacement) => `${tileX},${tileY}`
const definitionOf = (placement: ObjectPlacement, { data }: GameFacts) =>
  resolvePlacementDefinition(placement, data.entityLibrary ?? [])

function fieldsChanged(before: EntityDefinition, after: EntityDefinition): string[] {
  const of = ({ components }: EntityDefinition, type: string): ComponentData | undefined =>
    components.find((one) => one.type === type)
  const types = new Set([...before.components, ...after.components].map(({ type }) => type))
  const isRenamed = before.name !== after.name || !sameJsonValue(before.names, after.names)
  const changed = [...types].filter((type) => !sameJsonValue(of(before, type), of(after, type)))
  const isOtherwise = !sameJsonValue(before.states ?? [], after.states ?? [])
  return [
    ...new Set([
      ...(isRenamed ? ['name'] : []),
      ...changed.flatMap((type) => fieldsIn(type, of(before, type), of(after, type))),
      ...(isOtherwise ? ['while'] : []),
    ]),
  ]
}

function fieldsIn(type: string, before?: ComponentData, after?: ComponentData): string[] {
  const field = FIELD_OF[type] ?? type
  return before && after ? keysChanged(before, after).map((key) => FIELD_IN[type]?.[key] ?? field) : [field]
}

const partsChanged = (before: object, after: object): string[] => [
  ...new Set(keysChanged(before, after).map((key) => PART_OF[key] ?? key)),
]

function keysChanged(before: object, after: object): string[] {
  const [was, is] = [before, after] as Readonly<Record<string, unknown>>[]
  const keys = [...new Set([...Object.keys(was), ...Object.keys(is)])]
  return keys.filter((key) => !sameJsonValue(was[key], is[key]))
}
