/** A played project with a second hero in it, put there by hand: nothing in the game can do that yet. */

import { Actor, CollisionType, Colliders, Logger, vec } from 'excalibur'
import {
  InputSourceComponent,
  MovementComponent,
  PlacementIdComponent,
  PlayerActorComponent,
  PlayerComponent,
  StatsRuntimeComponent,
  TouchInputComponent,
} from '../components/index.ts'
import type { ComponentSpecRegistry } from '../entity/component-spec.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { actorFootOffset, FOOT_COLLIDER_HEIGHT, footOffsetY } from '../services/actor-tile.ts'
import { applyEntityUpsert, applyGameSystemsSet } from '../sync/project-operations.ts'
import type { ComponentData, EntityDefinition } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { handTo, steeringOf } from '../utils/heroes.fixture.ts'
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
  game.scene().add(anotherHero(anaFirst ? ME : ANA, second, game.scene().componentRegistry))
  game.frame(2)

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
    /** From now on `playerId` asks this of their hero: mine by the screen, as on this device, Ana by what another device will write. */
    ask(playerId: string, wish: Partial<InputSourceComponent>) {
      const input =
        playerId === ME ? SessionState.get(game.scene(), TouchInputComponent) : steeringOf(game.scene(), playerId)
      if (!input) throw new Error(`nobody listens to ${playerId}`)
      Object.assign(input, wish)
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
      engine.events.emit(EngineEvent.DAMAGE_DEALT, { targetId: target.id, sourceId: source?.id, amount }),
  }
}

/** As `PlayerSystem` builds the first one, but for the picture. */
function anotherHero(playerId: string, [tileX, tileY]: Tile, registry: ComponentSpecRegistry): Actor {
  const foot = footOffsetY(2 * TILE)
  const hero = new Actor({
    x: (tileX + 0.5) * TILE,
    y: (tileY + 0.5) * TILE - foot,
    width: TILE,
    height: 2 * TILE,
    collisionType: CollisionType.Active,
  })
  hero.collider.use(Colliders.Box(TILE - 4, FOOT_COLLIDER_HEIGHT, vec(0.5, 0.5), vec(0, foot)))
  hero.addComponent(
    Object.assign(new PlayerActorComponent({}, 'down', SPEED * TILE, 'idle-down', foot), {
      footHalfX: (TILE - 4) / 2,
      lastTileX: tileX,
      lastTileY: tileY,
    }),
  )
  hero.addComponent(new InputSourceComponent())
  hero.addComponent(new MovementComponent(SPEED))
  const at = { placementId: playerId, tileX, tileY, tileWidth: TILE, tileHeight: TILE }
  for (const ability of ABILITIES) {
    const built = registry[ability.type]?.build(ability, at)
    if (!built) throw new Error(`${ability.type} is not there`)
    for (const component of Array.isArray(built) ? built : [built]) hero.addComponent(component)
  }
  hero.addComponent(new PlayerComponent(playerId))
  return hero
}
