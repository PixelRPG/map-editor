/**
 * Move routes: a script walks an actor, and whoever waits for it always
 * hears that it is over.
 *
 * Driven through a real Excalibur `Scene` in the real system order, so both
 * the walk and the handover between the movers are observed on the actors.
 */

import { describe, expect, it } from '@gjsify/unit'
import { Actor, CollisionType, type Engine, EventEmitter, Keys, MotionSystem, Scene, type System } from 'excalibur'

import {
  CollisionComponent,
  HomeTileComponent,
  MoveRouteComponent,
  MovementComponent,
  NpcRouteComponent,
  type NpcBehavior,
  NpcWalkComponent,
  type NpcWaypoint,
  PlacementIdComponent,
  PlayerActorComponent,
  PlayerComponent,
  SpawnOverrideComponent,
  TileTransformComponent,
} from '../components/index.ts'
import { coreGameSystem } from '../game-systems/specs/core.ts'
import { MapResource } from '../resource/MapResource.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { startMoveRoute } from '../services/move-route.ts'
import { isRouteTileOpen, traceWalk } from '../services/move-route-path.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import type { CharacterDefinition, Facing } from '../types/data/index.ts'
import { MOVE_ROUTE_MAX_MS, type MoveStep } from '../types/data/move-route.ts'
import { EngineEvent, type EngineEventMap, type MoveRouteEnd } from '../types/index.ts'
import { steeringOf } from '../utils/heroes.fixture.ts'
import { SessionState } from '../utils/session-state.ts'
import { InputSystem } from './input.system.ts'
import { MoveRouteSystem } from './move-route.system.ts'
import { NPC_ACTIVE_TILES, NpcMovementSystem } from './npc-movement.system.ts'
import { PlayerSystem } from './player.system.ts'
import { SolidThingSystem } from './solid-thing.system.ts'

/** The hero's placeholder picture needs a canvas; the Node leg has none. */
const DOM_AVAILABLE = typeof document !== 'undefined'

const TILE = 16
const SET = 'tiles'
const FREE = 1
const WALL = 2
const SIZE = 60
const SPEED = 4

type Tile = readonly [number, number]
type Finished = EngineEventMap[EngineEvent.MOVE_ROUTE_FINISHED]

interface Rig {
  scene: Scene
  events: EventEmitter<EngineEventMap>
  mapResource: MapResource
  finished: Finished[]
  held: Set<Keys>
  /** Every update system of one frame, in the order the scene runs them. */
  frame(ms?: number): void
}

const HERO = {
  id: 'hero',
  name: 'Hero',
  spriteSetId: 'hero-set',
  speedTilesPerSec: SPEED,
} as unknown as CharacterDefinition
const HERO_SPRITES = {
  data: { id: 'hero-set', spriteWidth: 16, spriteHeight: 32, sprites: [], characterAnimations: [] },
  sprites: {},
  animations: {},
} as unknown as SpriteSetResource

