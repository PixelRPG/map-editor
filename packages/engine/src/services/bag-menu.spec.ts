import { describe, expect, it } from '@gjsify/unit'
import { Entity, EventEmitter, Scene } from 'excalibur'

import { GameSaveStateComponent, initialSaveRecord } from '../components/game-save-state.component.ts'
import { EventActionsComponent } from '../components/index.ts'
import { PlayerComponent } from '../components/player-actor.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { EquipmentSystem } from '../systems/equipment.system.ts'
import { EventActionSystem } from '../systems/event-action.system.ts'
import { InventorySystem } from '../systems/inventory.system.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import type { ItemDefinition } from '../types/data/items.ts'
import { resolveText } from '../types/data/LocalizedText.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { heardAsk } from '../utils/heard.fixture.ts'
import { bagMenu, bagRowActions, bagRows, equippedRows, wornNames } from './bag-menu.ts'

const STICK: ItemDefinition = { id: 'stick', name: 'Stick', kind: 'gear', slot: 'hand' }
const SPEAR: ItemDefinition = {
  id: 'spear',
  name: { en: 'Spear', de: 'Speer' },
  kind: 'gear',
  slot: 'hand',
  swing: 'long',
}
const CLOAK: ItemDefinition = { id: 'cloak', name: { en: 'Cloak', de: 'Umhang' }, kind: 'gear', slot: 'body' }
const HAT: ItemDefinition = { id: 'hat', name: { en: 'Hat', de: 'Hut' }, kind: 'gear', slot: 'head' }
const CLOVER: ItemDefinition = { id: 'clover', name: 'Clover', kind: 'gear', slot: 'charm' }
const POTION: ItemDefinition = {
  id: 'potion',
  name: 'Potion',
  kind: 'thing',
  use: { consumed: true, actions: [{ id: 'g', type: 'show-text', text: 'Glug' }] },
}
const ALL = [STICK, SPEAR, CLOAK, CLOVER, HAT, POTION]

function record(bag: Record<string, number>, equipped: Record<string, string> = {}) {
  const rec = initialSaveRecord([])
  rec.players.ana = { ...rec.players.ana, bag, equipped } as never
  return rec
}

function question(actions: ActionData[], at = 0) {
  const ask = actions[at]
  if (ask.type !== 'ask') throw new Error('not a question')
  return ask
}

const en = (text: Parameters<typeof resolveText>[0]) => resolveText(text, 'en', 'en')
const de = (text: Parameters<typeof resolveText>[0]) => resolveText(text, 'de', 'en')

function rig(items: ItemDefinition[], bag: Record<string, number>) {
  const events = new EventEmitter<EngineEventMap>()
  const scene = new Scene()
  SessionState.set(scene, new GameSaveStateComponent(initialSaveRecord([])))
  SessionState.set(scene, new RuntimeModeComponent())
  const hero = new Entity()
  hero.addComponent(new PlayerComponent('ana'))
  scene.world.add(hero)
  const holder = new Entity()
  holder.addComponent(new EventActionsComponent([{ id: 'bag', type: 'open-bag' }] as ActionData[]))
  scene.world.add(holder)
  new InventorySystem(events, items, 'ana').onInitialize(scene.world, scene)
  new EquipmentSystem(events, items, 'ana').onInitialize(scene.world, scene)
  const runner = new EventActionSystem(events, undefined, undefined, 'ana', items)
  runner.onInitialize(scene.world, scene)
  const asks: { prompt: string; options: { id: string; label: string }[] }[] = []
  events.on(EngineEvent.ASK_REQUESTED, (p) => asks.push(heardAsk(p)))
  for (const [itemId, qty] of Object.entries(bag))
    events.emit(EngineEvent.ITEM_PICKED_UP, { itemId, qty, playerId: 'ana' })
  const store = SessionState.get(scene, GameSaveStateComponent)!
  return {
    asks,
    held: () => store.record.players.ana.equipped,
    openBag: () => events.emit(EngineEvent.TRIGGER_FIRED, { entityId: holder.id, by: 'action-button' }),
    answer: (optionId: string) => {
      events.emit(EngineEvent.ASK_ANSWERED, { optionId })
      runner.onUpdate(16)
    },
  }
}

