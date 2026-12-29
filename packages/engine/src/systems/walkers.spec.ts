/**
 * Enemies and the world: walls, corners, doorways, pushes, water, the tile an
 * enemy blocks, and what happens when it cannot get to the hero. Then people
 * and water.
 *
 * A real `MapResource`, `Scene` and `MotionSystem`, stepped in the order a
 * frame has them, so "it stopped there" is read off the actor's position.
 */

import { isBody } from '../services/body-name.ts'
import { named } from '../utils/named.fixture.ts'
import { describe, expect, it } from '@gjsify/unit'
import { Actor, CollisionType, EventEmitter, MotionSystem, Scene, type System } from 'excalibur'
import { AskStateComponent } from '../components/ask-state.component.ts'
import { CollisionComponent } from '../components/collision.component.ts'
import { ControlLockComponent } from '../components/control-lock.component.ts'
import { DialogueStateComponent } from '../components/dialogue-state.component.ts'
import { HostileComponent, type HostileBehaviour } from '../components/hostile.component.ts'
import { HurtboxComponent } from '../components/hurtbox.component.ts'
import { MovementComponent } from '../components/movement.component.ts'
import { type NpcBehavior, NpcRouteComponent } from '../components/npc-route.component.ts'
import { NpcWalkComponent } from '../components/npc-walk.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { PlayerActorComponent, PlayerComponent } from '../components/player-actor.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import { WeaponComponent } from '../components/weapon.component.ts'
import { MapEditorComponent } from '../components/map-editor.component.ts'
import { MapResource } from '../resource/MapResource.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { startMoveRoute } from '../services/move-route.ts'
import { setSpritesAt } from '../services/map-editor-shadow.service.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import { isTileOpen } from '../services/tile-entry.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { HostileAiSystem, SAFE_AFTER_MS } from './hostile-ai.system.ts'
import { FightClockSystem } from './fight-clock.system.ts'
import { KnockbackSystem } from './knockback.system.ts'
import { MeleeAttackSystem } from './melee-attack.system.ts'
import { MoveRouteSystem } from './move-route.system.ts'
import { NpcMovementSystem } from './npc-movement.system.ts'
import { SolidThingSystem } from './solid-thing.system.ts'
import { SwimSystem } from './swim.system.ts'

const TILE = 16
const FRAME_MS = 16
/** `#` wall, `=` fence over the upper half of its tile, `~` open water, `w` water that is a wall for who cannot swim. */
const SPRITES: Record<string, Record<string, unknown>> = {
  '.': { id: 0, solid: false },
  '#': { id: 1, solid: true },
  '=': { id: 2, solid: true, colliders: [{ type: 'rectangle', width: TILE, height: 8, offset: { x: 0, y: 0 } }] },
  '~': { id: 3, solid: false, tileProperties: { surface: 'water' } },
  w: { id: 4, solid: true, tileProperties: { surface: 'water', swimmable: true } },
}

interface EnemyOptions {
  behaviour?: HostileBehaviour
  aggroTiles?: number
  tilesPerSec?: number
  waypoints?: { tileX: number; tileY: number }[]
}

