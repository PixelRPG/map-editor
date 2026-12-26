/**
 * The real hero: spawned by `PlayerSystem` through its real foot collider,
 * walked into a solid thing on its own row, and saved at rest and respawned.
 *
 * "The hero's tile is where its feet are" only holds if the spawn, the
 * collision and the save record agree, so this drives all three.
 */

import { describe, expect, it } from '@gjsify/unit'
import { Actor, CollisionSystem, type Engine, EventEmitter, MotionSystem, Scene, vec } from 'excalibur'

import {
  CameraFocusComponent,
  CollisionComponent,
  emptyPlayerRecord,
  GameSaveStateComponent,
  initialSaveRecord,
  LOCAL_PLAYER_ID,
  PlayerComponent,
  PlayerSessionComponent,
  SpawnOverrideComponent,
  TileTransformComponent,
} from '../components/index.ts'
import { InputSourceComponent } from '../components/input-source.component.ts'
import { MapResource } from '../resource/MapResource.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import type { CharacterDefinition, SoundEntry } from '../types/data/index.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { AudioSystem } from './audio.system.ts'
import { CollisionRegionSystem } from './collision-region.system.ts'
import { PlayerSystem } from './player.system.ts'
import { SolidThingSystem } from './solid-thing.system.ts'
import { WalkOnTileSystem } from './walk-on-tile.system.ts'

/** The hero's placeholder picture needs a canvas; the Node leg has none, so it skips (as `combat-action.spec.ts` does). */
const DOM_AVAILABLE = typeof document !== 'undefined'

const TILE = 16

/** The real hero is a 16x32 sprite; the 16x16 placeholder would put its feet inside the tile row it spawns on. */
const HERO = { id: 'hero', name: 'Hero', spriteSetId: 'hero-set' } as unknown as CharacterDefinition
const HERO_SPRITES = {
  data: { id: 'hero-set', spriteWidth: 16, spriteHeight: 32, sprites: [], characterAnimations: [] },
  sprites: {},
  animations: {},
} as unknown as SpriteSetResource
const SET = 'tiles'
const FREE = 1
const WALL = 2
/** Water of a ready-made sheet: each tile has a shape of its own, so they are no single block. */
const STONE = { tileProperties: { surface: 'stone' } }
const SHAPED_WALL = {
  id: 3,
  ...STONE,
  solid: true,
  colliders: [{ type: 'rectangle', x: 0, y: 0, width: 16, height: 16 }],
}
const ROW = 1
const THING_X = 4
/** The camera sees 3 x 3 tiles of the 8 x 3 corridor, so it can stand on x = 24..104. */
const VIEW = { drawWidth: 3 * TILE, drawHeight: 3 * TILE } as unknown as Engine

type Stepped = SolidThingSystem | CollisionRegionSystem | PlayerSystem | CollisionSystem | MotionSystem

