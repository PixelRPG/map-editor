import {
  ACTION_TYPES,
  type ActionData,
  blockBodies,
  collisionsAt,
  boundsIndex,
  canBeLifted,
  type ComponentData,
  type ComponentSpecRegistry,
  type Condition,
  effectiveComponentRegistry,
  effectiveGameSystems,
  emptySaveRecord,
  type EntityDefinition,
  type EntityState,
  findArrivals,
  type FlagData,
  type GameProjectData,
  type GameSaveRecord,
  isInBounds,
  isThere,
  type MapData,
  type MapResource,
  mapBottom,
  mapLeft,
  mapRight,
  mapTop,
  opensTheWay,
  paintedTiles,
  peopleOf,
  placementOwner,
  presenceCondition,
  resolvePlacementDefinition,
  sightOf,
  startTileAmong,
  tileKey,
  type TileCoord,
  tilePropertiesAt,
  waysInto,
  type WorldRecord,
} from '@pixelrpg/engine'

import { answersOf } from '../answers-asked-for.ts'
import type { Known } from '../leaf-can.ts'
import type { UsagePlace } from '../usage-owner.model.ts'

/** Something on a map, or the hero, with what matters for getting on. */
export interface ReachThing {
  /** Without a map for the hero, who is wherever the hero is. Conditions name people by its owner. */
  readonly place: UsagePlace
  readonly tileX: number
  readonly tileY: number
  readonly base: readonly ComponentData[]
  readonly states: readonly EntityState[]
  /** A gate: in the way until one of its states opens it. */
  readonly isGate: boolean
  /** In the way for good, unless a step takes it away or its `presence` can end. */
  readonly isInTheWay: boolean
  /** Goes about, or comes for the hero: being on its map is enough to meet it. */
  readonly roams: boolean
  /** Set off without the hero coming near: on entering the map, by its defeat, or in a way this app does not know. */
  readonly startsAlone: boolean
  /** When it is there at all; absent = always. */
  readonly presence?: Condition
}

/** Where one can walk on a map, before any gate opens. */
export interface ReachMap {
  readonly id: string
  readonly data: MapData
  /** 1 for a cell with a wall painted all over, by `boundsIndex`. */
  readonly walls: Uint8Array
  /** 1 for a cell with a counter one talks over. */
  readonly counters: Uint8Array
}

export interface ReachInput {
  readonly project: Pick<
    GameProjectData,
    | 'entityLibrary'
    | 'items'
    | 'routines'
    | 'tasks'
    | 'flags'
    | 'gameSystems'
    | 'maps'
    | 'playerActorId'
    | 'startup'
    | 'ui'
  >
  readonly maps: readonly MapResource[]
}

/** The game as the walk reads it. Nothing in it changes while somebody walks. */
export interface ReachWorld {
  readonly project: ReachInput['project']
  readonly startMapId: string
  /** What the game remembers before anything has happened. */
  readonly beginning: WorldRecord
  /** Where the hero begins on a start map without a start flag, when no door on it is sure to be the way in. */
  readonly startsAt: TileCoord | null
  readonly maps: ReadonlyMap<string, ReachMap>
  readonly things: readonly ReachThing[]
  readonly flags: readonly FlagData[]
  /** The flags each thing remembers for itself. */
  readonly ownFlags: ReadonlySet<string>
  /** Whether somebody in it has a part whose game system is off. */
  readonly hasPartsOff: boolean
  /** What it has at all. No tasks while they are switched off. */
  readonly known: Known
}

/** How the hero sets something off by coming near. */
const BY_COMING: ReadonlySet<unknown> = new Set(['walk-onto', 'walk-off', 'action-button', 'near', 'none', undefined])
export const startsAlone = (components: readonly ComponentData[]): boolean =>
  components.some(({ type, on }) => type === 'trigger' && !BY_COMING.has(on))

/** An enemy, or a person who does not stand still, as people do unless told otherwise. */
export const goesAbout = ({ type, behavior = 'still' }: ComponentData): boolean =>
  type === 'hostile' || (type === 'npc-route' && behavior !== 'still')

/**
 * Reads the game once, a map at a time and a large one in pieces: `yield` hands
 * over in between, so that it does not hold up the window.
 *
 * `null` for a game about which nothing is certain: a map is not open, it has
 * no start, or it holds something this app does not know.
 *
 * `registry`: what counts; by default what the game systems that are on bring.
 */
