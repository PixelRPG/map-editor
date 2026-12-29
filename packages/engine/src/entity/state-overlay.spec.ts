/**
 * A state changes how a thing looks and whether it blocks.
 *
 * Driven through the real spawn path, a real `Scene` with the systems in
 * their runtime order and a headless `MapResource`, so "the door stops
 * blocking" is read off the tile the hero would hit, not inferred.
 * Design: `docs/concepts/state-overlays.md`.
 */

import { describe, expect, it } from '@gjsify/unit'
import { type Actor, Color, CollisionSystem, EventEmitter, MotionSystem, Rectangle, Scene } from 'excalibur'
import {
  CollisionComponent,
  DepthSortComponent,
  EntityStatesComponent,
  EventActionsComponent,
  type GameSaveRecord,
  GameSaveStateComponent,
  initialSaveRecord,
  TileTransformComponent,
  TriggerFiredComponent,
} from '../components/index.ts'
import { zFor } from '../components/tilemap-plane.component.ts'
import { MapResource } from '../resource/MapResource.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { MapScene } from '../scenes/map.scene.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import { CollisionRegionSystem } from '../systems/collision-region.system.ts'
import { FlagSystem } from '../systems/flag.system.ts'
import { SolidThingSystem } from '../systems/solid-thing.system.ts'
import { StateSystem } from '../systems/state.system.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import type { EntityDefinition, EntityState, FlagData, ObjectPlacement } from '../types/data/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { BUILT_IN_COMPONENT_SPECS } from './registry.ts'
import { buildPlacementEntity } from './spawn-placement.ts'
import { validateEntityDefinitionDetailed } from './validate.ts'

const TILE = 16
const SET = 'tiles'
const FREE = 1
const DOOR_X = 3

const FLAGS: FlagData[] = [
  { id: 'door-open', name: 'Door open', kind: 'yes-no', initial: false, scope: 'game' },
  { id: 'chest-open', name: 'Chest open', kind: 'yes-no', initial: false, scope: 'thing' },
]

/** A real raster so the actor's graphics can compute bounds. */
const fakeSprite = (width: number, height: number): unknown => {
  const rect = new Rectangle({ width, height, color: Color.Red })
  return Object.assign(rect, { clone: () => fakeSprite(width, height) })
}

/** A closed door is one tile tall, an open one is a tall doorway. */
const doorSet = (): SpriteSetResource =>
  ({
    data: { id: 'door', sprites: [] },
    sprites: { 0: fakeSprite(16, 16), 1: fakeSprite(16, 32) },
    animations: {},
  }) as unknown as SpriteSetResource

function mapResource(placements: ObjectPlacement[] = []): MapResource {
  const tiles = { data: { id: SET, sprites: [{ id: FREE, solid: false }] }, sprites: {}, animations: {} }
  const resource = new MapResource('maps/corridor.json', { headless: true })
  const internals = resource as unknown as {
    _mapData: unknown
    spriteSetResources: Map<string, SpriteSetResource>
  }
  internals.spriteSetResources = new Map([
    [SET, tiles as unknown as SpriteSetResource],
    ['door', doorSet()],
  ])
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
    objectPlacements: placements,
    layers: [
      { id: 'ground', name: 'Ground', visible: true, plane: 'ground', sprites },
      { id: 'heroes', name: 'Heroes', visible: true, plane: 'hero', sprites: [] },
    ],
  }
  return resource
}

const closed = { type: 'visual', spriteSetId: 'door', spriteId: 0 }
const opened = { type: 'visual', spriteSetId: 'door', spriteId: 1 }

/** A door: shut and solid, with a talk-to-it body; open and walkable once the flag is set. */
function doorDef(extra: EntityState['components'] = []): EntityDefinition {
  return {
    id: 'door',
    name: 'Door',
    components: [
      closed,
      { type: 'collision' },
      { type: 'trigger', on: 'action-button' },
      { type: 'actions', actions: [{ id: 'a1', type: 'show-text', text: 'Locked' }] },
    ],
    states: [
      {
        id: 'open',
        when: { flag: 'door-open' },
        components: [opened, { type: 'collision', blocking: false }, ...extra],
      },
    ],
  }
}

function placement(id: string, tileX: number, layerId = 'heroes'): ObjectPlacement {
  return { id, layerId, tileX, tileY: 1 }
}

type Stepped = StateSystem | SolidThingSystem | CollisionRegionSystem | CollisionSystem | MotionSystem

