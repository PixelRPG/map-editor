/**
 * Region indexing and the region-scoped tile colliders.
 *
 * The pure half (indexing, masks) needs no engine. The integration half
 * drives a real Scene and checks the property that matters: a hero never
 * passes a wall, including one that sits exactly on a region edge.
 */

import { named } from '../utils/named.fixture.ts'
import { describe, expect, it } from '@gjsify/unit'
import {
  Actor,
  type Collider,
  Colliders,
  CollisionSystem,
  CollisionType,
  CompositeCollider,
  EventEmitter,
  MotionSystem,
  Scene,
  type Tile,
  vec,
} from 'excalibur'

import { CollisionComponent } from '../components/collision.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import { MapResource } from '../resource/MapResource.ts'
import { PlaneTileMap } from '../resource/plane-tile-map.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { CollisionRegionSystem } from '../systems/collision-region.system.ts'
import { SolidThingSystem } from '../systems/solid-thing.system.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import {
  COLLISION_REGION_TILES as R,
  createRegionGrid,
  markRegionsAround,
  regionIndexOfTile,
} from './collision-regions.ts'
import { applyRuntimeMode } from './runtime-mode.ts'

const TILE = 16
const SET = 'tiles'
const COLUMNS = 3 * R
/** The first column of the second region: a wall exactly on the border. */
const BORDER_WALL_X = R

function makeScene(wallX: number, rows = 3): { scene: Scene; tileMap: PlaneTileMap; mapResource: MapResource } {
  const spriteSet = {
    data: {
      id: SET,
      sprites: [
        { id: 1, solid: false },
        { id: 2, solid: true },
      ],
    },
    sprites: {},
    animations: {},
  } as unknown as SpriteSetResource
  const mapResource = new MapResource('maps/long.json', { headless: true })
  const internals = mapResource as unknown as {
    _mapData: unknown
    spriteSetResources: Map<string, SpriteSetResource>
  }
  internals.spriteSetResources = new Map([[SET, spriteSet]])
  const sprites = []
  for (let x = 0; x < COLUMNS; x++) sprites.push({ x, y: 1, spriteSetId: SET, spriteId: x === wallX ? 2 : 1 })
  internals._mapData = {
    id: 'long',
    name: 'long',
    columns: COLUMNS,
    rows,
    tileWidth: TILE,
    tileHeight: TILE,
    spriteSets: [{ id: SET, path: 'spritesets/tiles.json' }],
    objectPlacements: [],
    layers: [{ id: 'ground', name: 'Ground', visible: true, plane: 'ground', sprites }],
  }
  const scene = new Scene()
  scene.world.add(new CollisionRegionSystem())
  for (const system of steppedSystems(scene)) system.onInitialize?.(scene.world, scene)
  mapResource.addToScene(scene)
  const tileMap = mapResource.getTileMapForPlane('ground')
  if (!(tileMap instanceof PlaneTileMap)) throw new Error('fixture: ground plane is not a PlaneTileMap')
  applyRuntimeMode(scene, true)
  return { scene, tileMap, mapResource }
}

function steppedSystems(scene: Scene): (CollisionRegionSystem | CollisionSystem | MotionSystem)[] {
  return scene.world.systemManager.systems.filter(
    (system): system is CollisionRegionSystem | CollisionSystem | MotionSystem =>
      system instanceof CollisionRegionSystem || system instanceof CollisionSystem || system instanceof MotionSystem,
  )
}

function tick(scene: Scene, frames: number, ms = 16): void {
  const systems = steppedSystems(scene)
  for (let i = 0; i < frames; i++) {
    scene.world.entityManager.updateEntities(scene, ms)
    for (const system of systems) system.onUpdate(ms)
  }
}

function colliders(tileMap: PlaneTileMap): Collider[] {
  const collider = tileMap.collider.get()
  return collider instanceof CompositeCollider ? collider.getColliders() : []
}

/** What stands in the way, as places and sizes; the order says nothing. */
function shapes(list: readonly Collider[]): string[] {
  return list.map(({ bounds: b }) => [b.left, b.top, b.right, b.bottom].join()).sort()
}

/** A small generator with a seed, so a failure can be looked at again. */
function numbers(seed: number): (below: number) => number {
  let state = seed
  return (below) => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff
    return (state >> 8) % below
  }
}

/** A tile near a region border more often than not: that is where a rebuild could forget one. */
function anyTile(tileMap: PlaneTileMap, next: (below: number) => number): Tile {
  const near = (size: number) =>
    next(3) === 0 ? next(size) : Math.min(size - 1, R * (1 + next(size / R - 1)) - 1 + next(2))
  return tileMap.getTile(near(tileMap.columns), near(tileMap.rows)) as Tile
}

/** Open, a whole wall, or half a wall with a shape of its own. */
function block(tile: Tile, kind: number): void {
  tile.clearColliders()
  if (kind === 2) tile.addCollider(Colliders.Box(TILE, TILE / 2, vec(0, 0), vec(0, TILE / 2)))
  tile.isSolid = kind > 0
}

