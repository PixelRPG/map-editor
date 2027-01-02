/** A played project with a second player seated in it, and their hero wherever a spec wants it. */

import { named } from '../utils/named.fixture.ts'
import { type Actor, Logger, type Engine as ExcaliburEngine } from 'excalibur'
import {
  PlacementIdComponent,
  PlayerActorComponent,
  PlayerComponent,
  StatsRuntimeComponent,
  TouchInputComponent,
} from '../components/index.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { actorFootOffset } from '../services/actor-tile.ts'
import { applyEntityUpsert, applyGameSystemsSet } from '../sync/project-operations.ts'
import type { ComponentData, EntityDefinition, TaskData } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { arriveAt } from '../services/hero-arrival.ts'
import { heroOf } from '../services/heroes.ts'
import type { Seat } from '../utils/seats.ts'
import { handTo, steeringOf } from '../utils/heroes.fixture.ts'
import type { InputIntent } from '../utils/player-input.ts'
import { InputSystem } from '../systems/input.system.ts'
import { SessionState } from '../utils/session-state.ts'
import { open, place } from './played-project.ts'

const SIZE = 12
const TILE = 16
/** In tiles a second. */
const SPEED = 6
/** What both heroes can do. */
const ABILITIES: readonly ComponentData[] = [
  { type: 'stats', maxHp: 5 },
  { type: 'hurtbox' },
  { type: 'weapon', damage: 1, reachTiles: 1, swingMs: 250 },
]
/** What the player at this device is called in a played project. */
export const ME = 'local'
/** Who sits down beside me. */
export const ANA = 'ana'
/** The pad is not there, so Ana's hero does what a spec asks of them and nothing else. */
const SEATS: readonly Seat[] = [
  { playerId: ME, source: { kind: 'keyboard', part: 'whole' } },
  { playerId: ANA, source: { kind: 'gamepad', place: 1 } },
]

export type Tile = readonly [number, number]
interface Put {
  readonly id: string
  readonly at: Tile
  readonly components: readonly unknown[]
  readonly states?: readonly unknown[]
}

export interface Pair {
  readonly me?: Tile
  readonly ana?: Tile
  /** Ana's hero is the first one in the scene, and mine the one that came later. */
  readonly anaFirst?: boolean
  readonly things?: readonly Put[]
  readonly walls?: readonly Tile[]
  /** From this column on everything is water. */
  readonly waterFrom?: number
  /** More water, tile by tile. */
  readonly ponds?: readonly Tile[]
  /** Water in a wall, like a well: nobody ever gets in. */
  readonly wells?: readonly Tile[]
  /** That water is a wall, which only who swims may enter. */
  readonly isDeep?: boolean
  /** A hero without hit points stands up again; else the run is over. */
  readonly getsUp?: boolean
  /** Things can be carried away. */
  readonly canCarry?: boolean
  /** Sheets the things wear, by id. */
  readonly sheets?: Readonly<Record<string, SpriteSetResource>>
}

/** Where heroes are put: a field of 12 by 12 tiles in both maps, if a spec wants no other size, with what it wants on the first. */
export interface Field
  extends Pick<
    Pair,
    'things' | 'walls' | 'waterFrom' | 'ponds' | 'wells' | 'isDeep' | 'getsUp' | 'canCarry' | 'sheets'
  > {
  readonly start: Tile
  /** Tables of the first map, which one talks over. */
  readonly counters?: readonly Tile[]
  /** Columns and rows of both maps. */
  readonly size?: Tile
  /** Walls of the other map. */
  readonly caveWalls?: readonly Tile[]
  readonly tasks?: readonly TaskData[]
  /** The things are on a layer of their own at the height of the heroes, so they are drawn before or behind them. */
  readonly areSorted?: boolean
  /** The first map has a layer above the hero, called "Roofs". */
  readonly hasRoofs?: boolean
  /** More of the library, by id. */
  readonly figures?: Readonly<Record<string, readonly unknown[]>>
  /** Both maps name their sheet, so a tile can be painted by its number: 1 is ground, 4 a wall, 6 water in a wall, 7 a bridge. */
  readonly canPaint?: boolean
}