/** The runtime order: states first, then the collision systems that read what they rebuilt. */
function rig() {
  const events = new EventEmitter<EngineEventMap>()
  const map = mapResource()
  const scene = new Scene()
  const state = new StateSystem(map)
  const solid = new SolidThingSystem(map)
  scene.world.add(state)
  scene.world.add(solid)
  scene.world.add(new CollisionRegionSystem())
  const systems = [
    state,
    ...scene.world.systemManager.systems.filter(
      (system): system is Stepped =>
        system === solid ||
        system instanceof CollisionRegionSystem ||
        system instanceof CollisionSystem ||
        system instanceof MotionSystem,
    ),
  ] as Stepped[]
  const flags = new FlagSystem(events, FLAGS)
  flags.onInitialize(scene.world, scene)
  for (const system of systems) system.onInitialize?.(scene.world, scene)
  map.addToScene(scene)
  applyRuntimeMode(scene, true)
  const store = () => SessionState.get(scene, GameSaveStateComponent) as GameSaveStateComponent

  const layers = new Map(map.mapData.layers.map((l) => [l.id, l]))
  const spawn = (def: EntityDefinition, at: ObjectPlacement): Actor => {
    const actor = buildPlacementEntity(at, def, map, layers, BUILT_IN_COMPONENT_SPECS, {
      runtime: true,
      world: store().world,
    }) as Actor
    scene.add(actor)
    return actor
  }
  const tick = (frames = 1) => {
    for (let i = 0; i < frames; i++) {
      scene.world.entityManager.updateEntities(scene, 16)
      for (const system of systems) system.onUpdate(16)
    }
  }
  const set = (flag: string, value: boolean, thing?: string) =>
    events.emit(EngineEvent.FLAG_SET, { flag, value, thing })
  const tile = () => map.getTileMapForPlane('ground')?.getTile(DOOR_X, 1)
  return { events, map, scene, state, store, spawn, tick, set, tile }
}

const picture = (actor: Actor): number => actor.graphics.current?.height ?? 0