/** How often the map looked for something to build from now on. */
function countRebuilds(tileMap: PlaneTileMap): () => number {
  const internals = tileMap as unknown as { _updateColliders: () => void }
  const update = internals._updateColliders
  let count = 0
  internals._updateColliders = () => {
    count++
    update()
  }
  return () => count
}

function boxCount(tileMap: PlaneTileMap): number {
  const collider = tileMap.collider.get()
  return collider instanceof CompositeCollider ? collider.getColliders().length : 0
}

function hero(scene: Scene, tileX: number, speed: number): Actor {
  const actor = new Actor({
    x: (tileX + 0.5) * TILE,
    y: 1.5 * TILE,
    width: 8,
    height: 8,
    collisionType: CollisionType.Active,
  })
  actor.vel = vec(speed, 0)
  scene.add(actor)
  return actor
}

export default async () => {
  await describe('collision regions: indexing', async () => {
    const grid = createRegionGrid({ columns: COLUMNS, rows: 3 })

    await it('cuts the map into square regions, rounding up', async () => {
      expect(grid.regionColumns).toBe(3)
      expect(grid.regionRows).toBe(1)
      expect(createRegionGrid({ columns: R + 1, rows: R + 1 }).count).toBe(4)
    })

    await it('indexes tiles, with the border tile in the later region', async () => {
      expect(regionIndexOfTile(grid, 0, 0)).toBe(0)
      expect(regionIndexOfTile(grid, R - 1, 2)).toBe(0)
      expect(regionIndexOfTile(grid, R, 0)).toBe(1)
      expect(regionIndexOfTile(grid, COLUMNS - 1, 0)).toBe(2)
      expect(regionIndexOfTile(grid, -1, 0)).toBe(-1)
      expect(regionIndexOfTile(grid, COLUMNS, 0)).toBe(-1)
    })

    await it('marks only the regions a body can reach', async () => {
      const mask = new Uint8Array(grid.count)
      markRegionsAround(grid, mask, R / 2, 1, 4, 4)
      expect(Array.from(mask).join()).toBe('1,0,0')
    })

    await it('marks both sides when a body is within the margin of a border', async () => {
      const mask = new Uint8Array(grid.count)
      markRegionsAround(grid, mask, R - 1, 1, 4, 4)
      expect(Array.from(mask).join()).toBe('1,1,0')
    })

    await it('keeps the edge regions for a body off the map', async () => {
      const mask = new Uint8Array(grid.count)
      markRegionsAround(grid, mask, -50, 1, 2, 2)
      expect(Array.from(mask).join()).toBe('1,0,0')
    })
  })

  await describe('collision regions: tile colliders', async () => {
    await it('builds boxes only near the hero, not for the whole map', async () => {
      const { scene, tileMap } = makeScene(2 * R + 5)
      hero(scene, 2, 0)
      tick(scene, 2)
      expect(boxCount(tileMap)).toBe(0)
      expect(tileMap.regions.active[2]).toBe(0)
    })

    await it('swaps regions when the hero crosses into a new one', async () => {
      const { scene, tileMap } = makeScene(2 * R + 5)
      const actor = hero(scene, R - 2, 0)
      tick(scene, 1)
      expect(tileMap.regions.active[1]).toBe(1)
      actor.pos = vec((2 * R + 4) * TILE, 1.5 * TILE)
      tick(scene, 2)
      expect(tileMap.regions.active[2]).toBe(1)
      expect(tileMap.regions.active[0]).toBe(0)
      expect(boxCount(tileMap)).toBe(1)
    })

    await it('stops a hero at a wall exactly on a region border', async () => {
      const { scene } = makeScene(BORDER_WALL_X)
      const actor = hero(scene, R - 6, 90)
      tick(scene, 240)
      expect(actor.pos.x + 4 <= BORDER_WALL_X * TILE + 0.5).toBe(true)
    })

    await it('stops a fast hero at the border wall on normal frames', async () => {
      const { scene } = makeScene(BORDER_WALL_X)
      // 600 px/s is ~10 px per 16 ms step: faster than any hero, still
      // inside what Excalibur's own solver resolves against a 16 px wall.
      const actor = hero(scene, R - 6, 600)
      tick(scene, 60)
      expect(actor.pos.x + 4 <= BORDER_WALL_X * TILE + 0.5).toBe(true)
    })

    await it('rebuilds nothing for a solid thing that walks far from the hero, and has it when they come', async () => {
      const { scene, tileMap, mapResource } = makeScene(-1)
      const events = new EventEmitter<EngineEventMap>()
      const solidThings = new SolidThingSystem(mapResource, events)
      solidThings.onInitialize(scene.world, scene)
      const at = new TileTransformComponent(2 * R + 2, 1, 'ground')
      const thing = new Actor({ collisionType: CollisionType.PreventCollision })
      thing.addComponent(at)
      thing.addComponent(new CollisionComponent())
      scene.add(thing)
      const actor = hero(scene, 2, 0)
      solidThings.onUpdate()
      tick(scene, 2)
      const built = [...colliders(tileMap)]
      const rebuilds = countRebuilds(tileMap)
      const walkTo = (tileX: number) => {
        at.tileX = tileX
        events.emit(EngineEvent.NPC_TILE_CHANGED, { who: named(thing) })
        tick(scene, 1)
      }

      walkTo(2 * R + 3)
      expect(colliders(tileMap)).toStrictEqual(built)
      expect(rebuilds()).toBe(0)

      actor.pos = vec((2 * R - 1) * TILE, 1.5 * TILE)
      tick(scene, 1)
      expect(boxCount(tileMap)).toBe(1)
      actor.vel = vec(90, 0)
      tick(scene, 120)
      expect(actor.pos.x + 4 <= (2 * R + 3) * TILE + 0.5).toBe(true)

      walkTo(2 * R + 5)
      // The wall took the speed away.
      actor.vel = vec(90, 0)
      tick(scene, 120)
      expect(actor.pos.x > (2 * R + 4) * TILE).toBe(true)
      expect(actor.pos.x + 4 <= (2 * R + 5) * TILE + 0.5).toBe(true)
    })

    await it('leaves the colliders of the other regions alone when a tile changes', async () => {
      const { scene, tileMap } = makeScene(-1, R)
      hero(scene, R - 1, 0)
      const change = (x: number, kind: number) => {
        const tile = tileMap.getTile(x, 5) as Tile
        tileMap.changeTile(tile, () => block(tile, kind))
        tick(scene, 1)
      }
      for (const x of [2, R - 1, R, R + 5]) change(x, 1)
      const [left, right] = [0, R].map((from) =>
        colliders(tileMap).filter(({ bounds }) => bounds.left >= from * TILE && bounds.left < (from + R) * TILE),
      )
      expect([left.length, right.length]).toStrictEqual([2, 2])
      change(R - 1, 0)
      expect(left.some((box) => colliders(tileMap).includes(box))).toBe(false)
      expect(right.every((box) => colliders(tileMap).includes(box))).toBe(true)
      expect(shapes(colliders(tileMap))).toStrictEqual(shapes([left[0], ...right]))
    })

    await it('ends up with what a full build makes, whatever changed', async () => {
      const next = numbers(7)
      const { scene, tileMap } = makeScene(-1, 2 * R)
      const full = makeScene(-1, 2 * R)
      // The same walk twice. The second map builds everything again each time.
      const heroes = [scene, full.scene].map((s) => hero(s, R - 1, 0))
      for (let round = 0; round < 400; round++) {
        for (let n = next(4); n >= 0; n--) {
          const tile = anyTile(tileMap, next)
          const kind = next(3)
          const twin = full.tileMap.getTile(tile.x, tile.y) as Tile
          tileMap.changeTile(tile, () => block(tile, kind))
          block(twin, kind)
        }
        full.tileMap.flagCollidersDirty()
        if (next(8) === 0) {
          const at = vec((next(COLUMNS) + 0.5) * TILE, (next(2 * R) + 0.5) * TILE)
          for (const actor of heroes) actor.pos = at.clone()
        }
        const vel = vec(next(241) - 120, next(241) - 120)
        for (const actor of heroes) actor.vel = vel.clone()
        for (const s of [scene, full.scene]) tick(s, 3)

        const built = shapes(colliders(tileMap))
        if (built.join(' ') !== shapes(colliders(full.tileMap)).join(' ')) throw new Error(`other walls, ${round}`)
        // What the solver finds, not only what the map lists.
        const tracked = scene.physics.collisionProcessor.getColliders().filter(({ owner }) => owner === tileMap)
        if (built.join(' ') !== shapes(tracked).join(' ')) throw new Error(`other walls in the solver, ${round}`)
        if (!heroes[0].pos.equals(heroes[1].pos)) throw new Error(`${heroes[0].pos} is not ${heroes[1].pos}, ${round}`)
      }
      expect(boxCount(tileMap)).toBeGreaterThan(20)
    })

    await it('has every wall again in the next run, one with a shape of its own too', async () => {
      const { scene, tileMap } = makeScene(-1)
      const wall = tileMap.getTile(5, 1) as Tile
      tileMap.changeTile(wall, () => {
        wall.addCollider(Colliders.Box(TILE, TILE, vec(0, 0)))
        wall.isSolid = true
      })
      const actor = hero(scene, 2, 90)
      tick(scene, 60)
      expect(actor.pos.x + 4 <= 5 * TILE + 0.5).toBe(true)
      applyRuntimeMode(scene, false)
      tick(scene, 2)
      expect(boxCount(tileMap)).toBe(0)
      applyRuntimeMode(scene, true)
      tick(scene, 3)
      actor.vel = vec(90, 0)
      tick(scene, 60)
      expect(actor.pos.x + 4 <= 5 * TILE + 0.5).toBe(true)
    })
  })
}