/** The project of a field, not open on any map yet. */
export async function field({
  start,
  size: [columns, rows] = [SIZE, SIZE],
  things = [],
  walls = [],
  counters = [],
  caveWalls = [],
  figures = {},
  tasks,
  waterFrom,
  ponds = [],
  wells = [],
  isDeep = false,
  getsUp = true,
  canCarry = false,
  areSorted = false,
  canPaint = false,
  hasRoofs = false,
  sheets = {},
}: Field) {
  Logger.getInstance().clearAppenders()
  const isWet = (x: number, y: number) => x >= (waterFrom ?? columns) || ponds.some(([px, py]) => px === x && py === y)
  const numberOf = (x: number, y: number) => {
    if (wells.some((at) => at[0] === x && at[1] === y)) return 5
    return isWet(x, y) ? (isDeep ? 2 : 1) : 0
  }
  const ground = (solid: readonly Tile[]) =>
    Array.from({ length: columns * rows }, (_, i) => ({
      x: i % columns,
      y: Math.floor(i / columns),
      spriteSetId: 'tiles',
      spriteId: numberOf(i % columns, Math.floor(i / columns)),
      ...(solid.some(([x, y]) => i === y * columns + x) && { solid: true }),
    }))
  const game = await open((maps) => {
    const { room, cave } = maps
    room.columns = cave.columns = columns
    room.rows = cave.rows = rows
    const isCounter = (x: number, y: number) => counters.some((at) => at[0] === x && at[1] === y)
    room.layers[0].sprites = ground(walls).map((tile) => (isCounter(tile.x, tile.y) ? { ...tile, spriteId: 4 } : tile))
    cave.layers[0].sprites = ground(caveWalls)
    cave.objectPlacements = []
    if (canPaint)
      room.spriteSets = cave.spriteSets = [{ id: 'tiles', type: 'spriteset', firstGid: 1, path: 'tiles.json' }]
    if (hasRoofs) room.layers.push({ id: 'roofs', name: 'Roofs', visible: true, plane: 'overlay', sprites: [] })
    if (areSorted) room.layers.push({ id: 'things', name: 'Things', visible: true, plane: 'hero', sprites: [] })
  })
  const { engine, data, maps } = game
  const { loader } = engine as unknown as {
    loader: { resource: { spriteSetResources: Map<string, SpriteSetResource>; maps: Map<string, MapResource> } }
  }
  const tiles = {
    data: {
      id: 'tiles',
      sprites: [
        { id: 0, tileProperties: { walkable: true } },
        { id: 1, tileProperties: { walkable: true, surface: 'water' } },
        { id: 2, solid: true, tileProperties: { walkable: false, swimmable: true, surface: 'water' } },
        { id: 3, solid: true, tileProperties: { walkable: false } },
        { id: 4, solid: true, tags: ['table'] },
        { id: 5, solid: true, tileProperties: { surface: 'water' } },
        { id: 6, tileProperties: { walkable: true, carries: true } },
      ],
    },
    sprites: {},
    animations: {},
    // Asked of a sheet a tile is painted from.
    hasHoles: () => false,
  } as unknown as SpriteSetResource
  loader.resource.spriteSetResources.set('tiles', tiles)
  for (const [id, sheet] of Object.entries(sheets)) loader.resource.spriteSetResources.set(id, sheet)
  // A map knows its walls by a list of its own, which it fills as it opens.
  for (const map of loader.resource.maps.values()) {
    map.getAllSpriteSetResources().set('tiles', tiles)
    map.refreshAllTileSolids()
  }
  const define = (id: string, components: readonly unknown[], states?: readonly unknown[]) =>
    applyEntityUpsert(data, { id, name: id, components, ...(states && { states }) } as unknown as EntityDefinition)
  define('h1', [
    { type: 'visual', spriteSetId: 'none', spriteId: 0 },
    { type: 'movement', tilesPerSec: SPEED },
    ...ABILITIES,
  ])
  define('spawn', [{ type: 'spawn-point', spawnId: 'player' }])
  for (const { id, components, states } of things) define(id, components, states)
  if (tasks) data.tasks = [...tasks]
  for (const [id, components] of Object.entries(figures)) define(id, components)
  applyGameSystemsSet(data, {
    companion: { enabled: true },
    swimming: { enabled: true },
    'combat-action': { enabled: true, config: { heroGetsUp: getsUp } },
    ...(tasks && { tasks: { enabled: true } }),
    ...(canCarry && { carrying: { enabled: true } }),
  })
  const put = (id: string, [x, y]: Tile) => ({ ...place(id, x), tileY: y })
  maps.room.objectPlacements = [
    put('spawn', start),
    ...things.map(({ id, at }) => ({ ...put(id, at), ...(areSorted && { layerId: 'things' }) })),
  ]
  engine.projectChanged()
  return game
}

/** The tile an actor has their feet on. */
export const tileOf = (actor: Actor): number[] => [
  Math.floor(actor.pos.x / TILE),
  Math.floor((actor.pos.y + actorFootOffset(actor)) / TILE),
]

/** What a run is seen on, in logical pixels. */
export interface Screen {
  readonly width: number
  readonly height: number
  readonly pixelRatio?: number
}