export default async () => {
  const domAvailable = typeof document !== 'undefined'

  await describe('state overlays — look and blocking', async () => {
    await it('applies: the picture changes and the door stops blocking', async () => {
      if (!domAvailable) return
      const { spawn, tick, set, tile } = rig()
      const door = spawn(doorDef(), placement('door-1', DOOR_X))
      tick(2)
      const shut = picture(door)
      expect(door.has(CollisionComponent)).toBe(true)
      expect(tile()?.isSolid).toBe(true)
      set('door-open', true)
      tick(2)
      expect(picture(door)).not.toBe(shut)
      expect(door.has(CollisionComponent)).toBe(false)
      expect(tile()?.isSolid).toBe(false)
    })

    await it('keeps the same Actor and Entity.id through a change', async () => {
      if (!domAvailable) return
      const { spawn, tick, set, scene } = rig()
      const door = spawn(doorDef(), placement('door-1', DOOR_X))
      const id = door.id
      tick()
      set('door-open', true)
      tick()
      expect(scene.world.entityManager.getById(id)).toBe(door)
      expect(door.id).toBe(id)
    })

    await it('reverts: the flag back to false restores the base picture and collider', async () => {
      if (!domAvailable) return
      const { spawn, tick, set, tile } = rig()
      const door = spawn(doorDef(), placement('door-1', DOOR_X))
      tick()
      const shut = picture(door)
      set('door-open', true)
      tick(2)
      set('door-open', false)
      tick(2)
      expect(picture(door)).toBe(shut)
      expect(door.has(CollisionComponent)).toBe(true)
      expect(tile()?.isSolid).toBe(true)
      expect(door.get(EntityStatesComponent)?.activeStateId).toBe(null)
    })

    await it('keeps what systems attached at runtime across a change', async () => {
      if (!domAvailable) return
      const { spawn, tick, set } = rig()
      const door = spawn(doorDef(), placement('door-1', DOOR_X))
      tick()
      door.addComponent(new TriggerFiredComponent())
      set('door-open', true)
      tick()
      expect(door.has(TriggerFiredComponent)).toBe(true)
      expect(door.has(EntityStatesComponent)).toBe(true)
      // The overlay touched visual and collision only: the body is the base's.
      expect(door.get(EventActionsComponent)?.actions.length).toBe(1)
    })

    await it('re-derives depth from the new picture', async () => {
      if (!domAvailable) return
      const { spawn, tick, set } = rig()
      const door = spawn(doorDef(), placement('door-1', DOOR_X))
      tick()
      const before = door.get(DepthSortComponent)?.footOffset ?? 0
      set('door-open', true)
      tick()
      const after = door.get(DepthSortComponent)?.footOffset ?? 0
      expect(before > 0).toBe(true)
      expect(after).toBe(picture(door) / 2)
      expect(after).not.toBe(before)
    })

    await it('lets the hero walk over a tall thing that no longer blocks', async () => {
      if (!domAvailable) return
      const { spawn, tick, set } = rig()
      const collision = { type: 'collision', blocking: false }
      const states = [{ id: 'open', when: { flag: 'door-open' }, components: [collision] }]
      const gate = { id: 'gate', name: 'Gate', components: [opened, { type: 'collision' }], states }
      const actor = spawn(gate, placement('gate-1', DOOR_X, 'ground'))
      tick()
      expect(actor.z).toBeGreaterThan(zFor('hero'))
      set('door-open', true)
      tick()
      expect(actor.z).toBe(zFor('ground'))
      set('door-open', false)
      tick()
      expect(actor.z).toBeGreaterThan(zFor('hero'))
    })

    await it('builds a thing in its state when it spawns after the flag was set', async () => {
      if (!domAvailable) return
      const { spawn, set, store, tile } = rig()
      set('door-open', true)
      expect(store().flags['door-open']).toBe(true)
      const door = spawn(doorDef(), placement('door-1', DOOR_X))
      // No tick yet: the spawn path resolved the state itself.
      expect(door.get(EntityStatesComponent)?.activeStateId).toBe('open')
      expect(door.has(CollisionComponent)).toBe(false)
      expect(tile()?.isSolid).toBe(false)
    })

    await it('resolves nothing again while the record is unchanged', async () => {
      if (!domAvailable) return
      const { spawn, tick, set, state } = rig()
      spawn(doorDef(), placement('door-1', DOOR_X))
      tick(10)
      expect(state.resolutions).toBe(1)
      set('door-open', true)
      tick(10)
      expect(state.resolutions).toBe(2)
      // An equal write is not a change.
      set('door-open', true)
      tick(10)
      expect(state.resolutions).toBe(2)
    })

    await it('opens only the chest that was touched, from one flag', async () => {
      if (!domAvailable) return
      const { spawn, tick, set } = rig()
      const chest: EntityDefinition = {
        id: 'chest',
        name: 'Chest',
        components: [closed],
        states: [{ id: 'open', when: { flag: 'chest-open' }, components: [opened] }],
      }
      const a = spawn(chest, placement('chest-a', 1))
      const b = spawn(chest, placement('chest-b', 2))
      tick()
      const shut = picture(a)
      set('chest-open', true, 'chest-a')
      tick()
      expect(picture(a)).not.toBe(shut)
      expect(picture(b)).toBe(shut)
      expect(b.get(EntityStatesComponent)?.activeStateId).toBe(null)
    })

    await it('never rebuilds while editing', async () => {
      if (!domAvailable) return
      const { spawn, tick, set, scene } = rig()
      const door = spawn(doorDef(), placement('door-1', DOOR_X))
      tick()
      applyRuntimeMode(scene, false)
      const shut = picture(door)
      set('door-open', true)
      tick(2)
      expect(picture(door)).toBe(shut)
      expect(door.has(CollisionComponent)).toBe(true)
      expect(door.get(EntityStatesComponent)?.activeStateId).toBe(null)
    })

    await it('a restart forgets: a new record puts the base back', async () => {
      if (!domAvailable) return
      const { spawn, tick, set, scene } = rig()
      const door = spawn(doorDef(), placement('door-1', DOOR_X))
      tick()
      set('door-open', true)
      tick()
      expect(door.has(CollisionComponent)).toBe(false)
      // What Engine.newGame() does.
      SessionState.set(scene, new GameSaveStateComponent(initialSaveRecord(FLAGS)))
      tick(2)
      expect(door.has(CollisionComponent)).toBe(true)
      expect(door.get(EntityStatesComponent)?.activeStateId).toBe(null)
    })

    await it('survives a map change: the record is carried and a spawn reads it', async () => {
      if (!domAvailable) return
      const events = new EventEmitter<EngineEventMap>()
      const first = new MapScene(mapResource(), events, { flags: FLAGS })
      const record = SessionState.get(first, GameSaveStateComponent)?.record
      expect(record).toBeDefined()
      if (!record) return
      record.world.flags['door-open'] = true

      const door = doorDef()
      const next = new MapScene(mapResource(), events, { flags: FLAGS, entityLibrary: [door], saveRecord: record })
      // The store migrates what it is given, so it holds an equal copy.
      expect(SessionState.get(next, GameSaveStateComponent)?.flags['door-open']).toBe(true)
      applyRuntimeMode(next, true)
      next.spawnPlacement({ id: 'door-1', layerId: 'heroes', tileX: DOOR_X, tileY: 1, defId: 'door' })
      const spawned = next.world.entityManager.entities.find((e) => e.has(EntityStatesComponent))
      expect(spawned?.get(EntityStatesComponent)?.activeStateId).toBe('open')
      expect(spawned?.has(TileTransformComponent)).toBe(true)
      expect(spawned?.has(CollisionComponent)).toBe(false)
    })

    await it('spawns open when a player already holds the item, e.g. after a map change', async () => {
      if (!domAvailable) return
      const events = new EventEmitter<EngineEventMap>()
      const first = new MapScene(mapResource(), events, { flags: FLAGS })
      const record = SessionState.get(first, GameSaveStateComponent)?.record
      if (!record) return
      record.players.ana = {
        mapId: null,
        tileX: null,
        tileY: null,
        facing: null,
        bag: { key: 1 },
        gold: 0,
        equipped: {},
        components: {},
        wentOff: [],
      }

      const locked = doorDef()
      locked.states = [
        {
          id: 'open',
          when: { type: 'has-item', itemId: 'key' },
          components: [opened, { type: 'collision', blocking: false }],
        },
      ]
      const next = new MapScene(mapResource(), events, { flags: FLAGS, entityLibrary: [locked], saveRecord: record })
      applyRuntimeMode(next, true)
      next.spawnPlacement({ id: 'door-1', layerId: 'heroes', tileX: DOOR_X, tileY: 1, defId: 'door' })
      const spawned = next.world.entityManager.entities.find((e) => e.has(EntityStatesComponent))
      // No tick: the spawn itself read the bag.
      expect(spawned?.get(EntityStatesComponent)?.activeStateId).toBe('open')
      expect(spawned?.has(CollisionComponent)).toBe(false)
    })
  })

  await describe('state overlays — validation', async () => {
    await it('warns only for component types the runtime cannot overlay', async () => {
      const ok = validateEntityDefinitionDetailed(doorDef())
      expect(ok.warnings.filter((w) => w.includes('state "open"')).length).toBe(0)
      const inert = validateEntityDefinitionDetailed(
        doorDef([{ type: 'teleport', targetMapId: 'x', targetTileX: 0, targetTileY: 0 }]),
      )
      const warning = inert.warnings.find((w) => w.includes('state "open"'))
      expect(warning).toBeDefined()
      expect(warning?.includes('teleport')).toBe(true)
      expect(warning?.includes('collision')).toBe(true)
    })
  })

  await describe('save record — every write bumps the revision', async () => {
    const setOpen = (r: GameSaveRecord): void => {
      r.world.flags['door-open'] = true
    }

    await it('moves on a real change and stays on an equal write', async () => {
      const store = new GameSaveStateComponent(initialSaveRecord(FLAGS))
      const start = store.revision
      expect(store.commit(setOpen)).toBe(true)
      const after = store.revision
      expect(after).not.toBe(start)
      expect(store.commit(setOpen)).toBe(false)
      expect(store.revision).toBe(after)
    })

    await it('counts creating a player record as a write', async () => {
      const store = new GameSaveStateComponent(initialSaveRecord(FLAGS))
      const start = store.revision
      store.playerRecord('p1')
      expect(store.revision).not.toBe(start)
      const created = store.revision
      store.playerRecord('p1')
      expect(store.revision).toBe(created)
    })

    await it('takes a step and a turn into the record and leaves the revision', async () => {
      const store = new GameSaveStateComponent(initialSaveRecord(FLAGS))
      const at = { mapId: 'home', tileX: 1, tileY: 2, facing: 'down' }
      expect(store.placePlayer('p1', at)).toBe(true)
      const arrived = store.revision
      expect(store.placePlayer('p1', { ...at, tileX: 2, facing: 'right' })).toBe(false)
      expect(store.revision).toBe(arrived)
      expect(store.players.p1).toMatchObject({ tileX: 2, tileY: 2, facing: 'right', mapId: 'home' })
      // Another map is something that happened.
      expect(store.placePlayer('p1', { ...at, mapId: 'cave' })).toBe(true)
      expect(store.revision).not.toBe(arrived)
      expect(store.players.p1).toMatchObject({ ...at, mapId: 'cave' })
    })

    await it('never repeats a revision across stores, so a restart is seen', async () => {
      const a = new GameSaveStateComponent(initialSaveRecord(FLAGS))
      const b = new GameSaveStateComponent(initialSaveRecord(FLAGS))
      expect(a.revision).not.toBe(b.revision)
    })

    await it('is raised by a FLAG_SET write and not by an equal one', async () => {
      const events = new EventEmitter<EngineEventMap>()
      const scene = new Scene()
      new FlagSystem(events, FLAGS).onInitialize(scene.world, scene)
      const store = SessionState.get(scene, GameSaveStateComponent) as GameSaveStateComponent
      const start = store.revision
      events.emit(EngineEvent.FLAG_SET, { flag: 'door-open', value: true })
      const written = store.revision
      expect(written).not.toBe(start)
      events.emit(EngineEvent.FLAG_SET, { flag: 'door-open', value: true })
      expect(store.revision).toBe(written)
    })
  })
}
