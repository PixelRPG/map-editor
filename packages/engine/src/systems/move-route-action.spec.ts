/**
 * The `move-route` action: a list walks somebody and always goes on.
 *
 * Input, routes, hero, people, triggers and the sequencer run in the game's
 * own order on a real Excalibur `Scene`, so a wait is only over when the
 * walk itself said so.
 */

import { named } from '../utils/named.fixture.ts'
import { describe, expect, it } from '@gjsify/unit'
import {
  Actor,
  CollisionType,
  type Engine,
  EventEmitter,
  Keys,
  Logger,
  MotionSystem,
  Scene,
  type System,
} from 'excalibur'

import {
  ActionRunComponent,
  ControlLockComponent,
  EventActionsComponent,
  GameSaveStateComponent,
  ItemComponent,
  MoveRouteComponent,
  MovementComponent,
  NpcRouteComponent,
  PlacementIdComponent,
  PlayerActorComponent,
  PlayerComponent,
  SpawnOverrideComponent,
  TileTransformComponent,
} from '../components/index.ts'
import { MapResource } from '../resource/MapResource.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import { startMoveRoute } from '../services/move-route.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import type { CharacterDefinition, Facing } from '../types/data/index.ts'
import type { ItemDefinition } from '../types/data/items.ts'
import type { MoveStep } from '../types/data/move-route.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { EventActionSystem } from './event-action.system.ts'
import { InputSystem } from './input.system.ts'
import { ItemPickupSystem } from './item-pickup.system.ts'
import { MoveRouteSystem } from './move-route.system.ts'
import { NpcMovementSystem } from './npc-movement.system.ts'
import { PlayerSystem } from './player.system.ts'

/** The hero's placeholder picture needs a canvas; the Node leg has none. */
const DOM_AVAILABLE = typeof document !== 'undefined'

const TILE = 16
const SIZE = 30

type Route = Extract<ActionData, { type: 'move-route' }>

const walk = (dir: Facing, tiles: number): MoveStep => ({ kind: 'walk', dir, tiles })
const route = (fields: Partial<Route>): Route => ({
  id: 'route',
  type: 'move-route',
  target: 'placement',
  steps: [walk('right', 2)],
  ...fields,
})
/** A step that only reports, so a spec can see how far the run got. */
const say = (name: string): ActionData => ({ id: name, type: 'play-sfx', sound: name })
const wait = (ms: number): ActionData => ({ id: 'w', type: 'wait', ms })

const HERO = {
  id: 'hero',
  name: 'Hero',
  spriteSetId: 'hero-set',
  speedTilesPerSec: 4,
} as unknown as CharacterDefinition
const HERO_SPRITES = {
  data: { id: 'hero-set', spriteWidth: 16, spriteHeight: 32, sprites: [], characterAnimations: [] },
  sprites: {},
  animations: {},
} as unknown as SpriteSetResource

function warnings(body: () => void): string[] {
  const logger = Logger.getInstance()
  const original = logger.warn
  const seen: string[] = []
  logger.warn = (...args: unknown[]) => void seen.push(args.join(' '))
  try {
    body()
  } finally {
    logger.warn = original
  }
  return seen
}

function makeMap(): MapResource {
  const mapResource = new MapResource('maps/field.json', { headless: true })
  ;(mapResource as unknown as { _mapData: unknown })._mapData = {
    id: 'field',
    name: 'field',
    columns: SIZE,
    rows: SIZE,
    tileWidth: TILE,
    tileHeight: TILE,
    spriteSets: [],
    objectPlacements: [],
    layers: [{ id: 'ground', name: 'Ground', visible: true, plane: 'ground', sprites: [] }],
  }
  return mapResource
}

interface RigOptions {
  /** Where the real hero starts; without it nobody plays. */
  heroAt?: readonly [number, number]
  /** What an answer, a bag or a call needs. */
  items?: ItemDefinition[]
  routine?: ActionData[]
  events?: EventEmitter<EngineEventMap>
}

