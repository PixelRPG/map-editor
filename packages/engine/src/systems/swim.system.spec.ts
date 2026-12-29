/**
 * Swimming under the real hero: `PlayerSystem`, `WalkOnTileSystem` and
 * `SwimSystem` on one corridor of land, water, an island and a wall.
 * Arrivals by door, save and restart are in `engine/swimming-in-a-run.spec.ts`.
 */

import { describe, expect, it } from '@gjsify/unit'
import { type Actor, Animation, EventEmitter, Scene } from 'excalibur'

import {
  DepthSortComponent,
  GameSaveStateComponent,
  GroundEffectComponent,
  initialSaveRecord,
  PlayerActorComponent,
  PlayerComponent,
  SpawnOverrideComponent,
} from '../components/index.ts'
import { InputSourceComponent } from '../components/input-source.component.ts'
import { MapResource } from '../resource/MapResource.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { startMoveRoute } from '../services/move-route.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import type { CharacterDefinition } from '../types/data/index.ts'
import type { EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { MoveRouteSystem } from './move-route.system.ts'
import { PlayerSystem } from './player.system.ts'
import { SwimSystem } from './swim.system.ts'
import { WalkOnTileSystem } from './walk-on-tile.system.ts'

/** The hero's placeholder picture needs a canvas; the Node leg has none, so it skips. */
const DOM_AVAILABLE = typeof document !== 'undefined'

const TILE = 16
const ROW = 1
const SPEED = 6 * TILE
const HERO = { id: 'hero', name: 'Hero', spriteSetId: 'none' } as unknown as CharacterDefinition

const GRASS = 1
const WATER = 2
const STONE = 3
const WATER_WALL = 4
/** Columns of the corridor: what lies where. */
const LAND_AT = 1
const WATER_AT = 3
const ISLAND_AT = 5
const WALL_AT = 7
/** Water with grass on one side: the shore. */
const SHORE_AT = 2
/** The placeholder hero is 16 px tall, and three tenths of it may be under. */
const HERO_HEIGHT = 16
const CUT = 4

function makeMap(): MapResource {
  const tile = (id: number, surface: string, solid = false) => ({
    id,
    solid,
    tileProperties: { walkable: !solid, surface },
  })
  const spriteSet = {
    data: {
      id: 'tiles',
      sprites: [tile(GRASS, 'grass'), tile(WATER, 'water'), tile(STONE, 'stone'), tile(WATER_WALL, 'water', true)],
    },
    sprites: {},
    animations: {},
  } as unknown as SpriteSetResource
  const mapResource = new MapResource('maps/pond.json', { headless: true })
  const internals = mapResource as unknown as {
    _mapData: unknown
    spriteSetResources: Map<string, SpriteSetResource>
  }
  internals.spriteSetResources = new Map([['tiles', spriteSet]])
  const at = (x: number, y: number, spriteId: number) => ({ x, y, spriteSetId: 'tiles', spriteId })
  const ground = []
  for (let y = 0; y < 3; y++) {
    for (let x = 0; x < 9; x++) ground.push(at(x, y, x === WALL_AT ? WATER_WALL : x < 2 ? GRASS : WATER))
  }
  internals._mapData = {
    id: 'pond',
    name: 'pond',
    columns: 9,
    rows: 3,
    tileWidth: TILE,
    tileHeight: TILE,
    spriteSets: [{ id: 'tiles', path: 'spritesets/tiles.json' }],
    objectPlacements: [],
    layers: [
      { id: 'ground', name: 'Ground', visible: true, plane: 'ground', sprites: ground },
      { id: 'island', name: 'Island', visible: true, plane: 'ground', sprites: [at(ISLAND_AT, ROW, STONE)] },
    ],
  }
  return mapResource
}

/** A run with the hero put on `(tileX, ROW)`, systems in the game's own order; nothing has ticked yet. */
function makeRig(tileX: number) {
  const mapResource = makeMap()
  const scene = new Scene()
  scene.engine = { drawWidth: 96, drawHeight: 96 } as never
  const events = new EventEmitter<EngineEventMap>()
  SessionState.set(scene, new GameSaveStateComponent(initialSaveRecord([])))
  SessionState.set(scene, new SpawnOverrideComponent(tileX, ROW))
  const input = new InputSourceComponent()
  SessionState.set(scene, input)
  const systems = [
    new PlayerSystem(mapResource, events, HERO),
    new WalkOnTileSystem(mapResource, events),
    new MoveRouteSystem(mapResource, events),
    new SwimSystem(mapResource, events),
  ]
  for (const system of systems) scene.world.add(system)
  for (const system of systems) system.onInitialize?.(scene.world, scene)
  mapResource.addToScene(scene)
  applyRuntimeMode(scene, true)
  const hero = scene.world.entityManager.entities.find((e) => e.has(PlayerComponent)) as Actor

  /** One frame: the systems, then the hero is carried by its velocity. */
  const tick = (frames = 1) => {
    for (let i = 0; i < frames; i++) {
      scene.world.entityManager.updateEntities(scene, 16)
      for (const system of systems) system.onUpdate(16)
      hero.pos.x += hero.vel.x * 0.016
    }
  }
  const factor = () => hero.get(GroundEffectComponent)?.speedFactor ?? 1
  /** Put the hero's foot in the middle of a tile and let it take the step. */
  const stepTo = (tileX: number) => {
    hero.pos.x = tileX * TILE + TILE / 2
    tick(2)
  }
  const shown = () => {
    const picture = hero.graphics.current
    if (!(picture instanceof Animation)) throw new Error('the hero shows no animation')
    return picture
  }
  return { scene, events, input, hero, tick, factor, stepTo, shown }
}

export default async () => {
  await describe('SwimSystem', async () => {
    await it('swims from the first frame of a run that begins in water, with a key already down', async () => {
      if (!DOM_AVAILABLE) return
      const { input, hero, tick } = makeRig(WATER_AT)
      input.moveX = 1
      tick()
      expect(hero.vel.x).toBe(SPEED / 2)
    })

    await it('walks at full speed on land, halves in water and recovers on an island over water', async () => {
      if (!DOM_AVAILABLE) return
      const { input, hero, tick } = makeRig(LAND_AT)
      input.moveX = 1
      tick()
      expect(hero.vel.x).toBe(SPEED)
      const speeds = new Map<number, number>()
      for (let i = 0; i < 200; i++) {
        tick()
        // A step is seen at the end of a frame, so the next one is the first to know.
        const before = Math.floor(hero.pos.x / TILE)
        tick()
        if (Math.floor(hero.pos.x / TILE) === before) speeds.set(before, hero.vel.x)
      }
      expect(speeds.get(2)).toBe(SPEED / 2)
      expect(speeds.get(WATER_AT)).toBe(SPEED / 2)
      expect(speeds.get(ISLAND_AT)).toBe(SPEED)
      expect(speeds.get(ISLAND_AT + 1)).toBe(SPEED / 2)
    })

    await it('takes twice as long to cross water as land', async () => {
      if (!DOM_AVAILABLE) return
      const frames = (from: number) => {
        const { input, hero, tick } = makeRig(from)
        input.moveX = 1
        const start = hero.pos.x
        let n = 0
        for (; hero.pos.x < start + TILE && n < 500; n++) tick()
        return n
      }
      const land = frames(0)
      const water = frames(WATER_AT)
      expect(water >= 2 * land - 2 && water <= 2 * land + 2).toBe(true)
    })

    await it('leaves a move route its own pace', async () => {
      if (!DOM_AVAILABLE) return
      const { scene, hero, tick, factor } = makeRig(2)
      tick()
      expect(factor()).toBe(0.5)
      startMoveRoute(scene, hero, [{ kind: 'walk', dir: 'right', tiles: 2 }])
      tick(2)
      expect(Math.round(hero.vel.x)).toBe(SPEED)
    })

    await it('is out of the water once the run ends', async () => {
      if (!DOM_AVAILABLE) return
      const { scene, hero, tick } = makeRig(WATER_AT)
      tick()
      expect(hero.has(GroundEffectComponent)).toBe(true)
      applyRuntimeMode(scene, false)
      expect(hero.has(GroundEffectComponent)).toBe(false)
    })

    await it('sinks in open water, and stands whole at the shore, beside an island and on it', async () => {
      if (!DOM_AVAILABLE) return
      const { hero, stepTo, shown, tick } = makeRig(LAND_AT)
      tick()
      const seen = [LAND_AT, SHORE_AT, WATER_AT, ISLAND_AT - 1, ISLAND_AT, ISLAND_AT + 1, WALL_AT + 1, LAND_AT].map(
        (x) => {
          stepTo(x)
          return [hero.get(GroundEffectComponent)?.sunkPx ?? null, shown().height]
        },
      )
      expect(seen).toStrictEqual([
        [null, HERO_HEIGHT],
        [0, HERO_HEIGHT],
        [TILE / 2, HERO_HEIGHT - CUT],
        [0, HERO_HEIGHT],
        [null, HERO_HEIGHT],
        [0, HERO_HEIGHT],
        [TILE / 2, HERO_HEIGHT - CUT],
        [null, HERO_HEIGHT],
      ])
    })

    await it('is sunk in the first frame of every run that begins in open water, and whole on land', async () => {
      if (!DOM_AVAILABLE) return
      const { scene, tick, shown } = makeRig(WATER_AT)
      tick()
      const heights = [shown().height]
      for (const tileX of [WATER_AT, LAND_AT, WATER_AT]) {
        applyRuntimeMode(scene, false)
        tick()
        SessionState.set(scene, new SpawnOverrideComponent(tileX, ROW))
        applyRuntimeMode(scene, true)
        tick()
        heights.push(shown().height)
      }
      const sunk = HERO_HEIGHT - CUT
      expect(heights).toStrictEqual([sunk, sunk, HERO_HEIGHT, sunk])
    })

    await it('keeps the upper edge, the foot, the depth order and the collider where they were', async () => {
      if (!DOM_AVAILABLE) return
      const { hero, stepTo } = makeRig(LAND_AT)
      const where = () => ({
        top: hero.graphics.localBounds.top,
        y: hero.pos.y,
        z: hero.z,
        foot: hero.get(PlayerActorComponent)?.footOffsetY,
        sortFoot: hero.get(DepthSortComponent)?.footOffset,
        collider: hero.collider.localBounds.bottom,
      })
      stepTo(SHORE_AT)
      const before = where()
      stepTo(WATER_AT)
      expect(hero.graphics.localBounds.bottom).toBe(HERO_HEIGHT / 2 - CUT)
      expect(where()).toStrictEqual(before)
      stepTo(SHORE_AT)
      expect(hero.graphics.localBounds.bottom).toBe(HERO_HEIGHT / 2)
      expect(where()).toStrictEqual(before)
    })

    await it('goes on with the same step on both sides of the waterline', async () => {
      if (!DOM_AVAILABLE) return
      const { hero, input, stepTo, shown } = makeRig(LAND_AT)
      input.moveX = 1
      stepTo(SHORE_AT)
      const cursor = () => [shown().currentFrameIndex, shown().currentFrameTimeLeft]
      hero.graphics.update(150, 1)
      expect(cursor()).toStrictEqual([1, 90])
      stepTo(WATER_AT)
      expect(shown().height).toBe(14 - CUT)
      expect(cursor()).toStrictEqual([1, 90])
      hero.graphics.update(100, 2)
      expect(cursor()).toStrictEqual([0, 110])
      stepTo(SHORE_AT)
      expect(cursor()).toStrictEqual([0, 110])
    })

    await it('cuts each picture once, however often the hero goes in and out', async () => {
      if (!DOM_AVAILABLE) return
      const { input, stepTo, shown } = makeRig(LAND_AT)
      const inWater = new Set<Animation>()
      const onLand = new Set<Animation>()
      for (let i = 0; i < 100; i++) {
        input.moveX = i % 2
        stepTo(WATER_AT)
        inWater.add(shown())
        stepTo(SHORE_AT)
        onLand.add(shown())
      }
      // Standing as it began, walking right, standing to the right.
      expect([inWater.size, onLand.size]).toStrictEqual([3, 3])
    })

    await it('opens a swimmable wall only for a run of a game that can swim', async () => {
      const solidInRun = (swims: boolean) => {
        const mapResource = makeMap()
        const data = mapResource as unknown as { spriteSetResources: Map<string, SpriteSetResource> }
        const wall = data.spriteSetResources.get('tiles')?.data.sprites.find((s) => s.id === WATER_WALL)
        if (wall?.tileProperties) wall.tileProperties.swimmable = true
        const scene = new Scene()
        const system = new SwimSystem(mapResource, new EventEmitter<EngineEventMap>())
        mapResource.addToScene(scene)
        if (swims) scene.world.add(system)
        if (swims) system.onInitialize(scene.world, scene)
        const tile = () => mapResource.getTileMapForPlane('ground')?.getTile(WALL_AT, ROW)?.isSolid
        const edited = tile()
        applyRuntimeMode(scene, true)
        const running = tile()
        applyRuntimeMode(scene, false)
        return [edited, running, tile()]
      }
      expect(solidInRun(true)).toStrictEqual([true, false, true])
      // Swimming switched off: no system, and the water stays a wall.
      expect(solidInRun(false)).toStrictEqual([true, true, true])
    })
  })
}
