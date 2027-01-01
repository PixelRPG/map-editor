import { describe, expect, it } from '@gjsify/unit'
import { Entity, EventEmitter, Scene } from 'excalibur'

import { GameSaveStateComponent, initialSaveRecord } from '../components/game-save-state.component.ts'
import { InnComponent } from '../components/inn.component.ts'
import { PlayerComponent } from '../components/player-actor.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { HudStateComponent } from '../components/hud-state.component.ts'
import { ShopComponent, type ShopStockEntry } from '../components/shop.component.ts'
import { StatsRuntimeComponent } from '../components/stats-runtime.component.ts'
import { buildStatsComponent } from '../entity/specs/stats.ts'
import { canSell, resolveStock, sellOffers, sellPrice } from '../services/shop-menu.ts'
import type { ItemDefinition } from '../types/data/items.ts'
import type { LocalizedText } from '../types/data/LocalizedText.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { heard, heardAsk } from '../utils/heard.fixture.ts'
import { EconomySystem, GOLD_SLOT } from './economy.system.ts'
import { EventActionSystem } from './event-action.system.ts'
import { InventorySystem } from './inventory.system.ts'
import { StatsSystem } from './stats.system.ts'

const herb = (n: number, price?: number): ItemDefinition => ({
  id: `herb-${n}`,
  name: { en: `Herb ${n}`, de: `Kraut ${n}` },
  kind: 'thing',
  ...(price !== undefined ? { price } : {}),
})
const KEY: ItemDefinition = { id: 'key', name: 'Key', kind: 'key', price: 40 }

interface RigOptions {
  items: ItemDefinition[]
  stock?: ShopStockEntry[]
  /** What the shopkeeper or the innkeeper says first. */
  line?: LocalizedText
  inn?: { price: number }
  gold?: number
  bag?: Record<string, number>
  hp?: number
}

function rig(o: RigOptions) {
  const events = new EventEmitter<EngineEventMap>()
  const scene = new Scene()
  SessionState.set(scene, new GameSaveStateComponent(initialSaveRecord([])))
  SessionState.set(scene, new RuntimeModeComponent())
  const hero = new Entity()
  hero.addComponent(new PlayerComponent('ana'))
  hero.addComponent(buildStatsComponent({ type: 'stats', maxHp: 5, hp: o.hp ?? 5 }))
  scene.world.add(hero)
  const counter = new Entity()
  if (o.stock) counter.addComponent(new ShopComponent(o.stock, o.line))
  if (o.inn) counter.addComponent(new InnComponent(o.inn.price, o.line))
  scene.world.add(counter)

  new InventorySystem(events, o.items, 'ana').onInitialize(scene.world, scene)
  new StatsSystem(events, [], 'ana').onInitialize(scene.world, scene)
  const runner = new EventActionSystem(events, undefined, undefined, 'ana', o.items)
  runner.onInitialize(scene.world, scene)
  const economy = new EconomySystem(events, o.items, 'ana')
  economy.onInitialize(scene.world, scene)

  const texts: string[] = []
  const asks: { prompt: string; options: { id: string; label: string }[]; cancelId?: string }[] = []
  const golds: number[] = []
  events.on(EngineEvent.SHOW_TEXT_REQUESTED, (p) => {
    texts.push(heard(p.text))
    events.emit(EngineEvent.DIALOGUE_CLOSED, {})
  })
  events.on(EngineEvent.ASK_REQUESTED, (p) => asks.push(heardAsk(p)))
  events.on(EngineEvent.GOLD_CHANGED, (p) => golds.push(p.amount))
  if (o.gold) events.emit(EngineEvent.GOLD_CHANGE_REQUESTED, { amount: o.gold, playerId: 'ana' })
  for (const [itemId, qty] of Object.entries(o.bag ?? {}))
    events.emit(EngineEvent.ITEM_PICKED_UP, { itemId, qty, playerId: 'ana' })
  golds.length = 0

  const store = SessionState.get(scene, GameSaveStateComponent)!
  return {
    scene,
    economy,
    shownGold: () => SessionState.get(scene, HudStateComponent)?.values.get(GOLD_SLOT),
    events,
    texts,
    asks,
    golds,
    store,
    hp: () => hero.get(StatsRuntimeComponent)?.hp ?? -1,
    press: () => {
      events.emit(EngineEvent.TRIGGER_FIRED, { entityId: counter.id, by: 'action-button' })
      runner.onUpdate(16)
    },
    answer: (optionId: string) => {
      events.emit(EngineEvent.ASK_ANSWERED, { optionId })
      runner.onUpdate(16)
    },
    mine: () => store.record.players.ana,
  }
}

