import {
  canBeLifted,
  type ComponentData,
  type ComponentSpecRegistry,
  effectiveComponentRegistry,
  effectiveGameSystems,
  type EntityDefinition,
  type GameProjectData,
  heroIds,
  isCharacterEntity,
  type MapData,
  type ObjectPlacement,
  type SpriteRef,
  withAbility,
  withoutAbility,
} from '@pixelrpg/engine'

import { visualOf } from './entity-visuals.ts'
import { turnSystemOn } from './hero-kit.ts'
import { PictureKind } from './loose-picture.ts'
import type { ProjectStore } from './project-store.ts'
import type { UndoOffer } from './undo-toasts.ts'

/**
 * Which things of a game the hero can carry, and how one says so for each or for
 * all of them. A thing of the library is one row however often it stands about; one that is only
 * on a map is a row of its own.
 */

/** The game system that carries. */
export const CARRYING = 'carrying'

/** Why a thing cannot be carried, for a few words beside it. */
export enum NotCarried {
  Somebody = 'somebody',
  Enemy = 'enemy',
  PickedUp = 'picked-up',
  LeadsAway = 'leads-away',
  Sells = 'sells',
  Bed = 'bed',
  Opens = 'opens',
  SteppedOn = 'stepped-on',
  DoesSomething = 'does-something',
  Unseen = 'unseen',
  PartOfMore = 'part-of-more',
}

/** A thing of the library, or the one that a map alone has. */
export type CarriedHome =
  | { readonly kind: 'thing'; readonly id: string }
  | { readonly kind: 'placement'; readonly mapId: string; readonly id: string }

export interface CarriedRow {
  /** One, or all that look the same on one map and are not in the library. */
  readonly homes: readonly CarriedHome[]
  readonly thing: EntityDefinition
  /** On how many places it stands, on all maps together. */
  readonly places: number
  /** The map it is on, for one that no other map can have. */
  readonly mapName: string | null
  readonly isCarried: boolean
  /** Only in one of its states: a chest once it is open and empty. */
  readonly isLater: boolean
  /** Something one bumps into, by itself, which the game neither changes nor makes come and go. */
  readonly isLoose: boolean
  /** `null`: nothing is in the way. */
  readonly whyNot: NotCarried | null
}

/** The words a picture is found by. */
export type TagsOf = (picture: SpriteRef) => readonly string[]

/** What a picture is by itself. Without a sheet to ask it is a thing of its own. */
export type KindOf = (picture: SpriteRef) => PictureKind

type Project = Pick<GameProjectData, 'entityLibrary' | 'gameSystems' | 'playerActorId' | 'moreHeroes'>
type Parts = Pick<EntityDefinition, 'components' | 'states'>

/** What the components of a game are while it carries, whether it does already or not. */
export function carryingRegistry({ gameSystems = {} }: Pick<GameProjectData, 'gameSystems'>): ComponentSpecRegistry {
  return effectiveComponentRegistry({
    gameSystems: { ...gameSystems, [CARRYING]: { ...gameSystems[CARRYING], enabled: true } },
  })
}

/** Whether things are carried in this game at all. */
export function doesCarry(project: Pick<GameProjectData, 'gameSystems'> | null): boolean {
  return effectiveGameSystems(project).some(({ id }) => id === CARRYING)
}

/** Without what a switched off part of the game adds: that does nothing, so it is not in the way. */
function working({ components, states }: Parts, registry: ComponentSpecRegistry): Parts {
  const isOn = ({ type }: ComponentData) => type in registry
  return {
    components: components.filter(isOn),
    states: states?.map((state) => ({ ...state, components: state.components.filter(isOn) })),
  }
}

const hasCarriable = ({ components, states = [] }: Parts): boolean =>
  [components, ...states.map((state) => state.components)].flat().some(({ type }) => type === 'carriable')

/** Whether the hero lifts `thing` in a game that carries. */
export function isCarried(thing: Parts, registry: ComponentSpecRegistry): boolean {
  return canBeLifted(working(thing, registry))
}

