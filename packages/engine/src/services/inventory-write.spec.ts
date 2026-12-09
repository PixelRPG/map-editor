import { describe, expect, it } from '@gjsify/unit'
import { Entity, EventEmitter, Logger, Scene } from 'excalibur'
import { GameSaveStateComponent, initialSaveRecord } from '../components/game-save-state.component.ts'
import { InventoryComponent } from '../components/inventory.component.ts'
import { PlayerComponent } from '../components/player-actor.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { EquipmentSystem } from '../systems/equipment.system.ts'
import { InventorySystem } from '../systems/inventory.system.ts'
import type { ItemDefinition } from '../types/data/items.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { writeBagItem, writeEquipped, writeGold } from './inventory-write.ts'

const ITEMS: ItemDefinition[] = [
  { id: 'potion', name: 'Potion', kind: 'thing', stack: 5 },
  { id: 'sword', name: 'Sword', kind: 'gear', slot: 'hand' },
  { id: 'tunic', name: 'Tunic', kind: 'gear', slot: 'body' },
]

function rig(runtime = true) {
  const events = new EventEmitter<EngineEventMap>()
  const scene = new Scene()
  const store = new GameSaveStateComponent(initialSaveRecord([]))
  SessionState.set(scene, store)
  if (runtime) SessionState.set(scene, new RuntimeModeComponent())
  const hero = new Entity()
  hero.addComponent(new PlayerComponent())
  hero.addComponent(new InventoryComponent('ana'))
  scene.world.add(hero)
  for (const system of [new InventorySystem(events, ITEMS, 'ana'), new EquipmentSystem(events, ITEMS, 'ana')]) {
    system.onInitialize(scene.world, scene)
  }
  store.playerRecord('ana')
  const log: string[] = []
  events.on(EngineEvent.INVENTORY_CHANGED, (p) => log.push(`bag:${p.itemId}${p.qty > 0 ? '+' : ''}${p.qty}=${p.total}`))
  events.on(EngineEvent.GOLD_CHANGED, (p) => log.push(`gold:${p.amount}=${p.total}`))
  events.on(EngineEvent.EQUIPMENT_CHANGED, (p) => log.push(`wear:${p.slot}=${p.itemId}`))
  const me = () => store.record.players.ana
  return {
    log,
    me,
    bag: (id: string, qty: number, who = 'ana') => writeBagItem(events, scene, ITEMS, who, id, qty),
    gold: (n: number, who = 'ana') => writeGold(events, scene, who, n),
    wear: (slot: 'hand' | 'body' | 'charm', id: string | null, who = 'ana') =>
      writeEquipped(events, scene, ITEMS, who, slot, id),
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
  await describe('inventory-write — the Game memory panel’s bag, purse and gear', async () => {
    await it('sets a quantity up and down through the events the actions emit', async () => {
      const { bag, me, log } = rig()
      expect(bag('potion', 3)).toBe(true)
      expect(me().bag).toStrictEqual({ potion: 3 })
      expect(bag('potion', 1)).toBe(true)
      expect(me().bag).toStrictEqual({ potion: 1 })
      expect(bag('potion', 0)).toBe(true)
      expect(me().bag).toStrictEqual({})
      expect(log).toStrictEqual(['bag:potion+3=3', 'bag:potion-2=1', 'bag:potion-1=0'])
    })

    await it('says nothing when the value is already there', async () => {
      const { bag, gold, log } = rig()
      expect(bag('potion', 0)).toBe(true)
      expect(gold(0)).toBe(true)
      expect(log.length).toBe(0)
    })

    await it('sets the purse', async () => {
      const { gold, me, log } = rig()
      expect(gold(40)).toBe(true)
      expect(gold(15)).toBe(true)
      expect(me().gold).toBe(15)
      expect(log).toStrictEqual(['gold:40=40', 'gold:-25=15'])
    })

    await it('equips gear the bag holds, and empties the slot again', async () => {
      const { bag, wear, me, log } = rig()
      bag('sword', 1)
      // The first gear into an empty slot equips itself; the writes below start from there.
      expect(me().equipped).toStrictEqual({ hand: 'sword' })
      expect(wear('hand', null)).toBe(true)
      expect(me().equipped).toStrictEqual({})
      log.length = 0
      expect(wear('hand', 'sword')).toBe(true)
      expect(me().equipped).toStrictEqual({ hand: 'sword' })
      expect(wear('hand', null)).toBe(true)
      expect(log).toStrictEqual(['wear:hand=sword', 'wear:hand=null'])
    })

    await it('refuses everything outside a run', async () => {
      const { bag, gold, wear, me, log } = rig(false)
      expect([bag('potion', 1), gold(5), wear('hand', null)]).toStrictEqual([false, false, false])
      expect(me().bag).toStrictEqual({})
      expect(me().gold).toBe(0)
      expect(log.length).toBe(0)
    })

    await it('refuses an unknown player', async () => {
      const { bag, gold, wear, log } = rig()
      expect([bag('potion', 1, 'ghost'), gold(5, 'ghost'), wear('hand', null, 'ghost')]).toStrictEqual([
        false,
        false,
        false,
      ])
      expect(log.length).toBe(0)
    })

    await it('refuses an undeclared item', async () => {
      const { bag, wear, me } = rig()
      expect(bag('ghost', 1)).toBe(false)
      expect(wear('hand', 'ghost')).toBe(false)
      expect(me().bag).toStrictEqual({})
    })

    await it('refuses a negative or fractional value', async () => {
      const { bag, gold, me } = rig()
      expect([bag('potion', -1), bag('potion', 1.5), gold(-1), gold(0.5)]).toStrictEqual([false, false, false, false])
      expect(me().bag).toStrictEqual({})
      expect(me().gold).toBe(0)
    })

    await it('refuses to equip an item the bag does not hold, or into a slot it does not fit', async () => {
      const { bag, wear, me, log } = rig()
      expect(wear('hand', 'sword')).toBe(false)
      bag('sword', 1)
      bag('tunic', 1)
      log.length = 0
      await quietly(() => {
        expect(wear('body', 'sword')).toBe(false)
        expect(wear('hand', 'tunic')).toBe(false)
        expect(wear('hand', 'potion')).toBe(false)
      })
      expect(me().equipped).toStrictEqual({ hand: 'sword', body: 'tunic' })
      expect(log.length).toBe(0)
    })

    await it('lets a stack clamp at its limit, as the action would', async () => {
      const { bag, me } = rig()
      bag('potion', 9)
      expect(me().bag).toStrictEqual({ potion: 5 })
    })
  })
}
