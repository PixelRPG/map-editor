/** A played project with a second hero in it, put there by hand: nothing in the game can do that yet. */

import { named } from '../utils/named.fixture.ts'
import { type Actor, Logger } from 'excalibur'
import {
  PlacementIdComponent,
  PlayerComponent,
  StatsRuntimeComponent,
  TouchInputComponent,
} from '../components/index.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { actorFootOffset } from '../services/actor-tile.ts'
import { applyEntityUpsert, applyGameSystemsSet } from '../sync/project-operations.ts'
import type { CharacterDefinition, ComponentData, EntityDefinition } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { buildHero } from '../services/build-hero.ts'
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
/** Who plays the hero that was put there. */
export const ANA = 'ana'

type Tile = readonly [number, number]
interface Put {
  readonly id: string
  readonly at: Tile
  readonly components: readonly unknown[]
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
  /** A hero without hit points stands up again; else the run is over. */
  readonly getsUp?: boolean
}

export async function twoHeroes({
  me = [2, 2],
  ana = [8, 8],
  anaFirst = false,
  things = [],
  walls = [],
  waterFrom,
  getsUp = true,
}: Pair = {}) {
  Logger.getInstance().clearAppenders()
  const game = await open((maps) => {
    const { room } = maps
    room.columns = room.rows = SIZE
    room.layers[0].sprites = Array.from({ length: SIZE * SIZE }, (_, i) => ({
      x: i % SIZE,
      y: Math.floor(i / SIZE),
      spriteSetId: 'tiles',
      spriteId: i % SIZE >= (waterFrom ?? SIZE) ? 1 : 0,
      ...(walls.some(([x, y]) => i === y * SIZE + x) && { solid: true }),
    }))
  })
  const { engine, data, maps } = game
  const { loader } = engine as unknown as {
    loader: { resource: { spriteSetResources: Map<string, SpriteSetResource> } }
  }
  loader.resource.spriteSetResources.set('tiles', {
    data: {
      id: 'tiles',
      sprites: [
        { id: 0, tileProperties: { walkable: true } },
        { id: 1, tileProperties: { walkable: true, surface: 'water' } },
      ],
    },
    sprites: {},
    animations: {},
  } as unknown as SpriteSetResource)
  const define = (id: string, components: readonly unknown[]) =>
    applyEntityUpsert(data, { id, name: id, components } as unknown as EntityDefinition)
  define('h1', [
    { type: 'visual', spriteSetId: 'none', spriteId: 0 },
    { type: 'movement', tilesPerSec: SPEED },
    ...ABILITIES,
  ])
  define('spawn', [{ type: 'spawn-point', spawnId: 'player' }])
  for (const { id, components } of things) define(id, components)
  applyGameSystemsSet(data, {
    companion: { enabled: true },
    swimming: { enabled: true },
    'combat-action': { enabled: true, config: { heroGetsUp: getsUp } },
  })
  // The hero a run begins with is the first in the scene.
  const [first, second] = anaFirst ? [ana, me] : [me, ana]
  const put = (id: string, [x, y]: Tile) => ({ ...place(id, x), tileY: y })
  maps.room.objectPlacements = [put('spawn', first), ...things.map(({ id, at }) => put(id, at))]
  engine.projectChanged()
  await engine.loadMap('room')
  engine.setRuntimeMode(true)
  game.frame(2)
  const spawned = game.heroes()[0] as Actor
  if (anaFirst) handTo(spawned, ANA)
  const { mapResource, componentRegistry: registry } = game.scene()
  const character = { id: 'h1', spriteSetId: 'none', speedTilesPerSec: SPEED } as unknown as CharacterDefinition
  const library = data.entityLibrary ?? []
  const [tileX, tileY] = second
  game.scene().add(buildHero(anaFirst ? ME : ANA, { tileX, tileY }, { mapResource, character, library, registry }))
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
    tileOf: (actor: Actor | undefined) =>
      actor && [Math.floor(actor.pos.x / TILE), Math.floor((actor.pos.y + actorFootOffset(actor)) / TILE)],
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
      engine.events.emit(EngineEvent.PLAYER_TILE_CHANGED, {
        playerId,
        tileX,
        tileY,
        previous: before && { tileX: before[0], tileY: before[1] },
        facing: 'down',
      }),
    press: (playerId: string, [tileX, tileY]: Tile) =>
      engine.events.emit(EngineEvent.PLAYER_ACTION_PRESSED, { playerId, tileX, tileY, facing: 'right' }),
    hit: (target: Actor, source?: Actor, amount = 1) =>
      engine.events.emit(EngineEvent.DAMAGE_DEALT, { target: named(target), source: source && named(source), amount }),
  }
}
