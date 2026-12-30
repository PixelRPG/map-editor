import { describe, expect, it } from '@gjsify/unit'
import { Entity, EventEmitter, Logger, Scene } from 'excalibur'
import { GameSaveStateComponent, initialSaveRecord } from '../components/game-save-state.component.ts'
import { WornGearComponent } from '../components/worn-gear.component.ts'
import { EquippedHandComponent } from '../components/equipped-hand.component.ts'
import { PlayerComponent } from '../components/player-actor.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { StatsComponent } from '../components/stats.component.ts'
import { StatsRuntimeComponent } from '../components/stats-runtime.component.ts'
import { emptyPlayerRecord } from '../format/save-record.ts'
import { buildStatsComponent } from '../entity/specs/stats.ts'
import type { ItemDefinition } from '../types/data/items.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { EquipmentSystem } from './equipment.system.ts'
import { InventorySystem } from './inventory.system.ts'
import { StatsSystem } from './stats.system.ts'

const ITEMS: ItemDefinition[] = [
  { id: 'sword', name: 'Sword', kind: 'gear', slot: 'hand', modifiers: { attack: 1 } },
  { id: 'axe', name: 'Axe', kind: 'gear', slot: 'hand', modifiers: { attack: 2 }, swing: 'long' },
  { id: 'dagger', name: 'Dagger', kind: 'gear', slot: 'hand', swing: 'quick' },
  { id: 'tunic', name: 'Tunic', kind: 'gear', slot: 'body', modifiers: { defense: 1, maxHp: 1 } },
  { id: 'coat', name: 'Coat', kind: 'gear', slot: 'body', modifiers: { defense: 2 } },
  { id: 'rock', name: 'Rock', kind: 'thing', slot: 'hand', modifiers: { attack: 9 } },
  { id: 'plain', name: 'Plain', kind: 'gear' },
]

function rig() {
  const events = new EventEmitter<EngineEventMap>()
  const scene = new Scene()
  const store = new GameSaveStateComponent(initialSaveRecord([]))
  SessionState.set(scene, store)
  SessionState.set(scene, new RuntimeModeComponent())
  const hero = new Entity()
  hero.addComponent(new PlayerComponent('ana'))
  hero.addComponent(buildStatsComponent({ type: 'stats', maxHp: 3, hp: 2, attack: 1 }))
  scene.world.add(hero)
  const inventory = new InventorySystem(events, ITEMS, 'ana')
  const equipment = new EquipmentSystem(events, ITEMS, 'ana')
  const stats = new StatsSystem(events, ITEMS, 'ana')
  for (const system of [inventory, equipment, stats]) system.onInitialize(scene.world, scene)
  stats.onUpdate(16)
  const changes: string[] = []
  events.on(EngineEvent.EQUIPMENT_CHANGED, (p) =>
    changes.push(`${p.playerId}:${p.slot}=${p.itemId}${p.auto ? ' auto' : ''}`),
  )
  const moves: string[] = []
  events.on(EngineEvent.INVENTORY_CHANGED, (p) => moves.push(`${p.itemId}${p.qty}`))
  return {
    store,
    changes,
    moves,
    held: () => store.record.players.ana?.equipped ?? {},
    bag: () => store.record.players.ana?.bag ?? {},
    pick: (itemId: string, playerId?: string) => events.emit(EngineEvent.ITEM_PICKED_UP, { itemId, qty: 1, playerId }),
    take: (itemId: string) => events.emit(EngineEvent.ITEM_TAKEN, { itemId, qty: 1 }),
    equip: (itemId: string, playerId?: string) => events.emit(EngineEvent.EQUIP_REQUESTED, { itemId, playerId }),
    unequip: (slot: 'hand' | 'body' | 'charm') => events.emit(EngineEvent.UNEQUIP_REQUESTED, { slot }),
    hand: () => hero.get(EquippedHandComponent),
    live: () => hero.get(StatsRuntimeComponent),
    stats: () => hero.get(StatsComponent)!,
  }
}

async function quietly<T>(run: () => T): Promise<T> {
  const logger = Logger.getInstance()
  const warn = logger.warn
  logger.warn = () => {}
  try {
    return run()
  } finally {
    logger.warn = warn
  }
}