function rig(rows: readonly string[], { swimming = true } = {}) {
  const mapResource = new MapResource('maps/field.json', { headless: true })
  const internals = mapResource as unknown as {
    _mapData: unknown
    spriteSetResources: Map<string, SpriteSetResource>
  }
  const spriteSet = { data: { id: 'tiles', sprites: Object.values(SPRITES) }, sprites: {}, animations: {} }
  internals.spriteSetResources = new Map([['tiles', spriteSet as unknown as SpriteSetResource]])
  internals._mapData = {
    id: 'field',
    name: 'field',
    columns: rows[0].length,
    rows: rows.length,
    tileWidth: TILE,
    tileHeight: TILE,
    spriteSets: [{ id: 'tiles', path: 'spritesets/tiles.json' }],
    objectPlacements: [],
    layers: [
      {
        id: 'ground',
        name: 'Ground',
        visible: true,
        plane: 'ground',
        sprites: rows.flatMap((row, y) =>
          [...row].map((c, x) => ({ x, y, spriteSetId: 'tiles', spriteId: SPRITES[c].id as number })),
        ),
      },
    ],
  }
  const scene = new Scene()
  const events = new EventEmitter<EngineEventMap>()
  const motion = scene.world.systemManager.systems.find((s): s is MotionSystem => s instanceof MotionSystem)
  if (!motion) throw new Error('fixture: no MotionSystem')
  const systems: System[] = [
    new SolidThingSystem(mapResource, events),
    motion,
    new MoveRouteSystem(mapResource, events),
    new NpcMovementSystem(mapResource, events),
    new FightClockSystem(),
    new MeleeAttackSystem(mapResource, events),
    new HostileAiSystem(mapResource, events),
    new KnockbackSystem(mapResource, events),
    ...(swimming ? [new SwimSystem(mapResource, events)] : []),
  ]
  for (const system of systems) system.onInitialize?.(scene.world, scene)
  mapResource.addToScene(scene)
  applyRuntimeMode(scene, true)

  const thing = (id: string, tileX: number, tileY: number): Actor => {
    const actor = new Actor({
      name: id,
      x: (tileX + 0.5) * TILE,
      y: (tileY + 0.5) * TILE,
      width: TILE,
      height: TILE,
      collisionType: CollisionType.PreventCollision,
    })
    actor.addComponent(new TileTransformComponent(tileX, tileY, 'ground'))
    actor.addComponent(new PlacementIdComponent(id))
    actor.addComponent(new CollisionComponent())
    return actor
  }

  return {
    scene,
    events,
    mapResource,
    hero(tileX: number, tileY: number, dx = 0, dy = 0): Actor {
      const actor = new Actor({ x: (tileX + 0.5) * TILE + dx, y: (tileY + 0.5) * TILE + dy, width: 12, height: 8 })
      actor.addComponent(new PlayerComponent())
      scene.add(actor)
      return actor
    },
    enemy(tileX: number, tileY: number, options: EnemyOptions = {}): Actor {
      const actor = thing(`enemy-${tileX}-${tileY}`, tileX, tileY)
      const { behaviour = 'chase', aggroTiles = 20, tilesPerSec = 2, waypoints } = options
      actor.addComponent(new MovementComponent(tilesPerSec))
      actor.addComponent(new HostileComponent(behaviour, aggroTiles, 1, 1000, 0, false, 0))
      actor.addComponent(new HurtboxComponent())
      if (waypoints) actor.addComponent(new NpcRouteComponent(waypoints))
      scene.add(actor)
      return actor
    },
    thing(id: string, tileX: number, tileY: number): Actor {
      const actor = thing(id, tileX, tileY)
      scene.add(actor)
      return actor
    },
    frames(times: number, each?: () => void, ms = FRAME_MS) {
      for (let i = 0; i < times; i++) {
        for (const system of systems) system.onUpdate(ms)
        scene.world.entityManager.processEntityRemovals()
        each?.()
      }
    },
    person(
      tileX: number,
      tileY: number,
      behavior: NpcBehavior,
      waypoints: { tileX: number; tileY: number }[] = [],
    ): Actor {
      const actor = thing(`person-${tileX}-${tileY}`, tileX, tileY)
      actor.addComponent(new MovementComponent(4))
      actor.addComponent(new NpcRouteComponent(waypoints, undefined, behavior))
      scene.add(actor)
      return actor
    },
    /** Hit `target` from `from`, hard enough to throw it `tiles` far. */
    hit(target: Actor, from: Actor, tiles = 1) {
      if (!from.has(WeaponComponent)) from.addComponent(new WeaponComponent(1, 1, 250, tiles))
      events.emit(EngineEvent.DAMAGE_DEALT, { target: named(target), amount: 0, source: named(from) })
    },
    solid: (x: number, y: number) => mapResource.getTileMapForPlane('ground')?.getTile(x, y)?.isSolid,
  }
}

