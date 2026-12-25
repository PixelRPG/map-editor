/**
 * People move: each behaviour, the radius, the walls and the hero.
 *
 * Driven through a real Excalibur `Scene` and `MotionSystem` with a headless
 * `MapResource`, so "it walked there" is observed on the actor's position.
 */

import { describe, expect, it } from '@gjsify/unit'
import { Actor, CollisionType, type Engine, EventEmitter, MotionSystem, Scene, vec } from 'excalibur'

import {
  ActionRunComponent,
  FigureComponent,
  InventoryComponent,
  MovementComponent,
  NpcRouteComponent,
  NpcWalkComponent,
  type NpcBehavior,
  type NpcWaypoint,
  PlacementIdComponent,
  PlayerComponent,
  TileTransformComponent,
} from '../components/index.ts'
import { MapResource } from '../resource/MapResource.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { turnFigure } from '../services/figure-picture.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { NPC_ACTIVE_TILES, NPC_VIEW_MARGIN_TILES, NpcMovementSystem } from './npc-movement.system.ts'

const TILE = 16
const SET = 'tiles'
const FREE = 1
const WALL = 2
const SIZE = 60

interface Rig {
  scene: Scene
  mapResource: MapResource
  system: NpcMovementSystem
  motion: MotionSystem
  events: EventEmitter<EngineEventMap>
}

/** A `SIZE` × `SIZE` field of free floor; `walls` are tiles of the ground plane marked solid. */
function makeRig(walls: ReadonlyArray<readonly [number, number]> = []): Rig {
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
  const scene = new Scene()
  const events = new EventEmitter<EngineEventMap>()
  const system = new NpcMovementSystem(mapResource, events)
  scene.world.add(system)
  const motion = scene.world.systemManager.systems.find((s): s is MotionSystem => s instanceof MotionSystem)
  if (!motion) throw new Error('fixture: no MotionSystem')
  for (const s of [system, motion]) s.onInitialize?.(scene.world, scene)
  mapResource.addToScene(scene)
  applyRuntimeMode(scene, false)
  return { scene, mapResource, system, motion, events }
}

function person(
  rig: Rig,
  id: string,
  tile: readonly [number, number],
  behavior: NpcBehavior,
  waypoints: NpcWaypoint[] = [],
  speed = 4,
): Actor {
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
  actor.addComponent(new NpcRouteComponent(waypoints, undefined, behavior))
  rig.scene.add(actor)
  return actor
}

function hero(rig: Rig, tile: readonly [number, number]): Actor {
  const actor = new Actor({
    x: tile[0] * TILE + TILE / 2,
    y: tile[1] * TILE + TILE / 2,
    width: 8,
    height: 8,
    collisionType: CollisionType.PreventCollision,
  })
  actor.addComponent(new PlayerComponent())
  rig.scene.add(actor)
  return actor
}

function tick(rig: Rig, frames: number, run = true): void {
  applyRuntimeMode(rig.scene, run)
  for (let i = 0; i < frames; i++) {
    rig.scene.world.entityManager.updateEntities(rig.scene, 16)
    rig.system.onUpdate(16)
    rig.motion.onUpdate(16)
  }
}

function tileOf(actor: Actor): string {
  return `${Math.floor(actor.pos.x / TILE)},${Math.floor(actor.pos.y / TILE)}`
}

/** Tiles a person stands on over `frames` frames, in order. */
function trail(rig: Rig, actor: Actor, frames: number): string[] {
  const seen: string[] = []
  for (let i = 0; i < frames; i++) {
    tick(rig, 1)
    const here = tileOf(actor)
    if (seen[seen.length - 1] !== here) seen.push(here)
  }
  return seen
}