export default async () => {
  await describe('EquipmentSystem', async () => {
    await it('the first gear picked up into an empty slot equips itself once; the second waits in the bag', async () => {
      const { held, bag, changes, pick } = rig()
      pick('sword')
      pick('axe')
      expect(held()).toStrictEqual({ hand: 'sword' })
      expect(bag()).toStrictEqual({ sword: 1, axe: 1 })
      expect(changes).toStrictEqual(['ana:hand=sword auto'])
    })

    await it('equip moves no quantity, and a swap leaves both items in the bag', async () => {
      const { held, bag, moves, pick, equip } = rig()
      pick('sword')
      pick('axe')
      const before = moves.length
      equip('axe')
      expect(held()).toStrictEqual({ hand: 'axe' })
      expect(bag()).toStrictEqual({ sword: 1, axe: 1 })
      expect(moves.length).toBe(before)
    })

    await it('refuses an item the bag does not hold, one without a slot and one that is not gear', async () => {
      const { held, changes, pick, equip } = rig()
      await quietly(() => {
        equip('sword')
        pick('plain')
        pick('rock')
        equip('plain')
        equip('rock')
        equip('ghost')
      })
      expect(held()).toStrictEqual({})
      expect(changes.length).toBe(0)
    })

    await it('a body item never goes in the hand', async () => {
      const { held, pick, equip } = rig()
      pick('tunic')
      equip('tunic')
      expect(held()).toStrictEqual({ body: 'tunic' })
    })

    await it('refuses an unknown player', async () => {
      const { changes, equip } = rig()
      await quietly(() => equip('sword', 'ghost'))
      expect(changes.length).toBe(0)
    })

    await it('unequip empties the slot and the item stays in the bag', async () => {
      const { held, bag, changes, pick, unequip } = rig()
      pick('sword')
      unequip('hand')
      expect(held()).toStrictEqual({})
      expect(bag()).toStrictEqual({ sword: 1 })
      expect(changes).toStrictEqual(['ana:hand=sword auto', 'ana:hand=null'])
    })

    await it('taking the last equipped item out of the bag empties the slot', async () => {
      const { held, take, pick } = rig()
      pick('sword')
      take('sword')
      expect(held()).toStrictEqual({})
    })

    await it('two gear in two slots add up; two in one slot do not', async () => {
      const { live, stats, pick, equip } = rig()
      pick('sword')
      expect(stats().attack).toBe(2)
      pick('tunic')
      expect(stats().attack).toBe(2)
      expect(stats().defense).toBe(1)
      expect(live()?.maxHp).toBe(4)
      pick('axe')
      equip('axe')
      expect(stats().attack).toBe(3)
    })

    await it('a maxHp rise lifts the maximum and never refills hp', async () => {
      const { live, pick, take } = rig()
      expect(live()?.hp).toBe(2)
      pick('tunic')
      expect(live()?.maxHp).toBe(4)
      expect(live()?.hp).toBe(2)
      take('tunic')
      expect(live()?.maxHp).toBe(3)
    })

    await it('the hand component follows the slot: equip adds, swap replaces, unequip removes', async () => {
      const { hand, pick, equip, unequip } = rig()
      expect(hand()).toBeUndefined()
      pick('sword')
      expect(hand()?.itemId).toBe('sword')
      expect(hand()?.reachTiles).toBe(1)
      expect(hand()?.swingMs).toBe(250)
      expect(hand()?.knockbackTiles).toBe(0.5)
      pick('axe')
      equip('axe')
      expect([hand()?.itemId, hand()?.reachTiles, hand()?.swingMs, hand()?.knockbackTiles]).toStrictEqual([
        'axe',
        2,
        400,
        0.6,
      ])
      unequip('hand')
      expect(hand()).toBeUndefined()
    })

    await it('the last copy leaving the bag removes the component with the slot; a body item adds none', async () => {
      const { hand, pick, take, equip } = rig()
      pick('dagger')
      expect(hand()?.swingMs).toBe(150)
      take('dagger')
      expect(hand()).toBeUndefined()
      pick('tunic')
      equip('tunic')
      expect(hand()).toBeUndefined()
    })

    await it('a record loaded with a filled hand has the component after the first frame', async () => {
      const events = new EventEmitter<EngineEventMap>()
      const scene = new Scene()
      const record = initialSaveRecord([])
      record.players.ana = {
        mapId: null,
        tileX: null,
        tileY: null,
        facing: null,
        bag: { axe: 1 },
        gold: 0,
        equipped: { hand: 'axe' },
        components: {},
        wentOff: [],
      }
      SessionState.set(scene, new GameSaveStateComponent(record))
      const hero = new Entity()
      hero.addComponent(new PlayerComponent('ana'))
      scene.world.add(hero)
      const inventory = new InventorySystem(events, ITEMS, 'ana')
      const equipment = new EquipmentSystem(events, ITEMS, 'ana')
      for (const system of [inventory, equipment]) system.onInitialize(scene.world, scene)
      expect(hero.get(EquippedHandComponent)).toBeUndefined()
      inventory.onUpdate(16)
      equipment.onUpdate(16)
      expect(hero.get(EquippedHandComponent)?.reachTiles).toBe(2)
    })

    await it('puts on the hero what each slot names, as far as it is in the bag and belongs there', async () => {
      const scene = new Scene()
      const events = new EventEmitter<EngineEventMap>()
      const hat: ItemDefinition = { id: 'hat', name: 'Hat', kind: 'gear', slot: 'head' }
      const cloak: ItemDefinition = { id: 'cloak', name: 'Cloak', kind: 'gear', slot: 'body' }
      const record = initialSaveRecord([])
      record.players.ana = {
        ...emptyPlayerRecord(),
        bag: { hat: 1, cloak: 1 },
        equipped: { head: 'hat', charm: 'cloak' },
      }
      SessionState.set(scene, new GameSaveStateComponent(record))
      const hero = new Entity()
      hero.addComponent(new PlayerComponent('ana'))
      scene.world.add(hero)
      const equipment = new EquipmentSystem(events, [hat, cloak], 'ana')
      equipment.onInitialize(scene.world, scene)
      equipment.onUpdate(16)
      const worn = () => hero.get(WornGearComponent)?.itemIds
      expect(worn()).toStrictEqual({ head: 'hat' })
      events.emit(EngineEvent.EQUIP_REQUESTED, { itemId: 'cloak' })
      expect(worn()).toStrictEqual({ head: 'hat', body: 'cloak' })
      // The record can be behind the bag for a moment, as with a hat somebody else was given.
      SessionState.get(scene, GameSaveStateComponent)?.commit(({ players }) => {
        delete players.ana.bag.hat
      })
      events.emit(EngineEvent.EQUIPMENT_CHANGED, { playerId: 'ana', slot: 'body', itemId: 'cloak' })
      expect(worn()).toStrictEqual({ body: 'cloak' })
      events.emit(EngineEvent.UNEQUIP_REQUESTED, { slot: 'head' })
      events.emit(EngineEvent.UNEQUIP_REQUESTED, { slot: 'body' })
      expect(worn()).toBeUndefined()
    })
  })
}
