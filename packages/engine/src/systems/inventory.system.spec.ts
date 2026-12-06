import { describe, expect, it } from '@gjsify/unit'
import { EventEmitter, Logger, Scene } from 'excalibur'
import { GameSaveStateComponent, initialSaveRecord } from '../components/game-save-state.component.ts'
import type { ItemDefinition } from '../types/data/items.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { InventorySystem } from './inventory.system.ts'

const ITEMS: ItemDefinition[] = [
  { id: 'potion', name: 'Potion', kind: 'thing', stack: 3 },
  { id: 'key', name: 'Key', kind: 'key' },
]

function rig() {
  const events = new EventEmitter<EngineEventMap>()
  const scene = new Scene()
  const store = new GameSaveStateComponent(initialSaveRecord([]))
  SessionState.set(scene, store)
  const system = new InventorySystem(events, ITEMS, 'ana')
  system.onInitialize(scene.world, scene)
  const changes: string[] = []
  events.on(EngineEvent.INVENTORY_CHANGED, (p) =>
    changes.push(`${p.playerId}:${p.itemId}${p.qty > 0 ? '+' : ''}${p.qty}=${p.total}`),
  )
  const gold: string[] = []
  events.on(EngineEvent.GOLD_CHANGED, (p) => gold.push(`${p.playerId}:${p.amount}=${p.total}`))
  const pick = (itemId: string, qty: number, playerId?: string) =>
    events.emit(EngineEvent.ITEM_PICKED_UP, { itemId, qty, playerId })
  const take = (itemId: string, qty: number, playerId?: string) =>
    events.emit(EngineEvent.ITEM_TAKEN, { itemId, qty, playerId })
  const pay = (amount: number, playerId?: string) =>
    events.emit(EngineEvent.GOLD_CHANGE_REQUESTED, { amount, playerId })
  return { store, changes, gold, pick, take, pay }
}

export default async () => {
  await describe('InventorySystem', async () => {
    await it('files a grant under the acting player, the local one by default', async () => {
      const { store, changes, pick } = rig()
      pick('potion', 2)
      pick('key', 1, 'bo')
      expect(store.record.players.ana.bag).toStrictEqual({ potion: 2 })
      expect(store.record.players.bo.bag).toStrictEqual({ key: 1 })
      expect(changes).toStrictEqual(['ana:potion+2=2', 'bo:key+1=1'])
    })

    await it('keeps two bags for two players in one world', async () => {
      const { store, pick, take } = rig()
      pick('potion', 2, 'ana')
      pick('potion', 1, 'bo')
      take('potion', 1, 'bo')
      expect(store.record.players.ana.bag).toStrictEqual({ potion: 2 })
      expect(store.record.players.bo.bag).toStrictEqual({})
    })

    await it('clamps a stack and reports what actually moved', async () => {
      const { store, changes, pick } = rig()
      pick('potion', 2)
      pick('potion', 5)
      pick('potion', 1)
      expect(store.record.players.ana.bag.potion).toBe(3)
      expect(changes).toStrictEqual(['ana:potion+2=2', 'ana:potion+1=3'])
    })

    await it('refuses an undeclared id and logs it once', async () => {
      const lines: string[] = []
      const logger = Logger.getInstance()
      const warn = logger.warn
      logger.warn = (...args: unknown[]) => void lines.push(args.map(String).join(' '))
      try {
        const { store, changes, pick } = rig()
        pick('ghost', 1)
        pick('ghost', 1)
        expect(store.record.players.ana?.bag ?? {}).toStrictEqual({})
        expect(changes.length).toBe(0)
        expect(lines.filter((l) => l.includes('"ghost"')).length).toBe(1)
      } finally {
        logger.warn = warn
      }
    })

    await it('clamps a take at zero and drops an emptied entry', async () => {
      const { store, changes, pick, take } = rig()
      pick('potion', 2)
      take('potion', 5)
      take('potion', 1)
      expect(store.record.players.ana.bag).toStrictEqual({})
      expect(changes).toStrictEqual(['ana:potion+2=2', 'ana:potion-2=0'])
    })

    await it('never lets gold go negative', async () => {
      const { store, gold, pay } = rig()
      pay(5)
      pay(-8)
      pay(-1)
      expect(store.record.players.ana.gold).toBe(0)
      expect(gold).toStrictEqual(['ana:5=5', 'ana:-5=0'])
    })

    await it('raises the revision on a bag write and not on one that changes nothing', async () => {
      const { store, pick, take } = rig()
      const r0 = store.revision
      pick('potion', 1)
      const r1 = store.revision
      expect(r1 > r0).toBe(true)
      take('key', 1)
      pick('potion', 0)
      expect(store.revision).toBe(r1)
    })
  })
}