export default async () => {
  await describe('NpcMovementSystem', async () => {
    await it('leaves a still person where it was placed', async () => {
      const rig = makeRig()
      hero(rig, [30, 30])
      const p = person(rig, 'a', [30, 31], 'still')
      tick(rig, 300)
      expect(tileOf(p)).toBe('30,31')
    })

    await it('lets a person that predates behavior stand still', async () => {
      const rig = makeRig()
      hero(rig, [30, 30])
      const p = person(rig, 'a', [30, 31], 'still')
      expect(p.get(NpcRouteComponent)?.behavior).toBe('still')
      tick(rig, 120)
      expect(tileOf(p)).toBe('30,31')
    })

    await it('wanders reproducibly for the same seed', async () => {
      const first = makeRig()
      hero(first, [30, 30])
      const a = person(first, 'villager-7', [30, 33], 'wander')
      const second = makeRig()
      hero(second, [30, 30])
      const b = person(second, 'villager-7', [30, 33], 'wander')
      const walkA = trail(first, a, 900)
      const walkB = trail(second, b, 900)
      expect(walkA.length > 3).toBe(true)
      expect(walkA.join('|')).toBe(walkB.join('|'))
    })

    await it('wanders differently for a different seed', async () => {
      const first = makeRig()
      hero(first, [30, 30])
      const a = person(first, 'villager-7', [30, 33], 'wander')
      const second = makeRig()
      hero(second, [30, 30])
      const b = person(second, 'villager-8', [30, 33], 'wander')
      expect(trail(first, a, 900).join('|') === trail(second, b, 900).join('|')).toBe(false)
    })

    await it('keeps a wanderer on walkable tiles and near home', async () => {
      const walls: Array<readonly [number, number]> = [
        [31, 33],
        [29, 33],
        [30, 32],
      ]
      const rig = makeRig(walls)
      hero(rig, [30, 20])
      const p = person(rig, 'w', [30, 33], 'wander')
      const seen = trail(rig, p, 1500)
      expect(seen.length > 3).toBe(true)
      for (const key of seen) {
        const [x, y] = key.split(',').map(Number)
        expect(walls.some(([wx, wy]) => wx === x && wy === y)).toBe(false)
        expect(Math.abs(x - 30) <= 3 && Math.abs(y - 33) <= 3).toBe(true)
      }
    })

    await it('walks a route through its points and loops', async () => {
      const rig = makeRig()
      hero(rig, [30, 20])
      const p = person(
        rig,
        'r',
        [30, 30],
        'route',
        [
          { tileX: 33, tileY: 30 },
          { tileX: 33, tileY: 32 },
          { tileX: 30, tileY: 32 },
          { tileX: 30, tileY: 30 },
        ],
        8,
      )
      const seen = trail(rig, p, 1200)
      expect(seen.includes('33,30')).toBe(true)
      expect(seen.includes('33,32')).toBe(true)
      expect(seen.includes('30,32')).toBe(true)
      // A second lap: the start tile shows up again after the first corner.
      expect(seen.indexOf('30,30', seen.indexOf('30,32')) > -1).toBe(true)
    })

    await it('trails the nearest player and stops beside them', async () => {
      const rig = makeRig()
      const h = hero(rig, [30, 30])
      const p = person(rig, 'f', [36, 30], 'follow', [], 8)
      tick(rig, 600)
      const [px, py] = tileOf(p).split(',').map(Number)
      expect(Math.abs(px - 30) + Math.abs(py - 30)).toBe(1)
      h.pos.x = 24 * TILE + 8
      tick(rig, 900)
      const [qx, qy] = tileOf(p).split(',').map(Number)
      expect(Math.abs(qx - 24) + Math.abs(qy - 30)).toBe(1)
    })

    /** Speak to `p`: what `EventActionSystem` puts on whoever's list it runs. */
    const speakTo = (p: Actor, playerId = 'player-1', by: 'action-button' | 'auto' = 'action-button') =>
      p.addComponent(new ActionRunComponent([], true, by, playerId))
    const facing = (p: Actor) => p.get(FigureComponent)?.facing

    await it('stops whoever is spoken to on a whole tile, facing the hero, and lets them go on after it', async () => {
      const ways = [
        ['wander', []],
        ['follow', []],
        ['route', [{ tileX: 40, tileY: 33 }]],
      ] as const
      for (const [behavior, stops] of ways) {
        const rig = makeRig()
        const h = hero(rig, [30, 25])
        const p = person(rig, 'talker', [30, 33], behavior, [...stops])
        const other = person(rig, 'other', [20, 33], 'route', [{ tileX: 5, tileY: 33 }])
        for (let i = 0; i < 300 && !p.get(NpcWalkComponent)?.moving; i++) tick(rig, 1)
        tick(rig, 3)
        const { tileX, tileY } = p.get(TileTransformComponent) as TileTransformComponent
        h.pos = vec((tileX - 1) * TILE + 8, tileY * TILE + 8)
        speakTo(p)
        tick(rig, 60)
        const otherBefore = tileOf(other)
        tick(rig, 240)
        expect(p.pos.x).toBe(tileX * TILE + 8)
        expect(p.pos.y).toBe(tileY * TILE + 8)
        expect(facing(p)).toBe('left')
        expect(tileOf(other) === otherBefore).toBe(false)

        p.removeComponent(ActionRunComponent, true)
        h.pos = vec(30 * TILE + 8, 25 * TILE + 8)
        tick(rig, 10)
        expect(tileOf(p)).toBe(`${tileX},${tileY}`)
        expect(trail(rig, p, 600).length > 1).toBe(true)
      }
    })

    await it('stays where a scene led it until that scene is over', async () => {
      const rig = makeRig()
      hero(rig, [30, 25])
      const p = person(rig, 'granny', [30, 33], 'wander')
      const rope = person(rig, 'rope', [31, 25], 'still')
      speakTo(rope)
      tick(rig, 1)
      // As a move route leaves them.
      p.vel = vec(0, 0)
      const at = tileOf(p)
      rig.events.emit(EngineEvent.MOVE_ROUTE_FINISHED, { entityId: p.id, routeId: 1, reason: 'completed' })
      expect(trail(rig, p, 600)).toStrictEqual([at])
      rope.removeComponent(ActionRunComponent, true)
      expect(trail(rig, p, 600).length > 1).toBe(true)
    })

    await it('turns to the player who speaks, not to the other one, and not again when the list turns them', async () => {
      const rig = makeRig()
      const near = hero(rig, [30, 32])
      near.addComponent(new InventoryComponent('player-1'))
      const far = hero(rig, [33, 33])
      far.addComponent(new InventoryComponent('player-2'))
      const p = person(rig, 'talker', [30, 33], 'wander')
      tick(rig, 1)
      const at = p.get(TileTransformComponent) as TileTransformComponent
      far.pos = vec((at.tileX + 1) * TILE + 8, at.tileY * TILE + 8)
      speakTo(p, 'player-2')
      tick(rig, 60)
      expect(facing(p)).toBe('right')
      turnFigure(p, rig.mapResource, 'down')
      tick(rig, 60)
      expect(facing(p)).toBe('down')
    })

    await it('begins the next run free when the last one ended in a talk', async () => {
      const rig = makeRig()
      hero(rig, [30, 25])
      const p = person(rig, 'talker', [30, 33], 'wander')
      tick(rig, 60)
      speakTo(p)
      tick(rig, 60)
      p.removeComponent(ActionRunComponent, true)
      tick(rig, 2, false)
      expect(trail(rig, p, 600).length > 1).toBe(true)
    })

    await it('leaves people far from every player standing', async () => {
      const rig = makeRig()
      hero(rig, [2, 2])
      const far = 2 + NPC_ACTIVE_TILES + 5
      const p = person(rig, 'far', [far, far], 'wander')
      tick(rig, 600)
      expect(tileOf(p)).toBe(`${far},${far}`)
    })

    await it('moves people the view shows, however far, and nobody beyond it', async () => {
      const rig = makeRig()
      hero(rig, [2, 2])
      // A view of 30 tiles to each side of tile 30, as a camera held at the map's edge sees it.
      rig.scene.engine = { drawWidth: 60 * TILE, drawHeight: 60 * TILE } as unknown as Engine
      rig.scene.camera.pos = vec(2 * TILE, 2 * TILE)
      const seen = 2 + NPC_ACTIVE_TILES + 5
      const unseen = 2 + 30 + NPC_VIEW_MARGIN_TILES + 3
      const near = person(rig, 'near', [seen, seen], 'wander')
      const far = person(rig, 'far', [unseen, unseen], 'wander')
      tick(rig, 600)
      expect(tileOf(near) === `${seen},${seen}`).toBe(false)
      expect(tileOf(far)).toBe(`${unseen},${unseen}`)
    })

    await it('does not move anyone in the editor', async () => {
      const rig = makeRig()
      hero(rig, [30, 30])
      const p = person(rig, 'e', [30, 33], 'wander')
      tick(rig, 600, false)
      expect(tileOf(p)).toBe('30,33')
    })

    await it('puts people back where they were placed when the run stops', async () => {
      const rig = makeRig()
      hero(rig, [30, 30])
      const p = person(rig, 'h', [30, 33], 'wander')
      tick(rig, 600)
      expect(tileOf(p) === '30,33').toBe(false)
      tick(rig, 2, false)
      expect(tileOf(p)).toBe('30,33')
      expect(p.get(TileTransformComponent)?.tileY).toBe(33)
    })

    await it('waits at a wall and never enters it', async () => {
      const rig = makeRig([[31, 30]])
      hero(rig, [30, 20])
      const p = person(rig, 'b', [30, 30], 'route', [{ tileX: 34, tileY: 30 }], 8)
      const seen = trail(rig, p, 600)
      expect(seen.includes('31,30')).toBe(false)
    })

    await it('never walks onto the hero', async () => {
      const rig = makeRig()
      hero(rig, [32, 30])
      const p = person(rig, 'h', [30, 30], 'route', [{ tileX: 34, tileY: 30 }], 8)
      const seen = trail(rig, p, 600)
      expect(seen.includes('32,30')).toBe(false)
    })
  })
}
