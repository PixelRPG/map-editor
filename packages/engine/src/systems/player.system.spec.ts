/**
 * The real hero: spawned by `PlayerSystem` through its real foot collider,
 * walked into a solid thing on its own row, and saved at rest and respawned.
 *
 * "The hero's tile is where its feet are" only holds if the spawn, the
 * collision and the save record agree, so this drives all three.
 */

import { describe, expect, it } from '@gjsify/unit'
import { Actor, CollisionSystem, EventEmitter, MotionSystem, Scene } from 'excalibur'

import {
  CollisionComponent,
  emptyPlayerRecord,
  GameSaveStateComponent,
  initialSaveRecord,
  LOCAL_PLAYER_ID,
  PlayerComponent,
  SpawnOverrideComponent,
  TileTransformComponent,
} from '../components/index.ts'
import { InputSourceComponent } from '../components/input-source.component.ts'
import { MapResource } from '../resource/MapResource.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import type { CharacterDefinition } from '../types/data/index.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import type { EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { CollisionRegionSystem } from './collision-region.system.ts'
import { PlayerSystem } from './player.system.ts'
import { SolidThingSystem } from './solid-thing.system.ts'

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
const ROW = 1
const THING_X = 4

type Stepped = SolidThingSystem | CollisionRegionSystem | PlayerSystem | CollisionSystem | MotionSystem

function makeMap(): MapResource {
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
  for (let y = 0; y < 3; y++) for (let x = 0; x < 8; x++) sprites.push({ x, y, spriteSetId: SET, spriteId: FREE })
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
}

/** A scene with the game's own order of systems, the hero spawned on `(tileX, ROW)` by the real system. */
function makeRig(tileX: number, record = initialSaveRecord([])): Rig {
  const mapResource = makeMap()
  const scene = new Scene()
  const store = new GameSaveStateComponent(record)
  SessionState.set(scene, store)
  SessionState.set(scene, new SpawnOverrideComponent(tileX, ROW))
  const input = new InputSourceComponent()
  SessionState.set(scene, input)
  scene.world.add(new CollisionRegionSystem())
  scene.world.add(new SolidThingSystem(mapResource))
  scene.world.add(new PlayerSystem(mapResource, new EventEmitter<EngineEventMap>(), HERO, HERO_SPRITES))
  for (const system of stepped(scene)) system.onInitialize?.(scene.world, scene)
  mapResource.addToScene(scene)
  applyRuntimeMode(scene, true)
  const hero = scene.world.entityManager.entities.find((e) => e.has(PlayerComponent)) as Actor
  return { scene, store, input, hero }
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
function thing(scene: Scene): Actor {
  const actor = new Actor({ x: THING_X * TILE + TILE / 2, y: ROW * TILE + TILE / 2, width: TILE, height: TILE })
  actor.addComponent(new TileTransformComponent(THING_X, ROW, 'ground'))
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
}
