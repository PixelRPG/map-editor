import { describe, expect, it } from '@gjsify/unit'
import { Entity, EventEmitter, Scene } from 'excalibur'

import { GameSaveStateComponent, initialSaveRecord } from '../components/game-save-state.component.ts'
import { EventActionsComponent } from '../components/index.ts'
import { PlayerComponent } from '../components/player-actor.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { StatsRuntimeComponent } from '../components/stats-runtime.component.ts'
import { buildStatsComponent } from '../entity/specs/stats.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import { canConsume, type ItemDefinition } from '../types/data/items.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { heard, heardAsk } from '../utils/heard.fixture.ts'
import { EventActionSystem } from './event-action.system.ts'
import { InventorySystem } from './inventory.system.ts'
import { StatsSystem } from './stats.system.ts'

const POTION: ItemDefinition = {
  id: 'potion',
  name: 'Potion',
  kind: 'thing',
  use: {
    consumed: true,
    actions: [
      { id: 'h', type: 'heal', amount: 2 },
      { id: 't', type: 'show-text', text: 'Glug' },
    ],
  },
}
const KEY: ItemDefinition = {
  id: 'key',
  name: 'Key',
  kind: 'key',
  use: { consumed: true, actions: [{ id: 'k', type: 'show-text', text: 'Turned' }] },
}
const extra = (n: number): ItemDefinition => ({
  id: `herb-${n}`,
  name: `Herb ${n}`,
  kind: 'thing',
  use: { actions: [{ id: `x${n}`, type: 'show-text', text: `Herb ${n} used` }] },
})

function rig(items: ItemDefinition[], hp = 2, bag: Record<string, number> = {}) {
  const events = new EventEmitter<EngineEventMap>()
  const scene = new Scene()
  SessionState.set(scene, new GameSaveStateComponent(initialSaveRecord([])))
  SessionState.set(scene, new RuntimeModeComponent())
  const hero = new Entity()
  hero.addComponent(new PlayerComponent('ana'))
  hero.addComponent(buildStatsComponent({ type: 'stats', maxHp: 5, hp }))
  scene.world.add(hero)
  const holder = new Entity()
  holder.addComponent(new EventActionsComponent([{ id: 'bag', type: 'open-bag' }] as ActionData[]))
  scene.world.add(holder)

  new InventorySystem(events, items, 'ana').onInitialize(scene.world, scene)
  new StatsSystem(events, [], 'ana').onInitialize(scene.world, scene)
  const runner = new EventActionSystem(events, undefined, undefined, 'ana', items)
  runner.onInitialize(scene.world, scene)

  const log: string[] = []
  const asks: { prompt: string; options: { id: string; label: string }[]; cancelId?: string }[] = []
  events.on(EngineEvent.SHOW_TEXT_REQUESTED, (p) => {
    log.push(`text:${heard(p.text)}`)
    events.emit(EngineEvent.DIALOGUE_CLOSED, {})
  })
  events.on(EngineEvent.ASK_REQUESTED, (p) => asks.push(heardAsk(p)))
  events.on(EngineEvent.HEAL_REQUESTED, (p) => log.push(`heal:${p.amount}`))
  events.on(EngineEvent.INVENTORY_CHANGED, (p) => log.push(`bag:${p.itemId}${p.qty}=${p.total}`))
  for (const [itemId, qty] of Object.entries(bag))
    events.emit(EngineEvent.ITEM_PICKED_UP, { itemId, qty, playerId: 'ana' })
  log.length = 0

  const store = SessionState.get(scene, GameSaveStateComponent)!
  return {
    events,
    log,
    asks,
    store,
    hp: () => hero.get(StatsRuntimeComponent)?.hp ?? -1,
    openBag: () => events.emit(EngineEvent.TRIGGER_FIRED, { entityId: holder.id, by: 'action-button' }),
    // An answer only pushes the frame; the run walks it on the next tick.
    answer: (optionId: string) => {
      events.emit(EngineEvent.ASK_ANSWERED, { optionId })
      runner.onUpdate(16)
    },
    heal: (amount: number | 'full') => events.emit(EngineEvent.HEAL_REQUESTED, { amount }),
  }
}