export default async () => {
  await describe('equippedRows', async () => {
    await it('has one row per slot, all "Nothing yet" for an empty record', async () => {
      const rows = equippedRows(record({}), 'ana', { items: ALL })
      expect(rows.map((r) => r.slot)).toStrictEqual(['hand', 'head', 'body', 'charm'])
      expect(rows.map((r) => r.itemId)).toStrictEqual([null, null, null, null])
      expect(rows.map((r) => en(r.name))).toStrictEqual(['Nothing yet', 'Nothing yet', 'Nothing yet', 'Nothing yet'])
      expect(de(rows[0].name)).toBe('Noch nichts')
    })

    await it('names the item of a filled slot', async () => {
      const rows = equippedRows(record({ stick: 1 }, { hand: 'stick' }), 'ana', { items: ALL })
      expect(rows[0]).toStrictEqual({ slot: 'hand', itemId: 'stick', name: 'Stick' })
      expect(rows[1].itemId).toBe(null)
    })

    await it('fills all slots', async () => {
      const rows = equippedRows(
        record(
          { spear: 1, cloak: 1, clover: 1, hat: 1 },
          { hand: 'spear', body: 'cloak', charm: 'clover', head: 'hat' },
        ),
        'ana',
        { items: ALL },
      )
      expect(rows.map((r) => r.itemId)).toStrictEqual(['spear', 'hat', 'cloak', 'clover'])
      expect(de(rows[0].name)).toBe('Speer')
    })

    await it('reads a slot as empty when its item left the bag or was never declared', async () => {
      const gone = equippedRows(record({}, { hand: 'stick', body: 'ghost' }), 'ana', { items: ALL })
      expect(gone.map((r) => r.itemId)).toStrictEqual([null, null, null, null])
    })

    await it('is empty for a player the record does not know, and without a project list', async () => {
      expect(equippedRows(record({}), 'bob', {}).every((r) => r.itemId === null)).toBe(true)
    })
  })

  await describe('the generated bag question', async () => {
    await it('has a plain header and a verb for each slot when nothing is in use', async () => {
      const q = question(bagMenu({ items: ALL }, record({ stick: 1, cloak: 1, clover: 1 }), 'ana'))
      expect(en(q.prompt)).toBe('Your bag')
      expect(q.options.map((o) => en(o.label))).toStrictEqual(['Hold Stick', 'Wear Cloak', 'Put on Clover', 'Close'])
      expect(q.options.map((o) => de(o.label))).toStrictEqual([
        'Stick in die Hand nehmen',
        'Umhang anziehen',
        'Clover umlegen',
        'Schließen',
      ])
    })

    await it('names what is in use in the header and offers Take off for it', async () => {
      const q = question(
        bagMenu({ items: ALL }, record({ stick: 1, spear: 1, cloak: 1 }, { hand: 'stick', body: 'cloak' }), 'ana'),
      )
      expect(en(q.prompt)).toBe('You are holding the Stick and wearing the Cloak')
      expect(de(q.prompt)).toBe('In der Hand: Stick, Am Körper: Umhang')
      expect(q.options.map((o) => en(o.label))).toStrictEqual([
        'Take off Stick',
        'Hold Spear',
        'Take off Cloak',
        'Close',
      ])
      expect(q.options[0].actions).toStrictEqual([{ id: 'bag-unequip-hand', type: 'unequip', slot: 'hand' }])
      expect(q.options[1].actions).toStrictEqual([{ id: 'bag-equip-spear', type: 'equip', itemId: 'spear' }])
    })

    await it('takes the name of an item as it is, whatever is in it', async () => {
      const coat: ItemDefinition = { ...CLOAK, name: 'A$&B' }
      const q = question(bagMenu({ items: [coat] }, record({ cloak: 1 }, { body: 'cloak' }), 'ana'))
      expect(en(q.prompt)).toContain('A$&B')
      expect(en(q.options[0].label)).toContain('A$&B')
    })

    await it('has words of their own for a hat', async () => {
      const [off, on] = [record({ hat: 1 }), record({ hat: 1 }, { head: 'hat' })].map((saved) =>
        question(bagMenu({ items: ALL }, saved, 'ana')),
      )
      expect([en(off.options[0].label), de(off.options[0].label)]).toStrictEqual(['Put on Hat', 'Hut aufsetzen'])
      expect([en(on.prompt), de(on.prompt)]).toStrictEqual(['You are wearing the Hat', 'Auf dem Kopf: Hut'])
    })

    await it('reads three things in use as one list', async () => {
      const q = question(
        bagMenu(
          { items: ALL },
          record({ stick: 1, cloak: 1, clover: 1 }, { hand: 'stick', body: 'cloak', charm: 'clover' }),
          'ana',
        ),
      )
      expect(en(q.prompt)).toBe('You are holding the Stick, wearing the Cloak and carrying the Clover')
    })

    await it('keeps Use for a usable item, with its count', async () => {
      const q = question(bagMenu({ items: ALL }, record({ potion: 2, stick: 1 }), 'ana'))
      expect(q.options.map((o) => o.id)).toStrictEqual(['bag-hold-stick', 'bag-potion', 'bag-close-0'])
      expect(en(q.options[1].label)).toBe('Potion ×2')
    })

    await it('skips gear the bag does not hold and says so for an empty bag', async () => {
      const actions = bagMenu({ items: ALL }, record({}, { hand: 'stick' }), 'ana')
      expect(actions.length).toBe(1)
      expect(actions[0].type).toBe('show-text')
    })

    await it('paginates with gear mixed in', async () => {
      const bag = { stick: 1, spear: 1, cloak: 1, clover: 1, potion: 1 }
      const first = question(bagMenu({ items: ALL }, record(bag, { hand: 'stick' }), 'ana'))
      expect(first.options.map((o) => en(o.label))).toStrictEqual([
        'Take off Stick',
        'Hold Spear',
        'Wear Cloak',
        'More…',
      ])
      const more = first.options[3].actions[0]
      if (more.type !== 'ask') throw new Error('not a question')
      expect(more.options.map((o) => en(o.label))).toStrictEqual(['Put on Clover', 'Potion', 'Close'])
      expect(en(more.prompt)).toBe('You are holding the Stick')
    })
  })

  await describe('the rows of the bag', async () => {
    const SHELL: ItemDefinition = { id: 'shell', name: { en: 'Shell', de: 'Muschel' }, kind: 'thing' }
    const ROCK: ItemDefinition = { id: 'rock', name: 'Rock', kind: 'thing', use: { actions: [] } }
    const project = { items: [SHELL, ...ALL, ROCK] }
    const rec = record({ shell: 12, stick: 2, spear: 1, potion: 3, rock: 1, ghost: 4 }, { hand: 'stick' })

    await it('are everything the player carries, with how many, in project order', async () => {
      const rows = bagRows(project, rec, 'ana')
      expect(rows.map(({ id, label, kind }) => [id, en(label), de(label), kind])).toStrictEqual([
        ['bag-keep-shell', 'Shell ×12', 'Muschel ×12', 'keep'],
        ['bag-off-stick', 'Take off Stick ×2', 'Stick ×2 ablegen', 'gear'],
        ['bag-hold-spear', 'Hold Spear', 'Speer in die Hand nehmen', 'gear'],
        ['bag-potion', 'Potion ×3', 'Potion ×3', 'use'],
        ['bag-rock', 'Rock', 'Rock', 'keep'],
      ])
      expect(rows.some((row) => 'picture' in row)).toBe(false)
      expect(bagRows(project, record({}), 'ana')).toStrictEqual([])
      expect(bagRows(project, rec, 'nobody')).toStrictEqual([])
    })

    await it('have the picture of the item, or of the thing one picks it up as', async () => {
      const icon = { spriteSetId: 'things', spriteId: 4 }
      const library = ['shell', 'rock'].map((itemId, spriteId) => ({
        id: `a-${itemId}`,
        name: itemId,
        components: [
          { type: 'visual', spriteSetId: 'beach', spriteId },
          { type: 'item', itemId },
        ],
      })) as never
      const items = [SHELL, { ...ROCK, icon }, POTION]
      const rows = bagRows({ items, library }, rec, 'ana')
      expect(rows.map(({ picture }) => picture)).toStrictEqual([{ spriteSetId: 'beach', spriteId: 0 }, icon, undefined])
    })

    await it('run what the answers of the question run', async () => {
      const { options } = question(bagMenu(project, rec, 'ana'))
      expect(options.length > 2).toBe(true)
      for (const { id, label, actions } of options) {
        expect(bagRowActions(project, rec, 'ana', id)).toStrictEqual(actions)
        expect(bagRows(project, rec, 'ana').find((row) => row.id === id)?.label).toStrictEqual(label)
      }
      expect(options.some(({ id }) => id === 'bag-keep-shell')).toBe(false)
      for (const id of ['bag-keep-shell', 'bag-hold-cloak', 'bag-ghost'])
        expect(bagRowActions(project, rec, 'ana', id)).toStrictEqual([])
    })

    await it('name a thing in the language of the project where the player has none', async () => {
      const sword: ItemDefinition = { ...STICK, name: { es: 'Espada', fr: 'Épée' } }
      const french = { items: [sword], languages: { default: 'fr', others: ['de'] } }
      const held = record({ stick: 1 }, { hand: 'stick' })
      expect(resolveText(bagRows(french, held, 'ana')[0].label, 'de', 'fr')).toBe('Épée ablegen')
      expect(resolveText(wornNames(french, held, 'ana')!, 'de', 'fr')).toBe('Épée')
      expect(resolveText(question(bagMenu(french, held, 'ana')).prompt, 'de', 'fr')).toBe('In der Hand: Épée')
    })

    await it('and what is worn is one line, or nothing', async () => {
      const worn = wornNames(project, record({ spear: 1, cloak: 1 }, { hand: 'spear', body: 'cloak' }), 'ana')!
      expect([en(worn), de(worn)]).toStrictEqual(['Spear, Cloak', 'Speer, Umhang'])
      expect(wornNames(project, record({}, { hand: 'spear' }), 'ana')).toBe(null)
    })
  })

  await describe('the bag question at run time', async () => {
    await it('holds and takes off through EquipmentSystem, and the header follows', async () => {
      const r = rig(ALL, { stick: 1, spear: 1, cloak: 1 })
      expect(r.held()).toStrictEqual({ hand: 'stick', body: 'cloak' })
      r.openBag()
      expect(r.asks[0].prompt).toBe('You are holding the Stick and wearing the Cloak')
      r.answer('bag-hold-spear')
      expect(r.held()).toStrictEqual({ hand: 'spear', body: 'cloak' })
      r.openBag()
      expect(r.asks[1].prompt).toBe('You are holding the Spear and wearing the Cloak')
      r.answer('bag-off-cloak')
      expect(r.held()).toStrictEqual({ hand: 'spear' })
    })
  })
}