/** A field with a sign at (3, 3) that runs `actions`, and two people. */
function rig(actions: ActionData[], options: RigOptions = {}) {
  const events = options.events ?? new EventEmitter<EngineEventMap>()
  const mapResource = makeMap()
  const held = new Set<Keys>()
  const scene = new Scene()
  scene.engine = {
    drawWidth: 160,
    drawHeight: 160,
    stats: { currFrame: { actors: { killed: 0 } } },
    input: { keyboard: { isHeld: (key: Keys) => held.has(key) } },
  } as unknown as Engine
  const motion = scene.world.systemManager.systems.find((s): s is MotionSystem => s instanceof MotionSystem)
  if (!motion) throw new Error('fixture: no MotionSystem')
  mapResource.addToScene(scene)

  const place = (id: string, x: number, y: number, speed: number | null): Actor => {
    const actor = new Actor({ x: x * TILE + 8, y: y * TILE + 8, width: TILE, height: TILE })
    actor.body.collisionType = CollisionType.PreventCollision
    actor.addComponent(new PlacementIdComponent(id))
    actor.addComponent(new TileTransformComponent(x, y, 'ground'))
    if (speed !== null) actor.addComponent(new MovementComponent(speed))
    scene.add(actor)
    return actor
  }
  const sign = place('sign', 3, 3, null)
  sign.addComponent(new EventActionsComponent(actions))
  const ana = place('ana', 5, 5, 4)
  ana.addComponent(new NpcRouteComponent([], undefined, 'still'))
  const ben = place('ben', 5, 8, 4)

  if (options.heroAt) SessionState.set(scene, new SpawnOverrideComponent(options.heroAt[0], options.heroAt[1], 'down'))
  const sequencer = new EventActionSystem(
    events,
    undefined,
    undefined,
    'me',
    options.items ?? [],
    () => [{ id: 'r', name: 'r', actions: options.routine ?? [] }],
    () => mapResource.mapData,
  )
  const systems: System[] = [
    motion,
    new InputSystem('me'),
    new MoveRouteSystem(mapResource, events),
    ...(options.heroAt
      ? [
          new PlayerSystem(
            mapResource,
            events,
            () => ({ character: HERO, spriteSet: HERO_SPRITES }),
            [],
            undefined,
            'me',
          ),
        ]
      : []),
    new NpcMovementSystem(mapResource, events),
    sequencer,
    new ItemPickupSystem(events),
  ]
  // Only these: the scene's own systems need a screen.
  scene.world.clearSystems()
  for (const system of systems) scene.world.systemManager.systems.push(system)
  scene.world.systemManager.initialize()
  applyRuntimeMode(scene, true)

  const seen: string[] = []
  events.on(EngineEvent.PLAY_SFX_REQUESTED, (p) => seen.push(p.sound))
  const ends: string[] = []
  events.on(EngineEvent.MOVE_ROUTE_FINISHED, (p) => ends.push(p.reason))
  const frame = (times = 1, ms = 16) => {
    for (let i = 0; i < times; i++) {
      for (const system of systems) system.onUpdate(ms)
      scene.world.entityManager.findEntitiesForRemoval()
      scene.world.entityManager.processComponentRemovals()
      scene.world.entityManager.processEntityRemovals()
    }
  }
  return {
    scene,
    events,
    held,
    sign,
    ana,
    ben,
    seen,
    ends,
    frame,
    hero: () => scene.world.entityManager.entities.find((e) => e.has(PlayerComponent)) as Actor,
    fire: (entity: Actor = sign, playerId?: string) =>
      events.emit(EngineEvent.TRIGGER_FIRED, { entityId: entity.id, by: 'action-button', playerId }),
    wall: (x: number, y: number) => {
      const tile = mapResource.getTileMapForPlane('ground')?.getTile(x, y)
      if (!tile) throw new Error('fixture: no ground')
      tile.isSolid = true
    },
    running: () => sign.has(ActionRunComponent),
    locked: () => SessionState.get(scene, ControlLockComponent) !== null,
    /** Until `done` holds; the frames it took, or -1 when it never did. */
    until: (done: () => boolean, max = 2000) => {
      for (let i = 0; i < max; i++) {
        if (done()) return i
        frame()
      }
      return -1
    },
  }
}

function tileOf(actor: Actor): string {
  const foot = actor.get(PlayerActorComponent)?.footOffsetY ?? 0
  return `${Math.floor(actor.pos.x / TILE)},${Math.floor((actor.pos.y + foot) / TILE)}`
}