const IN_THE_WAY: Readonly<Record<string, NotCarried>> = {
  hostile: NotCarried.Enemy,
  item: NotCarried.PickedUp,
  teleport: NotCarried.LeadsAway,
  shop: NotCarried.Sells,
  inn: NotCarried.Bed,
  movement: NotCarried.Somebody,
  'npc-route': NotCarried.Somebody,
}

/** Why the hero could not lift `thing` even if it were to be carried; `null` when they could. */
export function whyNotCarried(thing: EntityDefinition, registry: ComponentSpecRegistry): NotCarried | null {
  const now = working(thing, registry)
  const all = [now.components, ...(now.states ?? []).map(({ components }) => components)].flat()
  const types = new Set(all.map(({ type }) => type))
  const [clear] = Object.entries(IN_THE_WAY).flatMap(([type, why]) => (types.has(type) ? [why] : []))
  if (clear) return clear
  if (isCharacterEntity(thing)) return NotCarried.Somebody
  // One could take a gate away once it is open, and it would be a gate no more.
  if (now.states?.some(({ components }) => components.some(letsThrough))) return NotCarried.Opens
  if (!canBeLifted(withCarrying({ ...thing, ...now }, registry))) {
    const waits = all.some(({ type, on }) => type === 'trigger' && on === 'action-button')
    return waits || !types.has('trigger') ? NotCarried.DoesSomething : NotCarried.SteppedOn
  }
  return visualOf(thing)?.spriteSetId ? null : NotCarried.Unseen
}

const letsThrough = ({ type, blocking }: ComponentData): boolean => type === 'collision' && blocking === false

/** The same with its picture in mind: one tile of a table stays with the others. */
export function whyItStays(
  thing: EntityDefinition,
  registry: ComponentSpecRegistry,
  kindOf: KindOf,
): NotCarried | null {
  const picture = visualOf(thing)
  const isPart = picture !== null && kindOf(picture) === PictureKind.Part
  return whyNotCarried(thing, registry) ?? (isPart ? NotCarried.PartOfMore : null)
}

/** Whether the hero has to do something else with it first, before the button lifts it. */
export function isLiftedLater(thing: EntityDefinition, registry: ComponentSpecRegistry): boolean {
  const { components } = withCarrying({ ...thing, ...working(thing, registry) }, registry)
  return Boolean(thing.states?.length) && !canBeLifted({ components })
}

/** What grows or was put into the earth: it leaves a hole. A pot takes its earth along. */
const IN_THE_EARTH: ReadonlySet<string> = new Set(['sign', 'nature', 'plant', 'bush', 'flower', 'tree', 'cactus'])
const ON_THE_EARTH: ReadonlySet<string> = new Set(['pot', 'rock', 'log', 'lily', 'barrel', 'crate'])

/** Whether something that looks like this leaves a hole when it is pulled out. */
export function leavesHole(tags: readonly string[]): boolean {
  // What is called a thing as well as a flower stands in a tub.
  const isTub = tags.includes('prop') && !tags.includes('sign')
  return !isTub && tags.some((tag) => IN_THE_EARTH.has(tag)) && !tags.some((tag) => ON_THE_EARTH.has(tag))
}

/** `thing`, which the hero can carry from now on. It leaves a hole where that suits it. */
export function withCarrying<T extends Parts>(thing: T, registry: ComponentSpecRegistry, hole = false): T {
  if (hasCarriable(thing) || !registry.carriable) return thing
  const given = withAbility(thing.components, registry.carriable, registry)
  const components = given.map((one) => (one.type === 'carriable' && hole ? { ...one, leaves: 'hole' } : one))
  return { ...thing, components }
}

/** A thing that was just made. Where the game carries, a sign can be pulled out, and what grows leaves a hole. */
export function carriedWhenNew(thing: EntityDefinition, project: Project, tagsOf: TagsOf): EntityDefinition {
  if (!doesCarry(project)) return thing
  const hole = holeFor(thing, tagsOf)
  if (thing.editorData?.template === 'sign') return withCarrying(thing, carryingRegistry(project), hole)
  if (!hole) return thing
  const leaving = thing.components.map((one) => (one.type === 'carriable' ? { ...one, leaves: 'hole' } : one))
  return { ...thing, components: leaving }
}