/** From now on `engine` draws on this, and shows as much of the world as fits at the zoom of its camera. */
export function showOn(engine: ExcaliburEngine, { width, height, pixelRatio = 1 }: Screen): void {
  const zoom = () => engine.currentScene?.camera.zoom || 1
  Object.assign(engine.screen, { resolution: { width, height }, contentArea: { width, height }, pixelRatio })
  Object.defineProperties(engine, {
    drawWidth: { get: () => width / zoom(), configurable: true },
    drawHeight: { get: () => height / zoom(), configurable: true },
    halfDrawWidth: { get: () => width / zoom() / 2, configurable: true },
    halfDrawHeight: { get: () => height / zoom() / 2, configurable: true },
  })
  engine.screen.events.emit('resize', {} as never)
}

export async function twoHeroes({ me = [2, 2], ana = [8, 8], anaFirst = false, ...ground }: Pair = {}) {
  const game = await field({ ...ground, start: anaFirst ? ana : me })
  const { engine } = game
  // All of the field, so that the edge of the picture holds nobody.
  showOn(game.scene().engine, { width: 384, height: 384 })
  engine.setSeats(SEATS)
  await engine.loadMap('room')
  engine.setRuntimeMode(true)
  game.frame(2)
  // The hero a run begins with is the first in the scene, so they change hands.
  if (anaFirst) {
    const [first, second] = game.heroes()
    handTo(first, ANA)
    handTo(second, ME)
    // Whoever looks for my hero has to hear that it is another one now.
    for (const hero of [first, second]) Object.assign(hero.get(PlayerActorComponent) ?? {}, { lastFacing: null })
  }
  for (const [playerId, [tileX, tileY]] of [
    [ME, me],
    [ANA, ana],
  ] as const) {
    const hero = heroOf(game.scene(), playerId)
    const { mapResource } = game.scene()
    if (hero) arriveAt({ scene: game.scene(), mapResource, events: game.scene().mapEvents }, hero, { tileX, tileY })
  }
  game.frame(2)

  // Right after `InputSystem`, which knows of nobody who plays her hero.
  const hers: Partial<InputIntent> = {}
  const devices = game.scene().world.systemManager.get(InputSystem) as InputSystem
  const readDevices = devices.onUpdate.bind(devices)
  devices.onUpdate = (elapsedMs) => {
    readDevices(elapsedMs)
    Object.assign(steeringOf(game.scene(), ANA) ?? {}, hers)
  }

  const heroNamed = (playerId: string) => {
    // Not by `heroOf`, which is what the specs are about.
    const hero = game.heroes().find((one) => one.get(PlayerComponent)?.playerId === playerId) as Actor | undefined
    if (!hero) throw new Error(`${playerId} has no hero`)
    return hero
  }
  const thing = (id: string) =>
    game.entities().find((e) => e.isActive && e.get(PlacementIdComponent)?.id === id) as Actor | undefined
  return {
    ...game,
    me: heroNamed(ME),
    ana: heroNamed(ANA),
    thing,
    tileOf: (actor: Actor | undefined) => actor && tileOf(actor),
    /** From now on `playerId` asks this of their hero: I by the screen, as on this device, Ana as any other source will. */
    ask(playerId: string, wish: Partial<InputIntent>) {
      Object.assign(playerId === ME ? (SessionState.get(game.scene(), TouchInputComponent) ?? {}) : hers, wish)
    },
    /** A swing of the hero this device plays. */
    swing() {
      const touch = SessionState.get(game.scene(), TouchInputComponent)
      if (!touch) throw new Error('nothing to touch')
      touch.attackHeld = true
      game.frame()
      touch.attackHeld = false
      game.frame(3)
    },
    hp: (hero: Actor) => hero.get(StatsRuntimeComponent)?.hp,
    player: (playerId: string) => engine.getRuntimeSnapshot()?.players[playerId],
    /** What the system that walks a hero says when `playerId` enters a tile. */
    step: (playerId: string, [tileX, tileY]: Tile, before: Tile | null = null) =>
      engine.mapEvents?.emit(EngineEvent.PLAYER_TILE_CHANGED, {
        playerId,
        tileX,
        tileY,
        previous: before && { tileX: before[0], tileY: before[1] },
        facing: 'down',
      }),
    press: (playerId: string, [tileX, tileY]: Tile) =>
      engine.mapEvents?.emit(EngineEvent.PLAYER_ACTION_PRESSED, { playerId, tileX, tileY, facing: 'right' }),
    hit: (target: Actor, source?: Actor, amount = 1) =>
      engine.mapEvents?.emit(EngineEvent.DAMAGE_DEALT, {
        target: named(target),
        source: source && named(source),
        amount,
      }),
  }
}
