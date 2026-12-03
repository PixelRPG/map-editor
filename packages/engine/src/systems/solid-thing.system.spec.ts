/**
 * Solid things block the hero during a run and nowhere else.
 *
 * Driven through a real Excalibur `Scene` with a headless `MapResource`,
 * so "the hero stops in front of it" is observed, not inferred.
 */

import { describe, expect, it } from '@gjsify/unit'
import { Actor, CollisionSystem, CollisionType, MotionSystem, Scene, vec } from 'excalibur'

import { CollisionComponent, TileTransformComponent } from '../components/index.ts'
import { MapResource } from '../resource/MapResource.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import { CollisionRegionSystem } from './collision-region.system.ts'
import { SolidThingSystem } from './solid-thing.system.ts'

const TILE = 16
const SET = 'tiles'
const FREE = 1
const WALL_X = 3

type Stepped = SolidThingSystem | CollisionRegionSystem | CollisionSystem | MotionSystem

/** A 6 × 3 corridor of free floor; the solid thing goes at x = 3. */
function makeScene(): { scene: Scene; mapResource: MapResource } {
  const spriteSet = {
    data: { id: SET, sprites: [{ id: FREE, solid: false }] },
    sprites: {},
    animations: {},
  } as unknown as SpriteSetResource
  const mapResource = new MapResource('maps/corridor.json', { headless: true })
  const internals = mapResource as unknown as {
    _mapData: unknown
    spriteSetResources: Map<string, SpriteSetResource>
  }
  internals.spriteSetResources = new Map([[SET, spriteSet]])
  const sprites = []
  for (let x = 0; x < 6; x++) sprites.push({ x, y: 1, spriteSetId: SET, spriteId: FREE })
  internals._mapData = {
    id: 'corridor',
    name: 'corridor',
    columns: 6,
    rows: 3,
    tileWidth: TILE,
    tileHeight: TILE,
    spriteSets: [{ id: SET, path: 'spritesets/tiles.json' }],
    objectPlacements: [],
    layers: [{ id: 'ground', name: 'Ground', visible: true, plane: 'ground', sprites }],
  }
  const scene = new Scene()
  scene.world.add(new SolidThingSystem(mapResource))
  scene.world.add(new CollisionRegionSystem())
  for (const system of stepped(scene)) system.onInitialize?.(scene.world, scene)
  mapResource.addToScene(scene)
  applyRuntimeMode(scene, false)
  return { scene, mapResource }
}

function stepped(scene: Scene): Stepped[] {
  return scene.world.systemManager.systems.filter(
    (system): system is Stepped =>
      system instanceof SolidThingSystem ||
      system instanceof CollisionRegionSystem ||
      system instanceof CollisionSystem ||
      system instanceof MotionSystem,
  )
}

function tick(scene: Scene, frames = 1): void {
  const systems = stepped(scene)
  for (let i = 0; i < frames; i++) {
    scene.world.entityManager.updateEntities(scene, 16)
    for (const system of systems) system.onUpdate(16)
  }
}

/** A placement-like actor on tile (x, 1), the way the spawn pipeline builds it. */
function thing(scene: Scene, solid: boolean, tileX = WALL_X): Actor {
  const actor = new Actor({
    x: tileX * TILE + TILE / 2,
    y: 1.5 * TILE,
    width: TILE,
    height: TILE,
    collisionType: CollisionType.PreventCollision,
  })
  actor.addComponent(new TileTransformComponent(tileX, 1, 'ground'))
  if (solid) actor.addComponent(new CollisionComponent())
  scene.add(actor)
  return actor
}

/** The hero in the corridor, pushing right. */
function hero(scene: Scene): Actor {
  const actor = new Actor({
    x: 1.5 * TILE,
    y: 1.5 * TILE,
    width: 8,
    height: 8,
    collisionType: CollisionType.Active,
  })
  actor.vel = vec(60, 0)
  scene.add(actor)
  return actor
}

function groundTile(mapResource: MapResource, x: number) {
  const tile = mapResource.getTileMapForPlane('ground')?.getTile(x, 1)
  if (!tile) throw new Error('fixture: no ground tile')
  return tile
}

export default async () => {
  await describe('solid things', async () => {
    await it('stops the hero in front of a solid thing during a run', async () => {
      const { scene } = makeScene()
      thing(scene, true)
      const walker = hero(scene)
      applyRuntimeMode(scene, true)
      tick(scene, 90)
      expect(walker.pos.x + 4 <= WALL_X * TILE + 0.5).toBe(true)
    })

    await it('lets the hero walk through a thing that is not solid', async () => {
      const { scene } = makeScene()
      thing(scene, false)
      const walker = hero(scene)
      applyRuntimeMode(scene, true)
      tick(scene, 90)
      expect(walker.pos.x > (WALL_X + 1) * TILE).toBe(true)
    })

    await it('marks nothing solid in the editor', async () => {
      const { scene, mapResource } = makeScene()
      thing(scene, true)
      tick(scene, 3)
      expect(groundTile(mapResource, WALL_X).isSolid).toBe(false)
    })

    await it('gives the tile back when the run stops', async () => {
      const { scene, mapResource } = makeScene()
      thing(scene, true)
      applyRuntimeMode(scene, true)
      tick(scene, 3)
      expect(groundTile(mapResource, WALL_X).isSolid).toBe(true)
      applyRuntimeMode(scene, false)
      tick(scene, 3)
      expect(groundTile(mapResource, WALL_X).isSolid).toBe(false)
    })

    await it('blocks again on a second run', async () => {
      const { scene } = makeScene()
      thing(scene, true)
      applyRuntimeMode(scene, true)
      tick(scene, 3)
      applyRuntimeMode(scene, false)
      tick(scene, 3)
      applyRuntimeMode(scene, true)
      const walker = hero(scene)
      tick(scene, 90)
      expect(walker.pos.x + 4 <= WALL_X * TILE + 0.5).toBe(true)
    })

    await it('blocks a solid thing that appears mid-run', async () => {
      const { scene } = makeScene()
      applyRuntimeMode(scene, true)
      tick(scene, 3)
      thing(scene, true)
      const walker = hero(scene)
      tick(scene, 90)
      expect(walker.pos.x + 4 <= WALL_X * TILE + 0.5).toBe(true)
    })

    await it('frees the tile when its thing is removed mid-run', async () => {
      const { scene, mapResource } = makeScene()
      applyRuntimeMode(scene, true)
      const wall = thing(scene, true)
      tick(scene, 3)
      expect(groundTile(mapResource, WALL_X).isSolid).toBe(true)
      wall.kill()
      scene.world.remove(wall, false)
      tick(scene, 3)
      expect(groundTile(mapResource, WALL_X).isSolid).toBe(false)
    })
  })
}