/** `thing`, which stays where it is from now on. */
export function withoutCarrying<T extends Parts>(thing: T, registry: ComponentSpecRegistry): T {
  const at = thing.components.findIndex(({ type }) => type === 'carriable')
  const components = at < 0 ? thing.components : withoutAbility(thing.components, at, registry)
  if (!thing.states) return { ...thing, components }
  const stays = ({ type }: ComponentData) => type !== 'carriable'
  return {
    ...thing,
    components,
    states: thing.states.map((state) => ({ ...state, components: state.components.filter(stays) })),
  }
}

/**
 * Everything of the game that could be carried, in the order of the library, then what only one map
 * has. The heroes are not in it, nor what is in nobody's way and that nobody sees: the start, a hidden door.
 */
export function carriedRows(
  project: Project,
  maps: readonly MapData[],
  kindOf: KindOf = () => PictureKind.Alone,
): CarriedRow[] {
  const registry = carryingRegistry(project)
  // What a thing has stays with it while the game does not carry; nothing is carried then all the same.
  const isOn = doesCarry(project)
  const heroes = heroIds(project)
  const placed = maps.flatMap((map) => (map.objectPlacements ?? []).map((placement) => ({ map, placement })))
  const count = new Map<string, number>()
  for (const { placement } of placed) {
    if (placement.defId) count.set(placement.defId, (count.get(placement.defId) ?? 0) + 1)
  }
  const rowOf = (home: CarriedHome, thing: EntityDefinition, places: number, mapName: string | null): CarriedRow => {
    const picture = visualOf(thing)
    const kind = picture ? kindOf(picture) : PictureKind.Alone
    const whyNot = whyItStays(thing, registry, kindOf)
    return {
      homes: [home],
      thing,
      places,
      mapName,
      isCarried: isOn && isCarried(thing, registry),
      isLater: isLiftedLater(thing, registry),
      isLoose: whyNot === null && kind === PictureKind.Alone && standsStill(thing),
      whyNot,
    }
  }
  const own = (project.entityLibrary ?? [])
    .filter(({ id }) => !heroes.has(id))
    .map((thing) => rowOf({ kind: 'thing', id: thing.id }, thing, count.get(thing.id) ?? 0, null))
  const onMaps = placed.flatMap(({ map, placement: { id, inline } }) =>
    inline ? [rowOf({ kind: 'placement', mapId: map.id, id }, inline, 1, map.name)] : [],
  )
  return [...own, ...together(onMaps)].filter(({ thing }) => standsThere(thing))
}

/** Eight lamps on the way are one row, and so are the tiles of one long table. */
function together(rows: readonly CarriedRow[]): CarriedRow[] {
  const looks = ({ thing, mapName, whyNot, isLoose, isLater, homes: [home] }: CarriedRow) => {
    const picture = whyNot === NotCarried.PartOfMore ? null : visualOf(thing)
    const mapId = home.kind === 'placement' ? home.mapId : null
    return JSON.stringify([mapId, mapName, thing.name, whyNot, isLoose, isLater, picture])
  }
  return [...Map.groupBy(rows, looks).values()].map((same) => ({
    ...same[0],
    homes: same.flatMap(({ homes }) => homes),
    places: same.length,
    isCarried: same.every(({ isCarried }) => isCarried),
  }))
}

/** In the way, and the same from the beginning to the end of the game. */
function standsStill({ components, states = [] }: EntityDefinition): boolean {
  const isSolid = components.some(({ type, blocking }) => type === 'collision' && blocking !== false)
  return isSolid && states.length === 0 && !components.some(({ type }) => type === 'presence')
}

/** Whether it is something that stands about. One that is in the way waits for its picture, the rest only does something. */
function standsThere(thing: EntityDefinition): boolean {
  const has = (wanted: string) => thing.components.some(({ type }) => type === wanted)
  return !has('spawn-point') && (Boolean(visualOf(thing)?.spriteSetId) || has('collision'))
}