const tileOf = (actor: Actor) => [Math.floor(actor.pos.x / TILE), Math.floor(actor.pos.y / TILE)]
const claimed = (actor: Actor) => {
  const at = actor.get(TileTransformComponent)
  return [at?.tileX, at?.tileY]
}
const gap = (a: Actor, b: Actor) => Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y) / TILE

export default async () => {
  await describe('an enemy and a wall', async () => {
    await it('stops at a wall between it and the hero', async () => {
      const r = rig(['.........', '....#....', '....#....', '....#....', '.........'])
      r.hero(6, 2)
      const enemy = r.enemy(1, 2)
      let deepest = 0
      r.frames(110, () => {
        deepest = Math.max(deepest, enemy.pos.x)
      })
      expect(tileOf(enemy)).toStrictEqual([3, 2])
      expect(deepest).toBe(4 * TILE - 6)
      expect([enemy.vel.x, enemy.vel.y]).toStrictEqual([0, 0])
    })

    await it('slides along a wall as far as the hero is', async () => {
      const r = rig(['....#....', '....#....', '....#....', '....#....', '....#....', '....#....'])
      const hero = r.hero(6, 4)
      const enemy = r.enemy(3, 0)
      r.frames(180)
      expect(enemy.pos.x <= 4 * TILE - 6).toBe(true)
      expect(Math.abs(enemy.pos.y - hero.pos.y) < 1).toBe(true)
    })

    await it('stops in a corner and stays quiet there', async () => {
      const r = rig(['.......', '....#..', '....#..', '.####..', '.......'])
      r.hero(6, 4)
      const enemy = r.enemy(2, 1)
      r.frames(100)
      const { x, y } = enemy.pos
      const seen = new Set<string>()
      r.frames(20, () => void seen.add(`${enemy.pos.x},${enemy.pos.y}`))
      expect([x, y]).toStrictEqual([4 * TILE - 6, 3 * TILE - 6])
      expect(seen.size).toBe(1)
    })

    await it('takes a fence over half a tile for a whole one', async () => {
      const r = rig(['......', '......', '======', '......', '......'])
      r.hero(2, 4)
      const enemy = r.enemy(2, 0)
      r.frames(120)
      expect(enemy.pos.y).toBe(2 * TILE - 6)
    })

    await it('does not leave the map', async () => {
      const r = rig(['....', '....'])
      const hero = r.hero(1, 0)
      const enemy = r.enemy(0, 0, { behaviour: 'stationary' })
      r.hit(enemy, hero, 3)
      r.frames(20)
      expect(enemy.pos.x).toBe(6)
    })

    await it('comes in when it was placed beside the map, and goes no further away', async () => {
      for (const [x, y] of [
        [-3, 1],
        [8, 1],
        [2, -3],
        [2, 5],
        [-2, -2],
      ]) {
        const r = rig(['......', '......', '......'])
        const hero = r.hero(3, 1)
        const enemy = r.enemy(x, y)
        const start = { x: enemy.pos.x, y: enemy.pos.y }
        r.hit(enemy, hero, 2)
        r.frames(12)
        expect(gap(enemy, { pos: start } as Actor) < 0.5).toBe(true)
        r.frames(330)
        expect([x, y, gap(enemy, hero) < 0.75]).toStrictEqual([x, y, true])
        r.hit(enemy, hero, 9)
        r.frames(12)
        const [column, row] = tileOf(enemy)
        expect(column >= 0 && row >= 0 && column < 6 && row < 3).toBe(true)
      }
    })

    await it('comes out of a wall it was placed in', async () => {
      const r = rig(['......', '.#....', '......'])
      const hero = r.hero(4, 1)
      const enemy = r.enemy(1, 1)
      r.frames(120)
      expect(gap(enemy, hero) < 0.75).toBe(true)
    })
  })

  await describe('an enemy and a doorway one tile wide', async () => {
    const across = ['....#....', '....#....', '.........', '....#....', '....#....']
    const down = ['.....', '.....', '.....', '##.##', '.....', '.....', '.....']

    await it('goes through, wherever in the doorway the hero is in line with', async () => {
      const stuck: string[] = []
      for (let off = -7; off <= 7; off += 1) {
        for (const startRow of [0, 1, 2, 3, 4]) {
          const r = rig(across)
          const hero = r.hero(7, 2, 0, off)
          const enemy = r.enemy(1, startRow)
          r.frames(330)
          if (gap(enemy, hero) > 0.75) stuck.push(`across ${off} from row ${startRow}`)
        }
      }
      for (let off = -7; off <= 7; off += 1) {
        for (const startColumn of [0, 1, 2, 3, 4]) {
          const r = rig(down)
          const hero = r.hero(2, 6, off, 0)
          const enemy = r.enemy(startColumn, 0)
          r.frames(330)
          if (gap(enemy, hero) > 0.75) stuck.push(`down ${off} from column ${startColumn}`)
        }
      }
      expect(stuck).toStrictEqual([])
    })

    await it('never turns back and forth at a corner', async () => {
      const shaky: string[] = []
      /** How often an enemy that starts `aside` px off the middle of its tile turns around, on either axis. */
      const turnsOf = (rows: string[], at: number[], from: number[], aside: number) => {
        const r = rig(rows)
        r.hero(at[0], at[1], 3, -3)
        const enemy = r.enemy(from[0], from[1])
        enemy.pos.x += aside
        enemy.pos.y += aside
        const last = { x: enemy.pos.x, y: enemy.pos.y }
        const way = { x: 0, y: 0 }
        let turns = 0
        r.frames(110, () => {
          for (const axis of ['x', 'y'] as const) {
            const step = Math.sign(enemy.pos[axis] - last[axis])
            if (step !== 0 && way[axis] === -step) turns++
            if (step !== 0) way[axis] = step
            last[axis] = enemy.pos[axis]
          }
        })
        return turns
      }
      for (const aside of [-6, 0, 6]) {
        for (let side = 0; side < 5; side++) {
          for (let start = 0; start < 5; start++) {
            for (const beyond of [5, 6]) {
              const over = turnsOf(across, [beyond, side], [3, start], aside)
              const under = turnsOf(down, [side, beyond - 1], [start, 2], aside)
              if (over > 2) shaky.push(`across: hero ${beyond},${side}, enemy in row ${start} ${aside}: ${over}`)
              if (under > 2) shaky.push(`down: hero ${side},${beyond - 1}, enemy in column ${start} ${aside}: ${under}`)
            }
          }
        }
      }
      expect(shaky).toStrictEqual([])
    })

    await it('lets two through one behind the other, and never both on one tile', async () => {
      const r = rig(across)
      const hero = r.hero(7, 2)
      const first = r.enemy(2, 1)
      const second = r.enemy(2, 3)
      let together = 0
      const furthest = [0, 0]
      r.frames(400, () => {
        furthest[0] = Math.max(furthest[0], first.pos.x)
        furthest[1] = Math.max(furthest[1], second.pos.x)
        if (claimed(first).join() === claimed(second).join()) together++
      })
      expect(together).toBe(0)
      expect(furthest.every((x) => x > 5 * TILE)).toBe(true)
      expect(Math.min(gap(first, hero), gap(second, hero)) < 0.75).toBe(true)
    })

    await it('does not step through a wall in one slow frame', async () => {
      const r = rig(['....#....', '....#....'])
      r.hero(8, 0)
      const enemy = r.enemy(2, 0, { tilesPerSec: 12 })
      r.frames(10, undefined, 400)
      expect(enemy.pos.x).toBe(4 * TILE - 6)
    })
  })

  await describe('a push', async () => {
    await it('stops at a wall, however often it is repeated', async () => {
      const r = rig(['.....#..', '.....#..'])
      const hero = r.hero(3, 0)
      const enemy = r.enemy(4, 0, { behaviour: 'stationary' })
      for (let i = 0; i < 30; i++) {
        r.hit(enemy, hero, 0.6)
        r.frames(12)
      }
      expect(enemy.pos.x).toBe(5 * TILE - 6)
      expect(enemy.pos.y).toBe(TILE / 2)
    })

    await it('stops a thing that is no enemy too, and moves the tile it blocks', async () => {
      const r = rig(['......#.', '......#.'])
      const hero = r.hero(2, 0)
      const dummy = r.thing('dummy', 3, 0)
      r.hit(dummy, hero, 6)
      r.frames(15)
      expect(dummy.pos.x).toBe(6 * TILE - 6)
      expect([r.solid(3, 0), r.solid(5, 0)]).toStrictEqual([false, true])
    })

    await it('leaves somebody who walks from tile to tile on their way', async () => {
      const r = rig(['........', '........'])
      const hero = r.hero(1, 0)
      const person = r.thing('person', 3, 0)
      person.addComponent(new MovementComponent(2))
      person.addComponent(new NpcRouteComponent([{ tileX: 6, tileY: 0 }], undefined, 'route'))
      r.frames(10)
      expect(person.get(NpcWalkComponent)?.moving).toBe(true)
      r.hit(person, hero, 0.5)
      r.frames(120)
      expect(tileOf(person)).toStrictEqual([6, 0])
    })
  })

  await describe('the tile an enemy blocks', async () => {
    await it('goes along with it, and the first one opens', async () => {
      const r = rig(['.........'])
      r.hero(8, 0)
      const enemy = r.enemy(1, 0)
      let told = 0
      r.events.on(EngineEvent.NPC_TILE_CHANGED, ({ who }) => {
        if (isBody(enemy, who)) told++
      })
      r.frames(1)
      expect(r.solid(1, 0)).toBe(true)
      r.frames(100)
      const [x] = tileOf(enemy)
      expect(x > 1).toBe(true)
      expect(claimed(enemy)).toStrictEqual([x, 0])
      expect(told).toBe(x - 1)
      expect([r.solid(1, 0), r.solid(x, 0)]).toStrictEqual([false, true])
    })

    await it('is never one the hero has a foot on', async () => {
      for (let off = -8; off < 8; off++) {
        const r = rig(['.......', '.......', '.......'])
        const hero = r.hero(4, 1, off, 0)
        const enemy = r.enemy(0, 1)
        r.frames(200, () => {
          for (const x of [hero.pos.x - 6, hero.pos.x + 5.9]) {
            if (r.solid(Math.floor(x / TILE), 1)) throw new Error(`the hero at ${off} stands in a solid tile`)
          }
        })
        // It still comes near enough to touch.
        expect(gap(enemy, hero) < 0.75).toBe(true)
      }
    })

    await it('stops it at a chest and at a person', async () => {
      const r = rig(['.......'])
      r.hero(6, 0)
      r.thing('chest', 3, 0)
      const enemy = r.enemy(0, 0)
      r.frames(100)
      expect(enemy.pos.x).toBe(3 * TILE - 6)
      expect(r.solid(3, 0)).toBe(true)
    })

    await it('is its first one again when the run is over', async () => {
      const r = rig(['.........'])
      r.hero(8, 0)
      const enemy = r.enemy(1, 0)
      r.frames(100)
      applyRuntimeMode(r.scene, false)
      r.frames(1)
      expect([enemy.pos.x, claimed(enemy)]).toStrictEqual([1.5 * TILE, [1, 0]])
      applyRuntimeMode(r.scene, true)
      r.frames(2)
      expect(tileOf(enemy)).toStrictEqual([1, 0])
    })
  })

  await describe('an enemy that cannot get to the hero', async () => {
    const field = ['.....#...', '.....#...', '.....#...']

    await it('goes home after two seconds, and comes again when the hero moves on', async () => {
      const r = rig(field)
      const hero = r.hero(7, 0)
      const enemy = r.enemy(1, 2)
      r.frames(120)
      expect(enemy.pos.x).toBe(5 * TILE - 6)
      r.frames(300)
      expect(tileOf(enemy)).toStrictEqual([1, 2])
      expect([enemy.vel.x, enemy.vel.y]).toStrictEqual([0, 0])
      r.frames(100)
      expect(tileOf(enemy)).toStrictEqual([1, 2])
      hero.pos.y += 2 * TILE
      r.frames(60)
      expect(tileOf(enemy)[0] > 1).toBe(true)
    })

    await it('goes on home when the hero walks out of sight', async () => {
      const r = rig(field)
      const hero = r.hero(7, 0)
      const enemy = r.enemy(1, 2, { aggroTiles: 7 })
      r.frames(120 + 130)
      hero.pos.x += 100 * TILE
      r.frames(200)
      expect(tileOf(enemy)).toStrictEqual([1, 2])
    })

    await it('does not lose heart beside the hero, nor on a long way', async () => {
      const near = rig(['......'])
      const hero = near.hero(4, 0)
      const enemy = near.enemy(2, 0)
      near.frames(600)
      expect(gap(enemy, hero) < 0.75).toBe(true)

      const far = rig(['.'.repeat(40)])
      const runner = far.hero(18, 0)
      const slow = far.enemy(0, 0, { tilesPerSec: 0.5 })
      far.frames(1000)
      expect(slow.pos.x > 7 * TILE).toBe(true)
      expect(runner.pos.x).toBe(18.5 * TILE)
    })

    await it('on its rounds goes for the next point when a wall is in the way', async () => {
      const r = rig(field)
      const waypoints = [
        { tileX: 7, tileY: 1 },
        { tileX: 1, tileY: 2 },
      ]
      const enemy = r.enemy(3, 1, { behaviour: 'patrol', waypoints })
      let left = enemy.pos.x
      r.frames(450, () => {
        left = Math.min(left, enemy.pos.x)
      })
      expect(left < 2 * TILE).toBe(true)
      expect(enemy.pos.x <= 5 * TILE - 6).toBe(true)
    })

    for (const skipped of [false, true])
      await it(`takes over again where a scene has led it${skipped ? ', also a skipped one' : ''}`, async () => {
        const r = rig(['.....#....', '.....#....'])
        const hero = r.hero(9, 0)
        const enemy = r.enemy(1, 0)
        r.frames(1)
        startMoveRoute(r.scene, enemy, [{ kind: 'walk', dir: 'right', tiles: 5 }], { throughWalls: true })
        if (!skipped) r.frames(100)
        // Skipped: the route is walked to its end without a frame for anybody else.
        if (skipped) for (let i = 0; i < 20; i++) r.events.emit(EngineEvent.FRAME_SKIPPED, { elapsedMs: 200 })
        r.frames(160)
        expect(gap(enemy, hero) < 0.75).toBe(true)
      })
  })

  await describe('an enemy while the player reads', async () => {
    const OPEN = {
      'a text': () => new DialogueStateComponent([['Hello']], null),
      'a question or a shop': () => new AskStateComponent(['yes'], ['Yes'], undefined),
      'a scene or a gift': () => new ControlLockComponent(),
    }
    const beside = (behaviour: HostileBehaviour = 'chase') => {
      const r = rig(['......', '......'])
      const hero = r.hero(1, 0)
      hero.addComponent(new HurtboxComponent())
      let hits = 0
      r.events.on(EngineEvent.DAMAGE_DEALT, () => void hits++)
      return { ...r, hero, enemy: r.enemy(2, 0, { behaviour }), hits: () => hits }
    }

    for (const [name, make] of Object.entries(OPEN)) {
      await it(`does not hurt the hero during ${name}`, async () => {
        const r = beside('stationary')
        SessionState.set(r.scene, make())
        r.hero.pos.x += 8
        r.frames(200)
        expect(r.hits()).toBe(0)
      })
    }

    await it('waits a moment after it, so that one can step away', async () => {
      const r = beside('stationary')
      r.hero.pos.x += 8
      SessionState.set(r.scene, new DialogueStateComponent([['Hello']], null))
      r.frames(10)
      SessionState.unset(r.scene, DialogueStateComponent)
      // A moment to look up from the text, and two steps.
      r.frames(Math.floor(1450 / FRAME_MS))
      expect(r.hits()).toBe(0)
      r.frames(6)
      expect(r.hits()).toBe(1)
    })

    await it('does not hit again sooner because of a short text after a hit', async () => {
      const r = beside('stationary')
      const everyMs = 3 * SAFE_AFTER_MS
      Object.assign(r.enemy.get(HostileComponent) as HostileComponent, { attackEveryMs: everyMs })
      r.hero.pos.x += 8
      r.frames(3)
      expect(r.hits()).toBe(1)
      SessionState.set(r.scene, new DialogueStateComponent([['Hello']], null))
      r.frames(10)
      SessionState.unset(r.scene, DialogueStateComponent)
      r.frames(Math.floor(everyMs / FRAME_MS) - 20)
      expect(r.hits()).toBe(1)
      r.frames(20)
      expect(r.hits()).toBe(2)
    })

    await it('comes no nearer, and comes on when the text is gone, however long it was', async () => {
      const r = beside()
      r.hero.pos.x = TILE / 2
      r.enemy.pos.x = 4.5 * TILE
      r.frames(1)
      const { x } = r.enemy.pos
      SessionState.set(r.scene, new DialogueStateComponent([['Hello']], null))
      r.frames(300)
      expect(Math.abs(r.enemy.pos.x - x) < 1).toBe(true)
      SessionState.unset(r.scene, DialogueStateComponent)
      r.frames(20)
      expect(r.enemy.pos.x).toBeLessThan(x - 5)
    })
  })

  await describe('an enemy and water', async () => {
    for (const water of ['~', 'w']) {
      const pond = ['......', water.repeat(6), water.repeat(6), '......']
      await it(`stays ashore after the hero, also when it is pushed (${water})`, async () => {
        const r = rig(pond)
        const hero = r.hero(2, 3)
        const enemy = r.enemy(2, 0)
        r.frames(60)
        expect(enemy.pos.y).toBe(TILE - 6)
        hero.pos.y = -20
        enemy.pos.y -= 4
        r.hit(enemy, hero, 3)
        r.frames(8)
        expect(enemy.pos.y).toBe(TILE - 6)
      })
    }

    await it('walks through water that its round leads over', async () => {
      const r = rig(['.....', '~~~~~', '.....'])
      const enemy = r.enemy(2, 0, { behaviour: 'patrol', waypoints: [{ tileX: 2, tileY: 2 }] })
      r.frames(80)
      expect(tileOf(enemy)).toStrictEqual([2, 2])
    })

    await it('chases in the water when it was put there', async () => {
      const r = rig(['~~~~~~~', '.......', '~~~~~~~'])
      const hero = r.hero(6, 2)
      const enemy = r.enemy(1, 0)
      r.frames(240)
      expect(gap(enemy, hero) < 0.75).toBe(true)
    })

    await it('minds no water in a game without swimming', async () => {
      const r = rig(['.....', '~~~~~', '.....'], { swimming: false })
      const hero = r.hero(2, 2)
      const enemy = r.enemy(2, 0)
      r.frames(100)
      expect(gap(enemy, hero) < 0.75).toBe(true)
    })
  })
  await describe('people and the edge of the map', async () => {
    await it('come in from beside it, on a round and in a scene, and stay in', async () => {
      const r = rig(['.....', '.....'])
      r.hero(4, 0)
      const walks = r.person(-3, 0, 'route', [{ tileX: 1, tileY: 0 }])
      const led = r.person(-3, 1, 'still')
      r.frames(1)
      startMoveRoute(r.scene, led, [
        { kind: 'walk', dir: 'left', tiles: 2 },
        { kind: 'walk', dir: 'right', tiles: 4 },
      ])
      r.frames(120)
      expect([tileOf(walks), tileOf(led)]).toStrictEqual([
        [1, 0],
        [1, 1],
      ])
      startMoveRoute(r.scene, led, [{ kind: 'walk', dir: 'left', tiles: 5 }], { throughWalls: true })
      r.frames(120)
      expect(tileOf(led)).toStrictEqual([0, 1])
    })
  })
  await describe('people and water', async () => {
    /** Every row the person has been on. */
    const rowsOf = (r: ReturnType<typeof rig>, person: Actor, frames = 1500) => {
      const rows = new Set<number>()
      r.frames(frames, () => void rows.add(tileOf(person)[1]))
      return [...rows].sort()
    }

    for (const water of ['~', 'w']) {
      await it(`somebody who strolls or follows stays ashore (${water})`, async () => {
        const pond = ['.......', '.......', water.repeat(7), water.repeat(7)]
        const strolls = rig(pond)
        strolls.hero(6, 0)
        expect(rowsOf(strolls, strolls.person(2, 1, 'wander'))).toStrictEqual([0, 1])
        const follows = rig(pond)
        follows.hero(2, 3)
        expect(rowsOf(follows, follows.person(2, 0, 'follow'), 200)).toStrictEqual([0, 1])
      })
    }

    await it('somebody placed on open water strolls on it as before', async () => {
      const r = rig(['.......', '~~~~~~~', '~~~~~~~', '~~~~~~~'])
      r.hero(6, 0)
      expect(rowsOf(r, r.person(2, 2, 'wander'))).toStrictEqual([0, 1, 2, 3])
    })

    await it('a round leads over open water, and stops at water that is a wall', async () => {
      const last = (water: string) => {
        const r = rig(['...', water.repeat(3), '...'])
        r.hero(0, 0)
        return Math.max(...rowsOf(r, r.person(2, 0, 'route', [{ tileX: 2, tileY: 2 }]), 200))
      }
      expect([last('~'), last('w')]).toStrictEqual([2, 0])
    })

    await it('a scene walks a person over open water and no further, a hero who swims through all of it', async () => {
      const steps = [{ kind: 'walk' as const, dir: 'down' as const, tiles: 2 }]
      const end = (water: string, who: 'person' | 'hero', throughWalls = false) => {
        const r = rig(['...', water.repeat(3), '...'])
        const hero = r.hero(who === 'hero' ? 2 : 0, 0)
        hero.addComponent(new PlayerActorComponent({}, 'down', 96, 'idle-down', 0))
        hero.addComponent(new MovementComponent(6))
        const walker = who === 'hero' ? hero : r.person(2, 0, 'still')
        r.frames(1)
        startMoveRoute(r.scene, walker, steps, { throughWalls })
        r.frames(60)
        return tileOf(walker)[1]
      }
      expect([end('~', 'person'), end('w', 'person'), end('w', 'person', true)]).toStrictEqual([2, 0, 2])
      expect([end('~', 'hero'), end('w', 'hero')]).toStrictEqual([2, 2])
    })

    await it('water painted during a run counts at once', async () => {
      const r = rig(['...', '...', '...'])
      const tileMap = r.mapResource.getTileMapForPlane('ground')
      const tile = tileMap?.getTile(1, 1)
      const editor = tileMap?.get(MapEditorComponent)
      if (!tileMap || !tile || !editor) throw new Error('fixture: no tile')
      expect(isTileOpen(r.mapResource, 1, 1)).toBe(true)
      setSpritesAt(editor, 1, 1, 'ground', [{ spriteSetId: 'tiles', spriteId: 4 }])
      r.mapResource.refreshTileSolidFromEditor(tileMap, tile)
      expect([isTileOpen(r.mapResource, 1, 1), isTileOpen(r.mapResource, 1, 1, true)]).toStrictEqual([false, true])
    })
  })
}