export function* readWorld(
  { project, maps: resources }: ReachInput,
  registry: ComponentSpecRegistry = effectiveComponentRegistry(project),
): Generator<void, ReachWorld | null> {
  const startMapId = project.startup?.initialMapId
  const open = new Map(resources.flatMap((map) => (map.mapData ? [[map.mapData.id, map] as const] : [])))
  if (!startMapId || !open.has(startMapId) || (project.maps ?? []).some(({ id }) => !open.has(id))) return null

  const systems = new Set(effectiveGameSystems(project).map(({ id }) => id))
  const isOn = ({ type }: ComponentData) => type in registry
  const library = project.entityLibrary ?? []
  const lists = [
    ...(project.items ?? []).map(({ use }) => use?.actions),
    ...(project.routines ?? []).map((r) => r.actions),
  ]
  if (lists.some((list) => list && !knowsAll(list))) return null

  const maps = new Map<string, ReachMap>()
  /** The cells of the start map that are not free all over. */
  const narrow = new Set<number>()
  const things: ReachThing[] = []
  let hasPartsOff = false
  const add = (thing: EntityDefinition, at: Pick<ReachThing, 'place' | 'tileX' | 'tileY'>): boolean => {
    const { components, states = [] } = thing
    const parts = [components, ...states.map((state) => state.components)].flat()
    if (!parts.every(knowsLists)) return false
    hasPartsOff ||= !parts.every(isOn)
    const base = components.filter(isOn)
    const roams = base.some(goesAbout)
    const isGate = opensTheWay(base, states)
    const presence = presenceCondition(base)
    const blocks = base.some(({ type, blocking }) => type === 'collision' && blocking !== false)
    const own = states.map((state) => ({ ...state, components: state.components.filter(isOn) }))
    // What goes into the bag or is carried away leaves the tile free.
    const makesRoom = base.some(({ type }) => type === 'item') || canBeLifted({ components: base, states: own })
    things.push({
      ...at,
      base,
      states: own,
      isGate,
      isInTheWay: blocks && !isGate && !roams && !makesRoom,
      roams,
      startsAlone: [base, ...states.map((state) => state.components)].some(startsAlone),
      presence,
    })
    return true
  }

  const hero = library.find(({ id }) => id === project.playerActorId)
  const nowhere = { mapId: null, placementId: null, owner: { kind: 'thing', id: hero?.id ?? '' } } as const
  if (hero && !add(hero, { place: nowhere, tileX: 0, tileY: 0 })) return null
  for (const map of open.values()) {
    const data = map.mapData as MapData
    maps.set(data.id, {
      id: data.id,
      data,
      ...(yield* groundOf(map, data, systems.has('swimming'), data.id === startMapId ? narrow : undefined)),
    })
    for (const placement of data.objectPlacements ?? []) {
      const thing = resolvePlacementDefinition(placement, library)
      const place = { mapId: data.id, placementId: placement.id, owner: placementOwner(placement) }
      if (thing && !add(thing, { place, tileX: placement.tileX, tileY: placement.tileY })) return null
    }
    yield
  }
  const known = {
    items: idsOf(project.items),
    people: peopleOf(
      project,
      [...maps.values()].map(({ data }) => data),
    ),
    tasks: idsOf(systems.has('tasks') ? project.tasks : []),
    answers: answersOf(
      project,
      [...maps.values()].map(({ data }) => data),
    ),
  }
  const flags = project.flags ?? []
  const ownFlags = idsOf(flags.filter(({ scope }) => scope === 'thing'))
  const beginning = emptySaveRecord()
  for (const { id, initial } of project.flags ?? []) beginning.world.flags[id] = initial
  const startsAt = startWithoutFlag(project, open.get(startMapId) as MapResource, maps, narrow, beginning, registry)
  return {
    project,
    startMapId,
    beginning: beginning.world,
    startsAt,
    maps,
    things,
    flags,
    ownFlags,
    hasPartsOff,
    known,
  }
}