/** An open field with `walls`; `heroAt` adds the real hero with his input and his system. */
function makeRig(options: { walls?: readonly Tile[]; heroAt?: Tile } = {}): Rig {
  const { walls = [], heroAt } = options
  const spriteSet = {
    data: {
      id: SET,
      sprites: [
        { id: FREE, solid: false },
        { id: WALL, solid: true },
      ],
    },
    sprites: {},
    animations: {},
  } as unknown as SpriteSetResource
  const mapResource = new MapResource('maps/field.json', { headless: true })
  const internals = mapResource as unknown as {
    _mapData: unknown
    spriteSetResources: Map<string, SpriteSetResource>
  }
  internals.spriteSetResources = new Map([[SET, spriteSet]])
  const sprites = []
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const wall = walls.some(([wx, wy]) => wx === x && wy === y)
      sprites.push({ x, y, spriteSetId: SET, spriteId: wall ? WALL : FREE })
    }
  }
  internals._mapData = {
    id: 'field',
    name: 'field',
    columns: SIZE,
    rows: SIZE,
    tileWidth: TILE,
    tileHeight: TILE,
    spriteSets: [{ id: SET, path: 'spritesets/tiles.json' }],
    objectPlacements: [],
    layers: [{ id: 'ground', name: 'Ground', visible: true, plane: 'ground', sprites }],
  }

  const held = new Set<Keys>()
  const scene = new Scene()
  scene.engine = {
    drawWidth: 160,
    drawHeight: 160,
    stats: { currFrame: { actors: { killed: 0 } } },
    input: { keyboard: { isHeld: (key: Keys) => held.has(key) } },
  } as unknown as Engine
  const events = new EventEmitter<EngineEventMap>()
  const finished: Finished[] = []
  events.on(EngineEvent.MOVE_ROUTE_FINISHED, (event) => {
    finished.push(event)
  })
  const motion = scene.world.systemManager.systems.find((s): s is MotionSystem => s instanceof MotionSystem)
  if (!motion) throw new Error('fixture: no MotionSystem')
  mapResource.addToScene(scene)
  if (heroAt) SessionState.set(scene, new SpawnOverrideComponent(heroAt[0], heroAt[1], 'down'))
  const systems: System[] = [
    new SolidThingSystem(mapResource, events),
    motion,
    new InputSystem(),
    new MoveRouteSystem(mapResource, events),
    ...(heroAt ? [new PlayerSystem(mapResource, events, () => ({ character: HERO, spriteSet: HERO_SPRITES }))] : []),
    new NpcMovementSystem(mapResource, events),
  ]
  // Only these: the scene's own systems need a screen.
  scene.world.clearSystems()
  for (const system of systems) scene.world.systemManager.systems.push(system)
  scene.world.systemManager.initialize()
  applyRuntimeMode(scene, true)
  const rig: Rig = {
    scene,
    events,
    mapResource,
    finished,
    held,
    frame(ms = 16) {
      for (const system of systems) system.onUpdate(ms)
      scene.world.entityManager.findEntitiesForRemoval()
      scene.world.entityManager.processComponentRemovals()
      scene.world.entityManager.processEntityRemovals()
    },
  }
  return rig
}

interface PersonOptions {
  behavior?: NpcBehavior
  waypoints?: NpcWaypoint[]
  speed?: number
  id?: string
}

function thing(rig: Rig, tile: Tile, speed = SPEED, id = 'thing'): Actor {
  const actor = new Actor({
    x: tile[0] * TILE + TILE / 2,
    y: tile[1] * TILE + TILE / 2,
    width: TILE,
    height: TILE,
    collisionType: CollisionType.PreventCollision,
  })
  actor.addComponent(new TileTransformComponent(tile[0], tile[1], 'ground'))
  actor.addComponent(new PlacementIdComponent(id))
  actor.addComponent(new MovementComponent(speed))
  rig.scene.add(actor)
  return actor
}

function person(rig: Rig, tile: Tile, options: PersonOptions = {}): Actor {
  const actor = thing(rig, tile, options.speed, options.id)
  actor.addComponent(new NpcRouteComponent(options.waypoints ?? [], undefined, options.behavior ?? 'still'))
  return actor
}

/** A player that only stands there, for the rigs that need no real hero. */
function bystander(rig: Rig, tile: Tile): Actor {
  const actor = new Actor({ x: tile[0] * TILE + TILE / 2, y: tile[1] * TILE + TILE / 2, width: 8, height: 8 })
  actor.addComponent(new PlayerComponent())
  rig.scene.add(actor)
  return actor
}

function hero(rig: Rig): Actor {
  const found = rig.scene.world.entityManager.entities.find((e) => e.has(PlayerComponent))
  if (!found) throw new Error('fixture: no hero')
  return found as Actor
}

function tileOf(actor: Actor): string {
  const foot = actor.get(PlayerActorComponent)?.footOffsetY ?? 0
  return `${Math.floor(actor.pos.x / TILE)},${Math.floor((actor.pos.y + foot) / TILE)}`
}

const walk = (dir: Facing, tiles: number): MoveStep => ({ kind: 'walk', dir, tiles })
const pause = (ms: number): MoveStep => ({ kind: 'pause', ms })
const face = (dir: Facing): MoveStep => ({ kind: 'face', dir })

/** Run until the route is over (or the frames run out); the tiles seen on the way. */
function play(rig: Rig, actor: Actor, frames = 4000, ms = 16): string[] {
  const before = rig.finished.length
  const seen = [tileOf(actor)]
  for (let i = 0; i < frames && rig.finished.length === before; i++) {
    rig.frame(ms)
    const here = tileOf(actor)
    if (seen[seen.length - 1] !== here) seen.push(here)
  }
  return seen
}

function frames(rig: Rig, count: number, ms = 16): void {
  for (let i = 0; i < count; i++) rig.frame(ms)
}