const labels = (r: ReturnType<typeof rig>, i = r.asks.length - 1) => r.asks[i].options.map((o) => o.label)

export default async () => {
  await describe('economy — shop list', async () => {
    await it('says so when there is nothing to sell or buy', async () => {
      const r = rig({ items: [herb(1)], stock: [] })
      r.press()
      expect(r.asks.length).toBe(0)
      expect(r.texts).toStrictEqual(['Nothing is for sale today.'])
    })

    await it('lists one item with a way out and shows the purse', async () => {
      const r = rig({ items: [herb(1, 3)], stock: [{ itemId: 'herb-1' }], gold: 12 })
      r.press()
      expect(r.asks[0].prompt).toBe('Welcome! You have 12 coins.')
      expect(labels(r)).toStrictEqual(['Herb 1 – 3 coins', 'Close'])
      expect(r.asks[0].cancelId).toBe('shop-buy-close-0')
    })

    await it('says the words of its own first, and "Welcome!" where they were emptied again', async () => {
      const greeted = (line: LocalizedText, over: Partial<RigOptions> = {}) => {
        const r = rig({ items: [herb(1, 3)], stock: [{ itemId: 'herb-1' }], gold: 1, line, ...over })
        r.press()
        return [...r.asks.map(({ prompt }) => prompt), ...r.texts]
      }
      const hurry = { en: 'Hurry up!', de: 'Beeil dich!' }
      expect(greeted(hurry)).toStrictEqual(['Hurry up! You have 1 coin.'])
      expect(greeted({ en: '', de: '' })).toStrictEqual(['Welcome! You have 1 coin.'])
      expect(greeted(hurry, { stock: [] })).toStrictEqual(['Hurry up! Nothing is for sale today.'])
      const inn = { stock: undefined, inn: { price: 1 } }
      expect(greeted(hurry, inn)).toStrictEqual(['Hurry up! Rest here for 1 coin? You have 1 coin.'])
      expect(greeted('', inn)).toStrictEqual(['Welcome! Rest here for 1 coin? You have 1 coin.'])
    })

    await it('pages five items: three and More…, then the rest', async () => {
      const items = [1, 2, 3, 4, 5].map((n) => herb(n, n))
      const r = rig({ items, stock: items.map((i) => ({ itemId: i.id })), gold: 9 })
      r.press()
      expect(labels(r)).toStrictEqual(['Herb 1 – 1 coin', 'Herb 2 – 2 coins', 'Herb 3 – 3 coins', 'More…'])
      r.answer('shop-buy-more-0')
      expect(labels(r)).toStrictEqual(['Herb 4 – 4 coins', 'Herb 5 – 5 coins', 'Close'])
    })
  })

  await describe('economy — buying', async () => {
    await it('buys with exactly enough gold: bag and purse both move', async () => {
      const r = rig({ items: [herb(1, 5)], stock: [{ itemId: 'herb-1' }], gold: 5 })
      r.press()
      r.answer('shop-buy-herb-1')
      expect(r.mine().gold).toBe(0)
      expect(r.mine().bag).toStrictEqual({ 'herb-1': 1 })
      expect(r.golds).toStrictEqual([-5])
      expect(r.texts).toStrictEqual(['You bought Herb 1.'])
    })

    await it('refuses one gold short and says so', async () => {
      const r = rig({ items: [herb(1, 5)], stock: [{ itemId: 'herb-1' }], gold: 4 })
      r.press()
      r.answer('shop-buy-herb-1')
      expect(r.mine().gold).toBe(4)
      expect(r.mine().bag).toStrictEqual({})
      expect(r.texts).toStrictEqual(["You don't have enough coins."])
    })

    await it('a stock price beats the item price; no price at all is skipped', async () => {
      const items = [herb(1, 5), herb(2)]
      const stock = [{ itemId: 'herb-1', price: 2 }, { itemId: 'herb-2' }, { itemId: 'ghost', price: 1 }]
      const { offers, skipped } = resolveStock(stock, items)
      expect(offers.map((o) => `${o.item.id}:${o.price}`)).toStrictEqual(['herb-1:2'])
      expect(skipped).toStrictEqual(['herb-2', 'ghost'])
      const r = rig({ items, stock, gold: 2 })
      r.press()
      expect(labels(r)).toStrictEqual(['Herb 1 – 2 coins', 'Close'])
    })
  })

  await describe('economy — selling', async () => {
    await it('sells none of an item that was deleted in the run, and takes the one somebody has', async () => {
      const items = [{ ...herb(1, 5), isGone: true }]
      expect(resolveStock([{ itemId: 'herb-1' }], items)).toStrictEqual({ offers: [], skipped: ['herb-1'] })
      expect(sellOffers(items, { 'herb-1': 1 }).map(({ price }) => price)).toStrictEqual([2])
    })

    await it('a key never appears in a sell list, anything else sells at half, rounded down', async () => {
      expect(canSell(KEY)).toBe(false)
      expect(canSell(herb(1))).toBe(true)
      expect(sellPrice({ price: 5 })).toBe(2)
      const offers = sellOffers([KEY, herb(1, 5), herb(2)], { key: 1, 'herb-1': 2, 'herb-2': 1 })
      expect(offers.map((o) => `${o.item.id}:${o.qty}:${o.price}`)).toStrictEqual(['herb-1:2:2'])
    })

    await it('sells one: the bag gives it up and the purse gets the money', async () => {
      const r = rig({ items: [KEY, herb(1, 5)], stock: [], bag: { key: 1, 'herb-1': 1 } })
      r.press()
      expect(labels(r)).toStrictEqual(['Herb 1 – 2 coins', 'Close'])
      r.answer('shop-sell-herb-1')
      expect(r.mine().bag).toStrictEqual({ key: 1 })
      expect(r.mine().gold).toBe(2)
    })
  })

  await describe('economy — inn', async () => {
    await it('a rest heals fully and charges once', async () => {
      const r = rig({ items: [], inn: { price: 3 }, gold: 10, hp: 1 })
      r.press()
      r.answer('inn-rest')
      expect(r.hp()).toBe(5)
      expect(r.mine().gold).toBe(7)
      expect(r.golds).toStrictEqual([-3])
    })

    await it('refuses when short and changes nothing', async () => {
      const r = rig({ items: [], inn: { price: 3 }, gold: 2, hp: 1 })
      r.press()
      r.answer('inn-rest')
      expect(r.hp()).toBeLessThan(5)
      expect(r.mine().gold).toBe(2)
      expect(r.texts).toStrictEqual(["You don't have enough coins."])
    })
  })

  await describe('economy — the gold slot', async () => {
    await it('follows the local purse, from nothing on', async () => {
      const r = rig({ items: [herb(1, 3)], stock: [{ itemId: 'herb-1' }] })
      expect(r.shownGold()).toBe(0)
      r.events.emit(EngineEvent.GOLD_CHANGE_REQUESTED, { amount: 12, playerId: 'ana' })
      expect(r.shownGold()).toBe(12)
      r.press()
      r.answer('shop-buy-herb-1')
      expect(r.shownGold()).toBe(9)
      r.events.emit(EngineEvent.GOLD_CHANGE_REQUESTED, { amount: 5, playerId: 'bo' })
      expect(r.shownGold()).toBe(9)
    })

    await it('starts over with a new game and goes with its system', async () => {
      const r = rig({ items: [], gold: 7 })
      expect(r.shownGold()).toBe(7)
      SessionState.set(r.scene, new GameSaveStateComponent(initialSaveRecord([])))
      expect(r.shownGold()).toBe(0)
      r.economy.dispose()
      expect(r.shownGold()).toBeUndefined()
    })
  })

  await describe('economy — switched off', async () => {
    await it('without the system nothing happens at a shop', async () => {
      const events = new EventEmitter<EngineEventMap>()
      const scene = new Scene()
      const counter = new Entity()
      counter.addComponent(new ShopComponent([{ itemId: 'herb-1', price: 1 }]))
      scene.world.add(counter)
      new EventActionSystem(events, undefined, undefined, 'ana', [herb(1)]).onInitialize(scene.world, scene)
      let asked = 0
      events.on(EngineEvent.ASK_REQUESTED, () => asked++)
      events.emit(EngineEvent.TRIGGER_FIRED, { entityId: counter.id, by: 'action-button' })
      expect(asked).toBe(0)
    })
  })
}