export default async () => {
  await describe('item use', async () => {
    await it('pushes the use list like an answer and consumes after it ends', async () => {
      const r = rig([POTION], 2, { potion: 2 })
      r.openBag()
      expect(r.asks.length).toBe(1)
      expect(r.asks[0].options.map((o) => o.label)).toStrictEqual(['Potion ×2', 'Close'])
      r.answer('bag-potion')
      expect(r.log).toStrictEqual(['heal:2', 'text:Glug', 'bag:potion-1=1'])
      expect(r.hp()).toBe(4)
      expect(r.store.record.players.ana.bag).toStrictEqual({ potion: 1 })
    })

    await it('asks what its own list asks, also in an answer, and is used up after the last one', async () => {
      const ask = (id: string, yes: ActionData[]) => ({
        id,
        type: 'ask' as const,
        prompt: `${id}?`,
        options: [
          { id: 'yes', label: 'Yes', actions: yes },
          { id: 'no', label: 'No', actions: [] },
        ],
      })
      const say = { id: 't', type: 'show-text', text: 'Glug' } as const
      const r = rig([{ ...POTION, use: { consumed: true, actions: [ask('drink', [ask('all', [say])])] } }], 2, {
        potion: 1,
      })
      r.openBag()
      r.answer('bag-potion')
      r.answer('yes')
      expect(r.asks.map(({ prompt }) => prompt)).toStrictEqual([r.asks[0].prompt, 'drink?', 'all?'])
      expect(r.log).toStrictEqual([])
      r.answer('yes')
      expect(r.log).toStrictEqual(['text:Glug', 'bag:potion-1=0'])
    })

    await it('never consumes a key, even with consumed: true', async () => {
      expect(canConsume(KEY)).toBe(false)
      expect(canConsume(POTION)).toBe(true)
      const r = rig([KEY], 2, { key: 1 })
      r.openBag()
      r.answer('bag-key')
      expect(r.log).toStrictEqual(['text:Turned'])
      expect(r.store.record.players.ana.bag).toStrictEqual({ key: 1 })
    })

    await it('heals by n and to full, clamped at the maximum', async () => {
      const r = rig([POTION], 2)
      r.heal(2)
      expect(r.hp()).toBe(4)
      r.heal(9)
      expect(r.hp()).toBe(5)
      const low = rig([POTION], 1)
      low.heal('full')
      expect(low.hp()).toBe(5)
    })

    await it('tells an empty bag with a line, not an empty question', async () => {
      const r = rig([POTION])
      r.openBag()
      expect(r.asks.length).toBe(0)
      expect(r.log).toStrictEqual(['text:Your bag is empty.'])
    })

    await it('lists one item with a way out', async () => {
      const r = rig([POTION], 2, { potion: 1 })
      r.openBag()
      expect(r.asks[0].options.map((o) => o.label)).toStrictEqual(['Potion', 'Close'])
      expect(r.asks[0].cancelId).toBe('bag-close-0')
    })

    await it('offers four items on one page and paginates five or more', async () => {
      const four = [1, 2, 3, 4].map(extra)
      const r4 = rig(four, 2, { 'herb-1': 1, 'herb-2': 1, 'herb-3': 1, 'herb-4': 1 })
      r4.openBag()
      expect(r4.asks[0].options.length).toBe(4)
      expect(r4.asks[0].options.some((o) => o.label === 'More…')).toBe(false)

      const five = [1, 2, 3, 4, 5].map(extra)
      const r5 = rig(five, 2, Object.fromEntries(five.map((i) => [i.id, 1])))
      r5.openBag()
      expect(r5.asks[0].options.map((o) => o.label)).toStrictEqual(['Herb 1', 'Herb 2', 'Herb 3', 'More…'])
      r5.answer('bag-more-0')
      expect(r5.asks[1].options.map((o) => o.label)).toStrictEqual(['Herb 4', 'Herb 5', 'Close'])
      r5.answer('bag-herb-5')
      expect(r5.log).toStrictEqual(['text:Herb 5 used'])
    })

    await it('skips an id in the bag that the project does not declare', async () => {
      const r = rig([POTION], 2, { potion: 1 })
      r.store.commit((rec) => {
        rec.players.ana.bag.ghost = 3
      })
      r.openBag()
      expect(r.asks[0].options.map((o) => o.id)).toStrictEqual(['bag-potion', 'bag-close-0'])
    })
  })
}