export default async () => {
  await describe('move-route action', async () => {
    await it('waits for the walk and goes on in the frame it ends', async () => {
      const r = rig([route({ targetPlacementId: 'ana', steps: [walk('right', 2), walk('down', 2)] }), say('after')])
      r.fire()
      expect(r.running()).toBe(true)
      expect(r.locked()).toBe(true)
      r.frame(20)
      expect(r.seen).toStrictEqual([])
      r.until(() => r.ends.length > 0)
      expect(tileOf(r.ana)).toBe('7,7')
      expect(r.seen).toStrictEqual(['after'])
      expect(r.running()).toBe(false)
      expect(r.locked()).toBe(false)
    })

    await it('does not miss the end of a route that takes no time', async () => {
      const r = rig([route({ targetPlacementId: 'ana', steps: [{ kind: 'face', dir: 'up' }] }), say('after')])
      r.fire()
      r.frame()
      expect(r.ends).toStrictEqual(['completed'])
      expect(r.seen).toStrictEqual(['after'])
      expect(r.running()).toBe(false)
    })

    await it('without waiting two people walk at once, also after the list is over', async () => {
      const r = rig([
        route({ id: 'a', targetPlacementId: 'ana', wait: false }),
        route({ id: 'b', targetPlacementId: 'ben', wait: false }),
        say('after'),
      ])
      r.fire()
      expect(r.seen).toStrictEqual(['after'])
      expect(r.running()).toBe(false)
      r.frame(10)
      expect(r.ana.vel.x > 0 && r.ben.vel.x > 0).toBe(true)
      r.until(() => r.ends.length === 2)
      expect([tileOf(r.ana), tileOf(r.ben)]).toStrictEqual(['7,5', '7,8'])
    })

    await it('waits for its own route, not for any other', async () => {
      const r = rig([
        route({ id: 'a', targetPlacementId: 'ben', steps: [walk('right', 1)], wait: false }),
        route({ id: 'b', targetPlacementId: 'ana', steps: [walk('right', 4)] }),
        say('after'),
      ])
      r.fire()
      r.until(() => r.ends.length === 1)
      r.frame(3)
      expect(r.seen).toStrictEqual([])
      r.until(() => r.ends.length === 2)
      expect(r.seen).toStrictEqual(['after'])
    })

    await it('a later walk of the same person takes over; whoever waited for the first goes on', async () => {
      const own = rig([
        route({ id: 'a', targetPlacementId: 'ana', steps: [walk('right', 9)], wait: false }),
        route({ id: 'b', targetPlacementId: 'ana', steps: [walk('down', 2)] }),
        say('after'),
      ])
      own.fire()
      // The end of the first is heard while the second starts, and is not its end.
      expect(own.ends).toStrictEqual(['replaced'])
      own.frame(3)
      expect(own.seen).toStrictEqual([])
      own.until(() => own.ends.length === 2)
      expect(tileOf(own.ana)).toBe('5,7')
      expect(own.seen).toStrictEqual(['after'])

      const other = rig([route({ targetPlacementId: 'ana', steps: [walk('right', 9)] }), say('after')])
      other.fire()
      other.frame(5)
      startMoveRoute(other.scene, other.ana, [walk('down', 9)])
      other.frame()
      expect(other.ends).toStrictEqual(['replaced'])
      expect(other.seen).toStrictEqual(['after'])
      expect(other.locked()).toBe(false)
    })

    await it('walks the thing whose list runs, also from a routine and an item in use', async () => {
      const mine = route({ target: 'this' })
      const lists: [ActionData[], RigOptions][] = [
        [[mine], {}],
        [[{ id: 'c', type: 'call-routine', routineId: 'r' }], { routine: [mine] }],
        [
          [{ id: 'b', type: 'open-bag' }],
          { items: [{ id: 'flute', name: 'Flute', kind: 'thing', use: { actions: [mine] } }] },
        ],
      ]
      for (const [actions, options] of lists) {
        const r = rig(actions, options)
        r.sign.addComponent(new MovementComponent(4))
        const store = new GameSaveStateComponent()
        store.commit((record) => {
          record.players.me = {
            mapId: null,
            tileX: null,
            tileY: null,
            facing: null,
            bag: { flute: 1 },
            gold: 0,
            equipped: {},
            components: {},
          }
        })
        SessionState.set(r.scene, store)
        r.events.on(EngineEvent.ASK_REQUESTED, (p) =>
          r.events.emit(EngineEvent.ASK_ANSWERED, { optionId: p.options[0].id }),
        )
        r.fire()
        r.frame()
        expect(r.sign.has(MoveRouteComponent)).toBe(true)
        r.until(() => !r.running())
        expect(tileOf(r.sign)).toBe('5,3')
      }
    })

    await it('stops at a wall and goes on with the next step, unless it goes through walls', async () => {
      for (const throughWalls of [undefined, true]) {
        const steps = [walk('left', 4), walk('down', 1)]
        const r = rig([route({ targetPlacementId: 'ana', steps, throughWalls }), say('after')])
        r.wall(3, 5)
        r.fire()
        r.until(() => !r.running())
        expect(tileOf(r.ana)).toBe(throughWalls ? '1,6' : '4,6')
        expect(r.seen).toStrictEqual(['after'])
      }
    })
  })

  await describe('move-route action: skipped walks', async () => {
    await it('goes straight on when nobody can walk, and says each reason once', async () => {
      const nobody = [
        route({ id: 'a' }),
        route({ id: 'b', targetPlacementId: '' }),
        route({ id: 'c', targetPlacementId: 'gone' }),
        route({ id: 'd', target: 'this' }),
        route({ id: 'e', target: 'player' }),
        route({ id: 'f', targetPlacementId: 'ana', steps: [] }),
        { id: 'g', type: 'camera-look-at', target: 'placement' } as ActionData,
      ]
      const r = rig([{ id: 'loop', type: 'repeat', times: 3, actions: nobody }, say('after')])
      const logged = warnings(r.fire)
      expect(r.seen).toStrictEqual(['after'])
      expect(r.running()).toBe(false)
      expect(r.locked()).toBe(false)
      expect(logged.map((line) => line.replace('[EventActionSystem] skipped ', ''))).toStrictEqual([
        'a walk: no thing is picked',
        'a walk: "gone" is not on this map',
        'a walk: "sign" cannot walk',
        'a walk: player "me" has no hero on this map',
        'a walk: it has no steps',
        'a camera look: no thing is picked',
      ])
    })

    await it('does not wait for a route that could not start', async () => {
      const r = rig([route({ targetPlacementId: 'ana' }), say('after')])
      applyRuntimeMode(r.scene, false)
      const logged = warnings(r.fire)
      expect(r.seen).toStrictEqual(['after'])
      expect(r.ends).toStrictEqual([])
      expect(logged.length).toBe(1)
    })
  })

  await describe('move-route action: nobody is left stranded', async () => {
    const long = route({ targetPlacementId: 'ana', steps: [walk('right', 9)] })

    await it('goes on when the one who walks is taken away', async () => {
      const r = rig([long, say('after')])
      r.fire()
      r.frame(5)
      r.ana.kill()
      r.frame(2)
      expect(r.ends).toStrictEqual(['despawned'])
      expect(r.seen).toStrictEqual(['after'])
      expect(r.locked()).toBe(false)
    })

    await it('gives the controls back when the thing whose list runs is taken away', async () => {
      const r = rig([long, say('after')])
      r.fire()
      expect(r.locked()).toBe(true)
      r.frame(5)
      r.scene.world.entityManager.removeEntity(r.sign)
      r.frame(2)
      expect(r.locked()).toBe(false)
      expect(r.seen).toStrictEqual([])
      // Ana is not the sign: she finishes her walk.
      r.until(() => r.ends.length > 0)
      expect(tileOf(r.ana)).toBe('14,5')
    })

    await it('gives them back too when picking a thing up takes its waiting list along', async () => {
      const r = rig([wait(500), say('after')])
      r.sign.addComponent(new ItemComponent('coin'))
      r.fire()
      r.frame(2)
      expect(r.locked()).toBe(false)
    })

    await it('a stop and a teleport leave the walk going', async () => {
      const free = { ...long, wait: false }
      for (const end of [
        { id: 's', type: 'stop' },
        { id: 't', type: 'teleport', targetMapId: 'cave', targetTileX: 1, targetTileY: 1 },
      ] as ActionData[]) {
        const r = rig([free, wait(50), end])
        r.fire()
        r.until(() => !r.running())
        expect(r.locked()).toBe(false)
        expect(r.ana.has(MoveRouteComponent)).toBe(true)
        r.until(() => r.ends.length > 0)
        expect(r.ends).toStrictEqual(['completed'])
      }
    })

    await it('Stop and Restart end the run and the walk, and the next run starts clean', async () => {
      for (const again of [false, true]) {
        for (const waits of [true, false]) {
          const r = rig([{ ...long, wait: waits }, wait(5000), say('after')])
          r.fire()
          r.frame(20)
          applyRuntimeMode(r.scene, false)
          if (again) applyRuntimeMode(r.scene, true)
          r.frame(3)
          expect(r.ends).toStrictEqual(['stopped'])
          expect(r.running()).toBe(false)
          expect(r.locked()).toBe(false)
          expect(tileOf(r.ana)).toBe('5,5')
          expect(r.seen).toStrictEqual([])
          applyRuntimeMode(r.scene, true)
          r.fire()
          expect(r.ana.has(MoveRouteComponent)).toBe(true)
        }
      }
    })

    await it('leaving the map ends its walks without waking a run on the next map', async () => {
      const events = new EventEmitter<EngineEventMap>()
      const old = rig([long, say('old')], { events })
      old.fire()
      old.frame(5)
      const next = rig([long, say('next')], { events })
      next.fire(next.sign)
      old.scene.world.clearSystems()
      expect(old.ends).toStrictEqual(['map-changed'])
      next.frame(5)
      expect(next.running()).toBe(true)
      expect(next.seen).toStrictEqual([])
      next.until(() => !next.running())
      expect(next.seen).toStrictEqual(['next'])
    })
  })

  // The hero's own system needs a picture.
  if (!DOM_AVAILABLE) return
  await describe('move-route action: the hero', async () => {
    const lead = route({ target: 'player', steps: [walk('right', 2)] })

    await it('walks the locked hero, and the lock is still there afterwards', async () => {
      const r = rig([lead, wait(300), say('after')], { heroAt: [10, 10] })
      r.frame()
      r.held.add(Keys.Down)
      r.fire()
      expect(r.locked()).toBe(true)
      r.until(() => r.ends.length > 0)
      expect(tileOf(r.hero())).toBe('12,10')
      expect(r.locked()).toBe(true)
      r.frame(5)
      expect(tileOf(r.hero())).toBe('12,10')
      r.until(() => !r.running())
      expect(r.seen).toStrictEqual(['after'])
      expect(r.locked()).toBe(false)
      r.frame(15)
      // The key still held steers again.
      expect(tileOf(r.hero())).toBe('12,11')
    })

    await it('without waiting the hero cannot be steered until the walk is over', async () => {
      const r = rig([{ ...lead, wait: false }], { heroAt: [10, 10] })
      r.frame()
      r.fire()
      expect(r.locked()).toBe(false)
      r.held.add(Keys.Down)
      r.until(() => r.ends.length > 0)
      expect(tileOf(r.hero())).toBe('12,10')
      r.frame(15)
      expect(tileOf(r.hero())).toBe('12,11')
    })

    await it('walks only the hero of the player who started the scene', async () => {
      const r = rig([lead, say('after')], { heroAt: [10, 10] })
      r.frame()
      const logged = warnings(() => r.fire(r.sign, 'somebody-else'))
      expect(r.hero().has(MoveRouteComponent)).toBe(false)
      expect(r.seen).toStrictEqual(['after'])
      expect(logged.length).toBe(1)
      r.fire(r.sign, 'me')
      expect(r.hero().has(MoveRouteComponent)).toBe(true)
    })

    await it('a defeat of the hero on the way does not end the scene', async () => {
      const r = rig([lead, say('after')], { heroAt: [10, 10] })
      r.frame()
      r.fire()
      r.frame(5)
      r.events.emit(EngineEvent.ENTITY_DEFEATED, { who: named(r.hero()) })
      r.until(() => !r.running())
      expect(tileOf(r.hero())).toBe('12,10')
      expect(r.seen).toStrictEqual(['after'])
      expect(r.locked()).toBe(false)
    })
  })
}
