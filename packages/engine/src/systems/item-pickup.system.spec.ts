import { describe, expect, it } from '@gjsify/unit'
import { Entity, EventEmitter, Scene } from 'excalibur'
import {
  GameSaveStateComponent,
  initialSaveRecord,
  ItemComponent,
  PlacementIdComponent,
  RuntimeModeComponent,
} from '../components/index.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { EntityDefinition, ItemDefinition } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { InventorySystem } from './inventory.system.ts'
import { PresenceSystem } from './presence.system.ts'
import { ItemPickupSystem } from './item-pickup.system.ts'
import { ObjectSpawnSystem } from './object-spawn.system.ts'

const ITEMS: ItemDefinition[] = [{ id: 'key', name: 'Key', kind: 'key' }]

const def: EntityDefinition = {
  id: 'spot',
  name: 'Spot',
  components: [{ type: 'trigger', on: 'walk-onto', once: true }],
  editorData: { template: 'trigger' },
}
const mapResource = {
  mapData: {
    tileWidth: 16,
    tileHeight: 16,
    rows: 8,
    columns: 8,
    layers: [{ id: 'l1', name: 'L', visible: true, sprites: [] }],
    objectPlacements: [{ id: 'pickup-1', layerId: 'l1', tileX: 1, tileY: 1, inline: def }],
  },
  getSpriteSetResource: () => undefined,
  getTileMapForPlane: () => undefined,
} as unknown as MapResource

function rig(itemId = 'key', pickupSound?: string) {
  const events = new EventEmitter<EngineEventMap>()
  const scene = new Scene()
  const store = new GameSaveStateComponent(initialSaveRecord([]))
  SessionState.set(scene, store)
  new InventorySystem(events, ITEMS, 'ana').onInitialize(scene.world, scene)
  new PresenceSystem({ events, mapResource, entityLibrary: [], localPlayerId: 'ana' }).onInitialize(scene.world, scene)
  new ItemPickupSystem(events, ITEMS).onInitialize(scene.world, scene)
  const pickup = new Entity()
  pickup.addComponent(new ItemComponent(itemId, 1, pickupSound))
  pickup.addComponent(new PlacementIdComponent('pickup-1'))
  scene.world.add(pickup)
  const fire = () => events.emit(EngineEvent.TRIGGER_FIRED, { entityId: pickup.id, by: 'walk-onto' })
  const heard: string[] = []
  events.on(EngineEvent.ITEM_PICKED_UP, ({ itemId: id }) => heard.push(`picked:${id}`))
  events.on(EngineEvent.ITEM_MISSING, ({ itemId: id }) => heard.push(`missing:${id}`))
  events.on(EngineEvent.PLAY_SFX_REQUESTED, ({ sound }) => heard.push(`sound:${sound}`))
  return { store, fire, heard }
}

export default async () => {
  await describe('a thing taken stays taken', async () => {
    const domAvailable = typeof document !== 'undefined'

    await it('writes the consumed placement into world.removedThings and raises the revision', async () => {
      const { store, fire } = rig()
      const r0 = store.revision
      fire()
      expect(store.record.world.removedThings).toStrictEqual(['pickup-1'])
      expect(store.revision > r0).toBe(true)
    })

    await it('does not grant twice when the trigger fires again for a removed placement', async () => {
      const { store, fire } = rig()
      fire()
      const r1 = store.revision
      fire()
      expect(store.record.players.ana.bag).toStrictEqual({ key: 1 })
      expect(store.record.world.removedThings).toStrictEqual(['pickup-1'])
      expect(store.revision).toBe(r1)
    })

    const build = (store: GameSaveStateComponent, running = true) => {
      const scene = new Scene()
      SessionState.set(scene, store)
      if (running) SessionState.set(scene, new RuntimeModeComponent())
      new ObjectSpawnSystem(mapResource).onInitialize(scene.world, scene)
      return scene.actors.some((a) => a.name.endsWith(':pickup-1'))
    }

    await it('is gone after a map change and back after a new game', async () => {
      if (!domAvailable) return
      const { store, fire } = rig()
      expect(build(new GameSaveStateComponent(initialSaveRecord([])))).toBe(true)
      fire()
      // A map change carries the record into the next scene.
      expect(build(new GameSaveStateComponent(store.record))).toBe(false)
      // The editor shows the map, not what a run has left of it.
      expect(build(new GameSaveStateComponent(store.record), false)).toBe(true)
      // What Engine.newGame() does.
      expect(build(new GameSaveStateComponent(initialSaveRecord([])))).toBe(true)
    })
  })

  await describe('a pickup with no item of the project', async () => {
    for (const itemId of ['', 'gone']) {
      await it(`goes away, gives nothing and says so for "${itemId}"`, async () => {
        const { store, fire, heard } = rig(itemId, 'chime')
        fire()
        expect(store.record.players.ana?.bag ?? {}).toStrictEqual({})
        expect(store.record.world.removedThings).toStrictEqual(['pickup-1'])
        expect(heard).toStrictEqual([`missing:${itemId}`, 'sound:chime'])
      })
    }
  })
}