/** The part of the {@link ProjectStore} this is written through. */
export type CarriedStore = Pick<
  ProjectStore,
  'data' | 'findEntity' | 'upsertEntities' | 'changePlacement' | 'mapDatas' | 'setGameSystemEnabled' | 'setGameSystems'
>

export interface CarriedChange extends UndoOffer {
  /** How many of them are carried now and were not before, or the other way round. */
  readonly count: number
  /** The system was off, and went on with it. */
  readonly turnedOn: boolean
}

interface Changed {
  readonly home: CarriedHome
  readonly before: EntityDefinition
  readonly after: EntityDefinition
}

function thingAt(store: CarriedStore, home: CarriedHome): EntityDefinition | null {
  if (home.kind === 'thing') return store.findEntity(home.id)
  return placementAt(store, home)?.inline ?? null
}

function placementAt(
  store: CarriedStore,
  { mapId, id }: Extract<CarriedHome, { kind: 'placement' }>,
): ObjectPlacement | undefined {
  return store
    .mapDatas()
    .find((map) => map.id === mapId)
    ?.objectPlacements?.find((one) => one.id === id)
}

/** One operation for each, and one write of the project. Only what differs goes in, so a friend's edit of the same stays. */
function write(store: CarriedStore, changes: readonly Pick<Changed, 'home' | 'before' | 'after'>[]): void {
  const inLibrary = changes.filter(({ home }) => home.kind === 'thing')
  if (inLibrary.length > 0) {
    store.upsertEntities(
      inLibrary.map(({ after }) => after),
      'game',
      inLibrary.map(({ before }) => before),
    )
  }
  for (const { home, after } of changes) {
    if (home.kind !== 'placement') continue
    store.changePlacement(home.mapId, home.id, (now) => (now.inline ? { ...now, inline: after } : null))
  }
}

/**
 * Say of all of `homes` whether the hero carries them. What cannot be carried stays as it is. Where the
 * game does not carry yet, it does from now on. `null` when nothing is another afterwards.
 */
export function setCarried(
  store: CarriedStore,
  homes: readonly CarriedHome[],
  on: boolean,
  tagsOf: TagsOf,
): CarriedChange | null {
  const { data } = store
  if (!data) return null
  const registry = carryingRegistry(data)
  const changes = homes.flatMap((home): Changed[] => {
    const before = thingAt(store, home)
    if (!before || isCarried(before, registry) === on) return []
    if (on && whyNotCarried(before, registry) !== null) return []
    const after = on ? withCarrying(before, registry, holeFor(before, tagsOf)) : withoutCarrying(before, registry)
    return [{ home, before, after }]
  })
  const wasOff = on && !doesCarry(data)
  if (changes.length === 0 && !wasOff) return null
  // The system first: a peer must know it when the things arrive.
  const turnOff = wasOff ? turnSystemOn(store, CARRYING) : null
  write(store, changes)
  // While the game does not carry nothing is carried, also what was given to be carried before.
  const isCarriedAt = (home: CarriedHome) => {
    const thing = thingAt(store, home)
    return thing !== null && isCarried(thing, registry)
  }
  return {
    count: wasOff ? homes.filter(isCarriedAt).length : changes.length,
    turnedOn: wasOff,
    left: () =>
      store.data === data && JSON.stringify([changes.map(({ home }) => thingAt(store, home)), data.gameSystems]),
    undo() {
      if (store.data !== data) return
      write(
        store,
        changes.map(({ home, before, after }) => ({ home, before: after, after: before })),
      )
      turnOff?.()
    },
  }
}

/** Whether `thing` leaves a hole when it is given to be carried: a sign, or what looks like a plant. */
export function holeFor(thing: EntityDefinition, tagsOf: TagsOf): boolean {
  const picture = visualOf(thing)
  return thing.editorData?.template === 'sign' || (picture !== null && leavesHole(tagsOf(picture)))
}
