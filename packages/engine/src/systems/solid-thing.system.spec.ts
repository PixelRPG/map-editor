/**
 * Solid things block the hero during a run and nowhere else.
 *
 * Driven through a real Excalibur `Scene` with a headless `MapResource`,
 * so "the hero stops in front of it" is observed, not inferred.
 */

import { describe, expect, it } from '@gjsify/unit'
import { Actor, Colliders, CollisionSystem, CollisionType, MotionSystem, Scene, vec } from 'excalibur'

import {
  CollisionComponent,
  EntityStatesComponent,
  MovementComponent,
  TileTransformComponent,
} from '../components/index.ts'
import { MapResource } from '../resource/MapResource.ts'
import type { PlaneTileMap } from '../resource/plane-tile-map.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { actorSpawnPosition, actorTile, FOOT_COLLIDER_HEIGHT, footOffsetY } from '../services/actor-tile.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import { CollisionRegionSystem } from './collision-region.system.ts'
import { SolidThingSystem } from './solid-thing.system.ts'

const TILE = 16
const SET = 'tiles'
const FREE = 1
const TREE = 2
const WALL_X = 3

type Stepped = SolidThingSystem | CollisionRegionSystem | CollisionSystem | MotionSystem

/** A 6 × 3 corridor of free floor; the solid thing goes at x = 3. */
function makeScene(treeAt?: number): { scene: Scene; mapResource: MapResource } {
  const spriteSet = {
    data: {
      id: SET,
      sprites: [
        { id: FREE, solid: false },
        { id: TREE, solid: true },
      ],
    },
    sprites: {},
    animations: {},
    hasHoles: (id: number) => id === TREE,
  } as unknown as SpriteSetResource
  const mapResource = new MapResource('maps/corridor.json', { headless: true })
  const internals = mapResource as unknown as {
    _mapData: unknown
    spriteSetResources: Map<string, SpriteSetResource>
  }
  internals.spriteSetResources = new Map([[SET, spriteSet]])
  const sprites = []
  for (let x = 0; x < 6; x++) sprites.push({ x, y: 1, spriteSetId: SET, spriteId: FREE })
  if (treeAt !== undefined) sprites.push({ x: treeAt, y: 1, spriteSetId: SET, spriteId: TREE })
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
  // The order the game registers them in (`game-systems/specs/core.ts`).
  scene.world.add(new CollisionRegionSystem())
  scene.world.add(new SolidThingSystem(mapResource))
  for (const system of stepped(scene)) system.onInitialize?.(scene.world, scene)
  mapResource.addToScene(scene)
  applyRuntimeMode(scene, false)
  resources.set(scene, mapResource)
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

const resources = new WeakMap<Scene, MapResource>()
function mapResourceOf(scene: Scene): MapResource | undefined {
  return resources.get(scene)
}

function tick(scene: Scene, frames = 1): void {
  const systems = stepped(scene)
  for (let i = 0; i < frames; i++) {
    scene.world.entityManager.updateEntities(scene, 16)
    for (const system of systems) system.onUpdate(16)
    // What `TileMap.update()` does after the systems in a real frame: a tile
    // that flipped solidity rebuilds the colliders for the next one.
    const plane = mapResourceOf(scene)?.getTileMapForPlane('ground') as PlaneTileMap | undefined
    if (plane && (plane as unknown as { _collidersDirty: boolean })._collidersDirty) plane.applyRegions()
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

const OPENS = [
  { id: 'open', name: 'Open', when: { flag: 'open' }, components: [{ type: 'collision', blocking: false }] },
]

/** Like {@link thing}, with a state that opens it. */
function gate(scene: Scene, isOpen: boolean, base: { type: string }[] = [{ type: 'collision' }]): Actor {
  const actor = thing(scene, !isOpen)
  actor.addComponent(new EntityStatesComponent(OPENS as never, base as never))
  return actor
}

/** Push the hero to the right for a while, as one does who holds the key. */
function walkOn(scene: Scene, walker: Actor): boolean {
  for (let i = 0; i < 120; i++) {
    walker.vel = vec(60, 0)
    tick(scene)
  }
  return walker.pos.x > (WALL_X + 1) * TILE
}

/**
 * The hero in the corridor, pushing right. Built like the real one
 * (`player.system.ts`): a tall sprite whose centre is a row above its feet,
 * with the 8 px foot box at the bottom as the only collider.
 */
function hero(scene: Scene): Actor {
  const height = 32
  const foot = footOffsetY(height)
  const spawn = actorSpawnPosition(1, 1, foot, TILE, TILE)
  const actor = new Actor({
    x: spawn.x,
    y: spawn.y,
    width: 16,
    height,
    collisionType: CollisionType.Active,
  })
  actor.collider.use(Colliders.Box(12, FOOT_COLLIDER_HEIGHT, vec(0.5, 0.5), vec(0, foot)))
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
      expect(walker.pos.x + 6 <= WALL_X * TILE + 0.5).toBe(true)
      // The row the game reports for the hero is the row of the thing that stopped them.
      expect(actorTile(walker.pos.x, walker.pos.y, footOffsetY(32), TILE, TILE).tileY).toBe(1)
    })

    await it('lets the hero through once the thing stops blocking (open state)', async () => {
      const { scene } = makeScene()
      const door = thing(scene, true)
      const walker = hero(scene)
      applyRuntimeMode(scene, true)
      tick(scene, 40)
      expect(walker.pos.x + 6 <= WALL_X * TILE + 0.5).toBe(true)
      door.removeComponent(CollisionComponent, true)
      // The real hero re-applies its input every frame; the solver zeroed this push.
      for (let i = 0; i < 90; i++) {
        walker.vel = vec(60, 0)
        tick(scene)
      }
      expect(walker.pos.x > (WALL_X + 1) * TILE).toBe(true)
    })

    await it('lets the hero through an opened gate with a tree painted on its tile', async () => {
      const { scene, mapResource } = makeScene(WALL_X)
      const door = gate(scene, false)
      const walker = hero(scene)
      applyRuntimeMode(scene, true)
      expect(walkOn(scene, walker)).toBe(false)
      door.removeComponent(CollisionComponent, true)
      expect(walkOn(scene, walker)).toBe(true)
      // Shut again it is a wall, and after the run the tree is one.
      door.addComponent(new CollisionComponent())
      tick(scene)
      expect(groundTile(mapResource, WALL_X).isSolid).toBe(true)
      door.removeComponent(CollisionComponent, true)
      tick(scene)
      expect(groundTile(mapResource, WALL_X).isSolid).toBe(false)
      applyRuntimeMode(scene, false)
      tick(scene)
      expect(groundTile(mapResource, WALL_X).isSolid).toBe(true)
    })

    await it('lets the hero through a gate that was open when they came', async () => {
      const { scene } = makeScene(WALL_X)
      gate(scene, true)
      const walker = hero(scene)
      applyRuntimeMode(scene, true)
      expect(walkOn(scene, walker)).toBe(true)
    })

    await it('begins a second run like the first, also with a tree in the gate', async () => {
      const { scene, mapResource } = makeScene(WALL_X)
      const door = gate(scene, false)
      const seen = () => [groundTile(mapResource, WALL_X).isSolid, mapResource.hasGate(WALL_X, 1)]
      const run = () => {
        applyRuntimeMode(scene, true)
        tick(scene)
        const shut = seen()
        door.removeComponent(CollisionComponent, true)
        tick(scene)
        const open = seen()
        applyRuntimeMode(scene, false)
        door.addComponent(new CollisionComponent())
        tick(scene)
        return { shut, open, after: seen() }
      }
      const first = run()
      expect(first).toStrictEqual({ shut: [true, true], open: [false, true], after: [true, false] })
      expect(run()).toStrictEqual(first)
    })

    await it('stops the hero while a crate stands in the open gate', async () => {
      const { scene, mapResource } = makeScene(WALL_X)
      const door = gate(scene, false)
      thing(scene, true)
      applyRuntimeMode(scene, true)
      tick(scene)
      door.removeComponent(CollisionComponent, true)
      tick(scene)
      expect(groundTile(mapResource, WALL_X).isSolid).toBe(true)
    })

    await it('leaves the wall where a person or a crate was', async () => {
      for (const make of [
        (scene: Scene) => thing(scene, true),
        (scene: Scene) => {
          const person = gate(scene, false, [{ type: 'collision' }, { type: 'movement' }])
          person.addComponent(new MovementComponent(2))
          return person
        },
      ]) {
        const { scene, mapResource } = makeScene(WALL_X)
        const gone = make(scene)
        applyRuntimeMode(scene, true)
        tick(scene)
        gone.removeComponent(CollisionComponent, true)
        tick(scene)
        expect(groundTile(mapResource, WALL_X).isSolid).toBe(true)
      }
    })

    await it('gives the tree back when an open gate is taken off the map', async () => {
      const { scene, mapResource } = makeScene(WALL_X)
      const door = gate(scene, true)
      applyRuntimeMode(scene, true)
      tick(scene)
      expect(groundTile(mapResource, WALL_X).isSolid).toBe(false)
      door.kill()
      scene.world.remove(door, false)
      tick(scene)
      expect(groundTile(mapResource, WALL_X).isSolid).toBe(true)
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
      expect(walker.pos.x + 6 <= WALL_X * TILE + 0.5).toBe(true)
    })

    await it('blocks a solid thing that appears mid-run', async () => {
      const { scene } = makeScene()
      applyRuntimeMode(scene, true)
      tick(scene, 3)
      thing(scene, true)
      const walker = hero(scene)
      tick(scene, 90)
      expect(walker.pos.x + 6 <= WALL_X * TILE + 0.5).toBe(true)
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