/** Where `PlayerSystem` lets the hero begin when the start map has no start flag; `null` when it has one, or an open door leads in. */
function startWithoutFlag(
  project: ReachInput['project'],
  map: MapResource,
  maps: ReadonlyMap<string, ReachMap>,
  narrow: ReadonlySet<number>,
  beginning: GameSaveRecord,
  registry: ComponentSpecRegistry,
): TileCoord | null {
  const data = map.mapData as MapData
  const placed = (data.objectPlacements ?? []).flatMap((placement) => {
    const thing = resolvePlacementDefinition(placement, project.entityLibrary ?? [])
    if (!thing || !isThere(placement, thing, beginning)) return []
    return [{ thing, tileX: placement.tileX, tileY: placement.tileY, sight: sightOf(thing.components, registry) }]
  })
  if (placed.some(({ thing }) => thing.components.some(({ type }) => type === 'spawn-point'))) return null
  const isOpen = ({ tileX, tileY }: TileCoord): boolean => !narrow.has(cellOf(data, tileX, tileY))
  // Whether a gate or a person on it is in the way is not certain, so neither is that the door is taken.
  const isEmpty = (at: TileCoord) => !placed.some(({ tileX, tileY }) => tileX === at.tileX && tileY === at.tileY)
  const doors = waysInto(
    findArrivals(
      { entityLibrary: project.entityLibrary },
      [...maps.values()].map((one) => one.data),
    ),
    data.id,
    { startMapId: data.id, mapIds: (project.maps ?? []).map(({ id }) => id) },
  )
  if (doors.some((door) => cellOf(data, door.tileX, door.tileY) >= 0 && isOpen(door) && isEmpty(door))) return null
  // An open map knows its tiles; of another one the pictures are read once.
  const painted = isBuilt(map) ? null : paintedTiles(map)
  if (!painted) return startTileAmong(map, placed)
  const at = ({ tileX, tileY }: TileCoord) => painted.get(tileKey(tileX, tileY))
  return startTileAmong(map, placed, {
    isOpen,
    isWater: (tile) => at(tile)?.surface === 'water',
    isPainted: (tile) => at(tile) !== undefined,
  })
}

const idsOf = (records: readonly { id: string }[] = []) => new Set(records.map(({ id }) => id))

/** How many cells of a map are read at once. */
const CELLS_AT_ONCE = 3000

/** The cells one cannot step on, and the counters among them. One that is only partly blocked counts as free, and water one can swim in. `narrow` gets both kinds that are blocked. */
function* groundOf(
  map: MapResource,
  data: MapData,
  canSwim: boolean,
  narrow?: Set<number>,
): Generator<void, Pick<ReachMap, 'walls' | 'counters'>> {
  const isLake = canSwim ? lakesOf(map, data) : () => false
  const [walls, counters] = [0, 1].map(() => new Uint8Array(data.columns * data.rows))
  const rowsAtOnce = Math.max(1, Math.floor(CELLS_AT_ONCE / data.columns))
  for (let top = mapTop(data); top < mapBottom(data); top += rowsAtOnce) {
    if (top > mapTop(data)) yield
    const cells = []
    for (let tileY = top; tileY < Math.min(top + rowsAtOnce, mapBottom(data)); tileY++) {
      for (let tileX = mapLeft(data); tileX < mapRight(data); tileX++) cells.push({ tileX, tileY })
    }
    const painted = collisionsAt(map, cells)
    for (const { tileX, tileY } of cells) {
      const { solid, colliders, isCounter } = painted.get(tileKey(tileX, tileY)) ?? {}
      if (!solid || isLake(tileX, tileY)) continue
      const cell = boundsIndex(data, tileX, tileY)
      narrow?.add(cell)
      if (!colliders?.length) walls[cell] = 1
      if (isCounter) counters[cell] = 1
    }
  }
  return { walls, counters }
}

/** Whether a scene shows it. */
const isBuilt = (map: MapResource): boolean => [...map.tileMaps()].length > 0

/** Which cells have water one can swim in. Of a map no scene shows the pictures are read once, not for each cell. */
function lakesOf(map: MapResource, data: MapData): (x: number, y: number) => boolean {
  if (isBuilt(map)) return (x, y) => tilePropertiesAt(map, x, y).swimmable === true
  const lakes = new Set<string>()
  const swimmable = new Map<string, ReadonlySet<number>>()
  for (const { sprites = [] } of data.layers) {
    for (const { x, y, spriteSetId, spriteId } of sprites) {
      let ids = swimmable.get(spriteSetId)
      if (!ids) {
        const all = map.getSpriteSetResource(spriteSetId)?.data?.sprites ?? []
        ids = new Set(all.flatMap(({ id, tileProperties }) => (tileProperties?.swimmable ? [id] : [])))
        swimmable.set(spriteSetId, ids)
      }
      if (ids.has(spriteId)) lakes.add(tileKey(x, y))
    }
  }
  return (x, y) => lakes.has(tileKey(x, y))
}

/** Whether `data` holds no step this app does not know: a newer one may do anything. */
const knowsLists = (data: ComponentData): boolean =>
  data.type !== 'actions' || !Array.isArray(data.actions) || knowsAll(data.actions as ActionData[])

const knowsAll = (list: readonly ActionData[]): boolean =>
  list.every(
    (action) => (ACTION_TYPES as readonly string[]).includes(action.type) && blockBodies(action).every(knowsAll),
  )

/** The cell of a map, or `-1` beside it. */
export const cellOf = (data: MapData, x: number, y: number): number =>
  isInBounds(data, x, y) ? boundsIndex(data, x, y) : -1