function reasons(rig: Rig): MoveRouteEnd[] {
  return rig.finished.map((f) => f.reason)
}

export default async () => {
  await describe('MoveRouteSystem steps', async () => {
    await it('walks tile by tile and ends on the centre of the last one', async () => {
      const rig = makeRig()
      const p = person(rig, [30, 30])
      const id = startMoveRoute(rig.scene, p, [walk('right', 3), walk('down', 2)])
      expect(typeof id).toBe('number')
      expect(play(rig, p)).toStrictEqual(['30,30', '31,30', '32,30', '33,30', '33,31', '33,32'])
      expect(rig.finished).toStrictEqual([{ routeId: id as number, entityId: p.id, reason: 'completed' }])
      expect(p.pos.x).toBe(33 * TILE + 8)
      expect(p.pos.y).toBe(32 * TILE + 8)
      expect(p.vel.x).toBe(0)
      expect(p.vel.y).toBe(0)
      expect(p.get(TileTransformComponent)?.tileX).toBe(33)
      expect(p.get(TileTransformComponent)?.tileY).toBe(32)
      expect(p.has(MoveRouteComponent)).toBe(false)
      // Nothing keeps walking it, and nobody hears of it twice.
      frames(rig, 200)
      expect(tileOf(p)).toBe('33,32')
      expect(rig.finished.length).toBe(1)
    })

    await it('takes the speed from the movement component', async () => {
      const slow = makeRig()
      const fast = makeRig()
      const a = person(slow, [30, 30], { speed: 2 })
      const b = person(fast, [30, 30], { speed: 8 })
      startMoveRoute(slow.scene, a, [walk('right', 4)])
      startMoveRoute(fast.scene, b, [walk('right', 4)])
      frames(slow, 60, 10)
      frames(fast, 60, 10)
      expect(slow.finished.length).toBe(0)
      expect(reasons(fast)).toStrictEqual(['completed'])
    })

    await it('stands for the length of a pause', async () => {
      const rig = makeRig()
      const p = person(rig, [30, 30])
      startMoveRoute(rig.scene, p, [pause(200), walk('right', 1)])
      frames(rig, 19, 10)
      expect(p.pos.x).toBe(30 * TILE + 8)
      play(rig, p)
      expect(tileOf(p)).toBe('31,30')
      expect(reasons(rig)).toStrictEqual(['completed'])
    })

    await it('finishes a route that takes no time in one frame, after the call returned', async () => {
      const rig = makeRig()
      const p = person(rig, [30, 30])
      startMoveRoute(rig.scene, p, [face('left'), pause(0), face('up')])
      expect(rig.finished.length).toBe(0)
      rig.frame()
      expect(reasons(rig)).toStrictEqual(['completed'])
      expect(p.pos.x).toBe(30 * TILE + 8)
    })

    await it('moves a placed thing that is no person', async () => {
      const rig = makeRig()
      const cart = thing(rig, [30, 30])
      startMoveRoute(rig.scene, cart, [walk('up', 2)])
      play(rig, cart)
      expect(tileOf(cart)).toBe('30,28')
    })
  })

  await describe('the way the editor draws', async () => {
    const cases: { name: string; from: Tile; steps: MoveStep[]; throughWalls?: boolean }[] = [
      { name: 'a wall cuts one step', from: [28, 30], steps: [walk('right', 5), walk('down', 2), walk('right', 3)] },
      { name: 'through walls', from: [28, 30], steps: [walk('right', 5), walk('up', 1)], throughWalls: true },
      { name: 'the edge of the map', from: [1, 1], steps: [walk('left', 4), walk('up', 4), walk('right', 1)] },
      {
        name: 'the edge through walls',
        from: [58, 58],
        steps: [walk('down', 4), walk('right', 4)],
        throughWalls: true,
      },
      { name: 'the time limit', from: [5, 5], steps: [walk('right', 20), walk('down', 20), walk('left', 20)] },
      { name: 'a pause that eats the time', from: [5, 5], steps: [pause(MOVE_ROUTE_MAX_MS), walk('right', 2)] },
    ]
    for (const { name, from, steps, throughWalls = false } of cases) {
      await it(`is the way the run takes: ${name}`, async () => {
        const rig = makeRig({ walls: [[31, 30]] })
        const p = person(rig, from)
        const drawn = traceWalk(
          { tileX: from[0], tileY: from[1] },
          steps,
          (x, y) => isRouteTileOpen(rig.mapResource, x, y, throughWalls),
          1000 / SPEED,
        )
        startMoveRoute(rig.scene, p, steps, { throughWalls })
        expect(play(rig, p)).toStrictEqual(drawn.tiles.map((t) => `${t.tileX},${t.tileY}`))
      })
    }
  })

  await describe('MoveRouteSystem and what is in the way', async () => {
    await it('a wall ends the step, not the route', async () => {
      const rig = makeRig({ walls: [[32, 30]] })
      const p = person(rig, [30, 30])
      startMoveRoute(rig.scene, p, [walk('right', 5), walk('down', 1)])
      expect(play(rig, p)).toStrictEqual(['30,30', '31,30', '31,31'])
      expect(reasons(rig)).toStrictEqual(['completed'])
    })

    await it('through walls it takes every tile', async () => {
      const rig = makeRig({ walls: [[32, 30]] })
      const p = person(rig, [30, 30])
      startMoveRoute(rig.scene, p, [walk('right', 3)], { throughWalls: true })
      expect(play(rig, p)).toStrictEqual(['30,30', '31,30', '32,30', '33,30'])
    })

    await it('never leaves the map, not even through walls', async () => {
      const rig = makeRig()
      const p = person(rig, [1, 30])
      startMoveRoute(rig.scene, p, [walk('left', 5), walk('down', 1)], { throughWalls: true })
      expect(play(rig, p)).toStrictEqual(['1,30', '0,30', '0,31'])
      expect(reasons(rig)).toStrictEqual(['completed'])
    })

    await it('stops beside a player, wherever inside the tile they stand', async () => {
      for (const offset of [-6, 0, 6]) {
        const rig = makeRig()
        bystander(rig, [33, 30]).pos.x += offset
        const p = person(rig, [30, 30])
        startMoveRoute(rig.scene, p, [walk('right', 5)])
        play(rig, p)
        expect(tileOf(p)).toBe('32,30')
      }
    })

    await it('stops at a solid thing and takes its own solid tile along', async () => {
      const rig = makeRig()
      thing(rig, [33, 30], 0, 'chest').addComponent(new CollisionComponent())
      const p = person(rig, [30, 30])
      p.addComponent(new CollisionComponent())
      startMoveRoute(rig.scene, p, [walk('right', 5)])
      play(rig, p)
      const solid = (x: number) => rig.mapResource.getTileMapForPlane('ground')?.getTile(x, 30)?.isSolid
      expect(tileOf(p)).toBe('32,30')
      expect([30, 31, 32, 33].map(solid)).toStrictEqual([false, false, true, true])
    })
  })

  await describe('MoveRouteSystem ends', async () => {
    await it('a route longer than the limit ends on a tile', async () => {
      const rig = makeRig()
      const p = person(rig, [5, 30], { speed: 1 })
      startMoveRoute(rig.scene, p, [walk('right', 20), walk('right', 20)])
      let ms = 0
      while (rig.finished.length === 0 && ms < 2 * MOVE_ROUTE_MAX_MS) {
        rig.frame(20)
        ms += 20
      }
      expect(reasons(rig)).toStrictEqual(['time-limit'])
      expect(Math.abs(ms - MOVE_ROUTE_MAX_MS) <= 40).toBe(true)
      expect(p.pos.x).toBe((5 + MOVE_ROUTE_MAX_MS / 1000) * TILE + 8)
    })

    await it('pauses count towards the limit', async () => {
      const rig = makeRig()
      const p = person(rig, [30, 30])
      startMoveRoute(rig.scene, p, [pause(MOVE_ROUTE_MAX_MS - 100), pause(5000), walk('right', 1)])
      let ms = 0
      while (rig.finished.length === 0 && ms < 2 * MOVE_ROUTE_MAX_MS) {
        rig.frame(20)
        ms += 20
      }
      expect(reasons(rig)).toStrictEqual(['time-limit'])
      expect(Math.abs(ms - MOVE_ROUTE_MAX_MS) <= 40).toBe(true)
    })

    await it('ends in time even when something keeps taking its velocity away', async () => {
      const rig = makeRig()
      const p = person(rig, [30, 30])
      startMoveRoute(rig.scene, p, [walk('right', 2)])
      for (let i = 0; i < 40; i++) {
        rig.frame()
        p.vel.x = 0
      }
      expect(reasons(rig)).toStrictEqual(['completed'])
      expect(p.pos.x).toBe(32 * TILE + 8)
    })

    await it('a despawned actor ends its route once', async () => {
      const rig = makeRig()
      const p = person(rig, [30, 30])
      startMoveRoute(rig.scene, p, [walk('right', 5)])
      frames(rig, 5)
      p.kill()
      frames(rig, 5)
      expect(reasons(rig)).toStrictEqual(['despawned'])
      expect(startMoveRoute(rig.scene, p, [walk('right', 1)])).toBe(null)

      const q = person(rig, [30, 32])
      startMoveRoute(rig.scene, q, [walk('right', 5)])
      rig.scene.world.remove(q, false)
      frames(rig, 5)
      expect(reasons(rig)).toStrictEqual(['despawned', 'despawned'])
    })

    await it('leaving the map ends every route', async () => {
      const rig = makeRig()
      startMoveRoute(rig.scene, person(rig, [30, 30]), [walk('right', 5)])
      startMoveRoute(rig.scene, person(rig, [30, 32]), [pause(500)])
      frames(rig, 3)
      rig.scene.world.clearSystems()
      expect(reasons(rig)).toStrictEqual(['map-changed', 'map-changed'])
    })

    await it('stopping the run ends every route at once and sends the actor home', async () => {
      const rig = makeRig()
      const p = person(rig, [30, 30])
      const cart = thing(rig, [30, 34])
      startMoveRoute(rig.scene, p, [walk('right', 5)])
      startMoveRoute(rig.scene, cart, [walk('right', 5)])
      frames(rig, 40)
      applyRuntimeMode(rig.scene, false)
      expect(reasons(rig)).toStrictEqual(['stopped', 'stopped'])
      frames(rig, 5)
      expect(tileOf(p)).toBe('30,30')
      expect(tileOf(cart)).toBe('30,34')
      expect(cart.get(TileTransformComponent)?.tileX).toBe(30)
      expect(cart.has(HomeTileComponent)).toBe(false)
      expect(startMoveRoute(rig.scene, p, [walk('right', 1)])).toBe(null)
      expect(rig.finished.length).toBe(2)
    })

    await it('a restart within one tick ends the route and puts everyone back', async () => {
      const rig = makeRig()
      const p = person(rig, [30, 30])
      p.addComponent(new CollisionComponent())
      startMoveRoute(rig.scene, p, [walk('right', 5)])
      frames(rig, 40)
      applyRuntimeMode(rig.scene, false)
      applyRuntimeMode(rig.scene, true)
      frames(rig, 40)
      expect(reasons(rig)).toStrictEqual(['stopped'])
      expect(tileOf(p)).toBe('30,30')
      const solid = (x: number) => rig.mapResource.getTileMapForPlane('ground')?.getTile(x, 30)?.isSolid
      expect([30, 31, 32, 33].map(solid)).toStrictEqual([true, false, false, false])
    })

    await it('a second route replaces the first and finishes its tile', async () => {
      const rig = makeRig()
      const p = person(rig, [30, 30])
      const first = startMoveRoute(rig.scene, p, [walk('right', 5)])
      frames(rig, 5)
      const second = startMoveRoute(rig.scene, p, [walk('down', 1)])
      expect(rig.finished).toStrictEqual([{ routeId: first as number, entityId: p.id, reason: 'replaced' }])
      expect(play(rig, p)).toStrictEqual(['30,30', '31,30', '31,31'])
      expect(rig.finished[1]).toStrictEqual({ routeId: second as number, entityId: p.id, reason: 'completed' })
      expect(rig.finished.length).toBe(2)
    })

    await it('a listener can start the next route from the end of the last', async () => {
      const rig = makeRig()
      const p = person(rig, [30, 30])
      let again = true
      rig.events.on(EngineEvent.MOVE_ROUTE_FINISHED, () => {
        if (again) startMoveRoute(rig.scene, p, [walk('down', 1)])
        again = false
      })
      startMoveRoute(rig.scene, p, [walk('right', 1)])
      play(rig, p)
      play(rig, p)
      expect(tileOf(p)).toBe('31,31')
      expect(reasons(rig)).toStrictEqual(['completed', 'completed'])
    })

    await it('refuses an actor that cannot move and a route with no steps', async () => {
      const rig = makeRig()
      expect(startMoveRoute(rig.scene, thing(rig, [30, 30], 0), [walk('right', 1)])).toBe(null)
      expect(startMoveRoute(rig.scene, person(rig, [30, 30]), [])).toBe(null)
      expect(startMoveRoute(new Scene(), person(rig, [30, 30]), [walk('right', 1)])).toBe(null)
      frames(rig, 5)
      expect(rig.finished.length).toBe(0)
    })
  })

  await describe('Move routes and the other movers', async () => {
    await it('takes a person over in the middle of a step without leaving the grid', async () => {
      const rig = makeRig()
      bystander(rig, [30, 25])
      const p = person(rig, [30, 30], { behavior: 'route', waypoints: [{ tileX: 40, tileY: 30 }] })
      frames(rig, 5)
      expect(p.get(NpcWalkComponent)?.moving).toBe(true)
      startMoveRoute(rig.scene, p, [walk('down', 2)])
      expect(play(rig, p)).toStrictEqual(['30,30', '31,30', '31,31', '31,32'])
    })

    await it('gives the person back to its patrol', async () => {
      const rig = makeRig()
      bystander(rig, [30, 25])
      const p = person(rig, [30, 30], { behavior: 'route', waypoints: [{ tileX: 34, tileY: 30 }] })
      frames(rig, 10)
      startMoveRoute(rig.scene, p, [walk('down', 2), pause(300)])
      play(rig, p)
      frames(rig, 400)
      expect(tileOf(p)).toBe('34,30')
    })

    await it('leaves a person alone for the whole route, pauses included', async () => {
      const rig = makeRig()
      bystander(rig, [30, 25])
      const p = person(rig, [30, 30], { behavior: 'wander' })
      startMoveRoute(rig.scene, p, [pause(5000)])
      frames(rig, 250)
      expect(tileOf(p)).toBe('30,30')
      expect(rig.finished.length).toBe(0)
    })

    await it('a wanderer led far away wanders there, and still goes home on stop', async () => {
      const rig = makeRig()
      bystander(rig, [30, 25])
      const p = person(rig, [30, 30], { behavior: 'wander' })
      frames(rig, 5)
      startMoveRoute(rig.scene, p, [walk('down', 10)])
      play(rig, p)
      const end = tileOf(p)
      const seen = new Set<string>()
      for (let i = 0; i < 1500; i++) {
        rig.frame()
        seen.add(tileOf(p))
      }
      expect(seen.size > 3).toBe(true)
      for (const key of seen) {
        const [x, y] = key.split(',').map(Number)
        const [ex, ey] = end.split(',').map(Number)
        expect(Math.abs(x - ex) <= 3 && Math.abs(y - ey) <= 3).toBe(true)
      }
      applyRuntimeMode(rig.scene, false)
      frames(rig, 2)
      expect(tileOf(p)).toBe('30,30')
    })

    await it('walks someone far from every player', async () => {
      const rig = makeRig()
      bystander(rig, [2, 2])
      const far = 2 + NPC_ACTIVE_TILES + 5
      const p = person(rig, [far, far], { behavior: 'wander' })
      startMoveRoute(rig.scene, p, [walk('right', 2)])
      play(rig, p)
      expect(tileOf(p)).toBe(`${far + 2},${far}`)
      frames(rig, 300)
      expect(tileOf(p)).toBe(`${far + 2},${far}`)
    })

    await it('core runs it before everyone who moves actors by themselves', async () => {
      const rig = makeRig()
      const names = coreGameSystem
        .runtime({
          events: rig.events,
          mapResource: rig.mapResource,
          entityLibrary: [],
          config: {},
        } as unknown as Parameters<typeof coreGameSystem.runtime>[0])
        .map((system) => system.constructor)
      const at = names.indexOf(MoveRouteSystem)
      expect(at > -1).toBe(true)
      expect(at < names.indexOf(PlayerSystem)).toBe(true)
      expect(at < names.indexOf(NpcMovementSystem)).toBe(true)
    })
  })

  await describe('Move routes are the same for every peer', async () => {
    const walls: Tile[] = [
      [34, 30],
      [33, 33],
    ]
    const steps = [walk('right', 6), face('up'), walk('down', 4), pause(130), walk('left', 7), walk('up', 1)]

    /** The tiles one peer's person claims, and when, rounded to whole tiles of time. */
    const claims = (frameMs: (i: number) => number, playerOffset: number): string => {
      const rig = makeRig({ walls })
      bystander(rig, [28, 32]).pos.x += playerOffset
      const p = person(rig, [30, 30])
      const seen: string[] = []
      rig.events.on(EngineEvent.NPC_TILE_CHANGED, () => {
        const at = p.get(TileTransformComponent)
        seen.push(`${at?.tileX},${at?.tileY}`)
      })
      startMoveRoute(rig.scene, p, steps)
      for (let i = 0; rig.finished.length === 0 && i < 5000; i++) rig.frame(frameMs(i))
      return `${seen.join(' ')} ${tileOf(p)} ${reasons(rig).join()}`
    }

    await it('claims the same tiles at any frame rate', async () => {
      const smooth = claims(() => 16, 0)
      expect(smooth).toBe('31,30 32,30 33,30 33,31 33,32 32,32 31,32 30,32 29,32 29,31 29,31 completed')
      expect(claims(() => 7, 3)).toBe(smooth)
      expect(claims((i) => (i % 9 === 0 ? 400 : 21), -3)).toBe(smooth)
    })

    await it('is cut by the time limit on the same tile at any frame rate', async () => {
      const cut = (ms: number, start: number): string => {
        const rig = makeRig()
        const p = person(rig, [5, 30], { speed: 1.3 })
        p.pos.x += start
        startMoveRoute(rig.scene, p, [walk('right', 20), walk('right', 20), walk('down', 20)])
        for (let i = 0; rig.finished.length === 0 && i < 20000; i++) rig.frame(ms)
        return `${tileOf(p)} ${reasons(rig).join()}`
      }
      const smooth = cut(16, 0)
      expect(smooth.endsWith('time-limit')).toBe(true)
      expect(cut(7, 5)).toBe(smooth)
      expect(cut(90, -5)).toBe(smooth)
    })
  })

  // The route itself needs no picture; the hero's own system does.
  if (!DOM_AVAILABLE) return
  await describe('Move routes and the hero', async () => {
    await it('walks the hero from where he stands, facing the way he goes', async () => {
      const rig = makeRig({ heroAt: [30, 30] })
      rig.frame()
      const h = hero(rig)
      h.pos.x += 5
      const visited: string[] = []
      rig.events.on(EngineEvent.PLAYER_TILE_CHANGED, ({ tileX, tileY }) => {
        visited.push(`${tileX},${tileY}`)
      })
      startMoveRoute(rig.scene, h, [walk('right', 2), walk('up', 1), face('left')])
      play(rig, h)
      frames(rig, 2)
      expect(visited).toStrictEqual(['31,30', '32,30', '32,29'])
      expect(h.pos.x).toBe(32 * TILE + 8)
      expect(h.get(PlayerActorComponent)?.facing).toBe('left')
    })

    await it('no key moves or turns him until it is over', async () => {
      const rig = makeRig({ heroAt: [30, 30] })
      rig.frame()
      const h = hero(rig)
      startMoveRoute(rig.scene, h, [walk('right', 1), pause(400)])
      rig.held.add(Keys.Down)
      rig.held.add(Keys.Space)
      let pressed = 0
      rig.events.on(EngineEvent.PLAYER_ACTION_PRESSED, () => {
        pressed++
      })
      frames(rig, 35)
      expect(rig.finished.length).toBe(0)
      expect(tileOf(h)).toBe('31,30')
      expect(h.get(PlayerActorComponent)?.facing).toBe('right')
      expect(steeringOf(rig.scene)?.moveY).toBe(0)
      expect(pressed).toBe(0)
      play(rig, h)
      frames(rig, 20)
      expect(h.get(PlayerActorComponent)?.facing).toBe('down')
      expect(h.vel.y > 0).toBe(true)
    })

    await it('gives the body its collision back, however the route ends', async () => {
      const rig = makeRig({ heroAt: [30, 30] })
      rig.frame()
      const h = hero(rig)
      startMoveRoute(rig.scene, h, [walk('right', 1)])
      expect(h.body.collisionType).toBe(CollisionType.PreventCollision)
      startMoveRoute(rig.scene, h, [walk('left', 1)])
      play(rig, h)
      expect(h.body.collisionType).toBe(CollisionType.Active)
      startMoveRoute(rig.scene, h, [walk('right', 5)])
      frames(rig, 5)
      applyRuntimeMode(rig.scene, false)
      expect(h.body.collisionType).toBe(CollisionType.Active)
    })
  })
}