/** The corridor; a wall is where `isWall` says so. */
function makeMap(isWall: (x: number, y: number) => boolean = () => false, wall = WALL): MapResource {
  const spriteSet = {
    data: {
      id: SET,
      sprites: [{ id: FREE, solid: false, ...STONE }, { id: WALL, solid: true, ...STONE }, SHAPED_WALL],
    },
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
  for (let y = 0; y < 3; y++)
    for (let x = 0; x < 8; x++) sprites.push({ x, y, spriteSetId: SET, spriteId: isWall(x, y) ? wall : FREE })
  internals._mapData = {
    id: 'corridor',
    name: 'corridor',
    columns: 8,
    rows: 3,
    tileWidth: TILE,
    tileHeight: TILE,
    spriteSets: [{ id: SET, path: 'spritesets/tiles.json' }],
    objectPlacements: [],
    layers: [{ id: 'ground', name: 'Ground', visible: true, plane: 'ground', sprites }],
  }
  return mapResource
}

interface Rig {
  scene: Scene
  store: GameSaveStateComponent
  input: InputSourceComponent
  hero: Actor
  events: EventEmitter<EngineEventMap>
  /** Every sound of the run, by its id. */
  played: string[]
}

/** A scene with the game's own order of systems, the hero spawned on `(tileX, ROW)` by the real system; `null` leaves the place to it. */
function makeRig(tileX: number | null, record = initialSaveRecord([]), ...walls: Parameters<typeof makeMap>): Rig {
  const mapResource = makeMap(...walls)
  const scene = new Scene()
  scene.engine = VIEW
  const events = new EventEmitter<EngineEventMap>()
  const store = new GameSaveStateComponent(record)
  SessionState.set(scene, store)
  if (tileX !== null) SessionState.set(scene, new SpawnOverrideComponent(tileX, ROW))
  const input = new InputSourceComponent()
  SessionState.set(scene, input)
  scene.world.add(new CollisionRegionSystem())
  scene.world.add(new SolidThingSystem(mapResource))
  scene.world.add(new PlayerSystem(mapResource, events, HERO, HERO_SPRITES))
  const played: string[] = []
  const step = {
    id: 'step',
    name: {},
    path: 'builtin:step',
    kind: 'sfx',
    license: 'CC0',
    url: '',
  } as unknown as SoundEntry
  const audio = new AudioSystem(events, [step], { play: ({ id }) => void played.push(id) })
  for (const system of [new WalkOnTileSystem(mapResource, events), audio]) system.onInitialize(scene.world, scene)
  for (const system of stepped(scene)) system.onInitialize?.(scene.world, scene)
  mapResource.addToScene(scene)
  applyRuntimeMode(scene, true)
  const hero = scene.world.entityManager.entities.find((e) => e.has(PlayerComponent)) as Actor
  return { scene, store, input, hero, events, played }
}

function stepped(scene: Scene): Stepped[] {
  return scene.world.systemManager.systems.filter(
    (system): system is Stepped =>
      system instanceof SolidThingSystem ||
      system instanceof CollisionRegionSystem ||
      system instanceof PlayerSystem ||
      system instanceof CollisionSystem ||
      system instanceof MotionSystem,
  )
}

function tick(scene: Scene, frames = 1): void {
  const systems = stepped(scene)
  for (let i = 0; i < frames; i++) {
    scene.world.entityManager.updateEntities(scene, 16)
    for (const system of systems) system.onUpdate(16)
    const plane = scene.world.entityManager.entities.length >= 0 ? scene.tileMaps[0] : undefined
    const dirty = plane as unknown as { _collidersDirty?: boolean; applyRegions?: () => void } | undefined
    if (dirty?._collidersDirty) dirty.applyRegions?.()
  }
}

/** A placement-like solid thing on `(THING_X, ROW)`, the way the spawn pipeline builds it. */
function thing(scene: Scene, tileX = THING_X): Actor {
  const actor = new Actor({ x: tileX * TILE + TILE / 2, y: ROW * TILE + TILE / 2, width: TILE, height: TILE })
  actor.addComponent(new TileTransformComponent(tileX, ROW, 'ground'))
  actor.addComponent(new CollisionComponent())
  scene.add(actor)
  return actor
}

function savedTile(store: GameSaveStateComponent): { x: number; y: number } {
  const mine = store.record.players[LOCAL_PLAYER_ID]
  return { x: mine?.tileX ?? -1, y: mine?.tileY ?? -1 }
}

export default async () => {
  await describe('PlayerSystem on the real foot collider', async () => {
    await it('is refused a step onto a solid thing on its own row', async () => {
      if (!DOM_AVAILABLE) return
      const { scene, input, hero } = makeRig(1)
      thing(scene)
      input.moveX = 1
      tick(scene, 120)
      // Feet (6 px half-width) stop at the thing's left edge.
      expect(hero.pos.x + 6 <= THING_X * TILE + 0.5).toBe(true)
      expect(hero.pos.x > 2 * TILE).toBe(true)
    })

    await it('takes the same step once the thing stops blocking', async () => {
      if (!DOM_AVAILABLE) return
      const { scene, input, hero } = makeRig(1)
      const door = thing(scene)
      input.moveX = 1
      tick(scene, 120)
      expect(hero.pos.x + 6 <= THING_X * TILE + 0.5).toBe(true)
      door.removeComponent(CollisionComponent, true)
      tick(scene, 120)
      expect(hero.pos.x > (THING_X + 1) * TILE).toBe(true)
    })

    await it('saves at rest and respawns on the same tile, five times over', async () => {
      if (!DOM_AVAILABLE) return
      let record = initialSaveRecord([])
      record.players[LOCAL_PLAYER_ID] = { ...emptyPlayerRecord(), mapId: 'corridor', tileX: 2, tileY: ROW }
      let tile = { x: 2, y: ROW }
      for (let round = 0; round < 5; round++) {
        const rig = makeRig(tile.x, record)
        tick(rig.scene, 5)
        tile = savedTile(rig.store)
        record = rig.store.record
        expect(tile.x).toBe(2)
        expect(tile.y).toBe(ROW)
      }
    })
  })

  await describe('a hero who arrives in a wall', async () => {
    if (!DOM_AVAILABLE) return
    const shapes = {
      'on one tile of it': (x: number, y: number) => x === 3 && y === ROW,
      'in a lake': (x: number) => x > 1 && x < 6,
      'on a map that is water all over': () => true,
    }
    const free = makeRig(3)
    tick(free.scene, 2)
    for (const [where, isWall] of Object.entries(shapes)) {
      await it(`rests where they are, ${where}`, async () => {
        for (const wall of [WALL, SHAPED_WALL.id]) {
          const { scene, hero, events } = makeRig(3, undefined, isWall, wall)
          const steps: number[] = []
          events.on(EngineEvent.PLAYER_TILE_CHANGED, ({ tileX }) => void steps.push(tileX))
          for (let i = 0; i < 60; i++) {
            tick(scene)
            expect([hero.pos.x, hero.pos.y]).toStrictEqual([free.hero.pos.x, free.hero.pos.y])
          }
          expect(steps).toStrictEqual([])
        }
      })
    }

    await it('walks out of it, and is held by it like by any other after that', async () => {
      const { scene, input, hero } = makeRig(3, undefined, shapes['in a lake'])
      tick(scene, 3)
      input.moveX = 1
      tick(scene, 60)
      expect(hero.pos.x > 6 * TILE + 6).toBe(true)
      input.moveX = -1
      tick(scene, 60)
      expect(Math.abs(hero.pos.x - 6 - 6 * TILE) < 0.5).toBe(true)
    })

    await it('goes through no wall beside the place they arrive on, however early they walk', async () => {
      const { scene, input, hero } = makeRig(3, undefined, (x) => x === 4)
      input.moveX = 1
      tick(scene, 90)
      expect(hero.pos.x + 6 <= 4 * TILE + 0.5).toBe(true)
    })
  })

  await describe('the steps one hears of the hero', async () => {
    if (!DOM_AVAILABLE) return
    await it('are one for every other tile they really get to, and none on the spot', async () => {
      const walk = makeRig(1, undefined, (x) => x === 5)
      walk.input.moveX = 1
      tick(walk.scene, 200)
      expect(walk.played).toStrictEqual(['step', 'step', 'step'])
      const inLake = makeRig(3, undefined, () => true, SHAPED_WALL.id)
      tick(inLake.scene, 200)
      expect(inLake.played).toStrictEqual([])
      const onThing = makeRig(4)
      for (const x of [3, 4, 5]) thing(onThing.scene, x)
      tick(onThing.scene, 200)
      expect(onThing.played.length < 2).toBe(true)
    })
  })

  await describe('PlayerSystem on a map without a spawn point', async () => {
    const startAt = (x: number, y: number, standing?: number) => {
      const { scene } = makeRig(null)
      if (standing !== undefined) {
        const thing = new Actor()
        thing.addComponent(new TileTransformComponent(standing, ROW, 'ground'))
        scene.add(thing)
      }
      applyRuntimeMode(scene, false)
      tick(scene)
      scene.camera.pos = vec(x, y)
      applyRuntimeMode(scene, true)
      tick(scene)
      const session = SessionState.get(scene, PlayerSessionComponent)
      return { x: session?.lastTileX, y: session?.lastTileY }
    }

    await it('starts the hero on the same tile wherever the view is', async () => {
      if (!DOM_AVAILABLE) return
      for (const [x, y] of [
        [2 * TILE + 3, 5],
        [640, 400],
        [-1, 5],
      ])
        expect(startAt(x, y)).toStrictEqual({ x: 4, y: 1 })
    })

    await it('starts the hero beside a thing in the middle', async () => {
      if (!DOM_AVAILABLE) return
      expect(startAt(0, 0, 4)).toStrictEqual({ x: 4, y: 0 })
    })
  })

  await describe('PlayerSystem and the camera', async () => {
    /** One frame in excalibur's order: the systems, then the camera. */
    const frame = (scene: Scene): number => {
      tick(scene)
      scene.camera.runStrategies(VIEW, 16)
      return scene.camera.pos.x
    }
    const look = (scene: Scene, tileX: number, mapId = 'corridor') =>
      SessionState.set(scene, new CameraFocusComponent(mapId, tileX, ROW))
    const looking = (scene: Scene) => SessionState.get(scene, CameraFocusComponent) !== null

    await it('follows the walking hero', async () => {
      if (!DOM_AVAILABLE) return
      const { scene, input, hero } = makeRig(2)
      expect(frame(scene)).toBe(hero.pos.x)
      const before = hero.pos.x
      input.moveX = 1
      for (let i = 0; i < 20; i++) expect(frame(scene)).toBe(hero.pos.x)
      expect(hero.pos.x > before).toBe(true)
    })

    await it('looks elsewhere while there is a focus and is back in the frame it goes', async () => {
      if (!DOM_AVAILABLE) return
      const { scene, hero } = makeRig(2)
      frame(scene)
      look(scene, 5)
      expect(frame(scene)).toBe(5.5 * TILE)
      SessionState.unset(scene, CameraFocusComponent)
      expect(frame(scene)).toBe(hero.pos.x)
    })

    await it('comes back when the hero is defeated, not when somebody else is', async () => {
      if (!DOM_AVAILABLE) return
      const { scene, hero, events } = makeRig(2)
      const other = thing(scene)
      look(scene, 5)
      events.emit(EngineEvent.ENTITY_DEFEATED, { entityId: other.id })
      expect(frame(scene)).toBe(5.5 * TILE)
      events.emit(EngineEvent.ENTITY_DEFEATED, { entityId: hero.id })
      expect(looking(scene)).toBe(false)
      expect(frame(scene)).toBe(hero.pos.x)
    })

    await it('comes back when the test run is left, and leaves the editor camera free', async () => {
      if (!DOM_AVAILABLE) return
      const { scene, hero } = makeRig(2)
      look(scene, 5)
      frame(scene)
      applyRuntimeMode(scene, false)
      expect(frame(scene)).toBe(hero.pos.x)
      expect(looking(scene)).toBe(false)
      expect(scene.camera.strategies.length).toBe(0)
    })

    await it('comes back on a restart, which leaves and re-enters within one tick', async () => {
      if (!DOM_AVAILABLE) return
      const { scene, hero } = makeRig(2)
      look(scene, 5)
      frame(scene)
      applyRuntimeMode(scene, false)
      applyRuntimeMode(scene, true)
      expect(looking(scene)).toBe(false)
      expect(frame(scene)).toBe(hero.pos.x)
    })

    await it('does not follow the player onto the next map', async () => {
      if (!DOM_AVAILABLE) return
      const old = makeRig(2)
      look(old.scene, 5)
      const next = makeRig(3)
      expect(looking(next.scene)).toBe(false)
      expect(frame(next.scene)).toBe(next.hero.pos.x)
      look(next.scene, 5, 'the-old-map')
      expect(frame(next.scene)).toBe(next.hero.pos.x)
    })
  })
}
