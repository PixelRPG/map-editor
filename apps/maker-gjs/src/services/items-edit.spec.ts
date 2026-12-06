import { describe, expect, it } from '@gjsify/unit'
import { isItemId, type ItemDefinition } from '@pixelrpg/engine'

import {
  draftOfItem,
  EMPTY_ITEM_DRAFT,
  type ItemRemoveHost,
  type ItemStore,
  itemDraftComplete,
  itemFromDraft,
  removeItemWithUndo,
  saveItemDraft,
} from './items-edit.ts'

const potion: ItemDefinition = { id: 'potion', name: 'Potion', kind: 'thing', note: 'heals', stack: 5 }

/** A store over a plain list that refuses removal of the ids in `used`. */
function fakeStore(items: ItemDefinition[], used: string[] = []): ItemStore & { items(): ItemDefinition[] } {
  return {
    items: () => items,
    upsertItem(item) {
      const i = items.findIndex((x) => x.id === item.id)
      const previous = i >= 0 ? items[i] : null
      if (i >= 0) items[i] = item
      else items.push(item)
      return { item, previous }
    },
    removeItem(id) {
      const i = items.findIndex((x) => x.id === id)
      if (i < 0) return { removed: false, reason: 'unknown' }
      if (used.includes(id)) {
        return {
          removed: false,
          reason: 'in-use',
          usage: [
            {
              itemId: id,
              via: 'give-item',
              mapId: null,
              placementId: null,
              entityId: 'chest',
              stateIndex: null,
              actionIndex: 0,
            },
          ],
        }
      }
      const [previous] = items.splice(i, 1)
      return { removed: true, previous }
    },
  }
}

function fakeHost() {
  const log: string[] = []
  const undos: Array<() => void> = []
  const host: ItemRemoveHost = {
    reportItemRemoved: (name, undo) => {
      log.push(`removed ${name}`)
      undos.push(undo)
    },
    reportItemInUse: (name, count) => log.push(`in-use ${name} ${count}`),
  }
  return { host, log, undos }
}

export default async () => {
  await describe('items-edit', async () => {
    await it('adds an item with a free id and the default-language name', async () => {
      const store = fakeStore([potion])
      const made = saveItemDraft(store, { ...EMPTY_ITEM_DRAFT, name: ' Potion ', kind: 'key', price: 12 }, null, 'en')
      expect(made?.previous).toBe(null)
      expect(isItemId(made?.item.id)).toBe(true)
      expect(made?.item.id).not.toBe('potion')
      expect(made?.item.kind).toBe('key')
      expect(made?.item.price).toBe(12)
      expect(store.items().length).toBe(2)
    })

    await it('refuses a draft without a name', async () => {
      expect(itemDraftComplete({ ...EMPTY_ITEM_DRAFT, name: '   ' })).toBe(false)
      expect(saveItemDraft(fakeStore([]), EMPTY_ITEM_DRAFT, null, 'en')).toBe(null)
    })

    await it('edits in place: keeps id, note and stack, drops a zero price and an empty picture', async () => {
      const draft = {
        ...draftOfItem({ ...potion, price: 9, icon: { spriteSetId: 's', spriteId: 3 } }, 'en'),
        price: 0,
        spriteSetId: '',
      }
      const next = itemFromDraft({ ...draft, name: 'Elixir' }, potion, [potion], 'en')
      expect(next).toStrictEqual({ id: 'potion', name: 'Elixir', kind: 'thing', note: 'heals', stack: 5 })
    })

    await it('renames only the default language of a translated name', async () => {
      const base: ItemDefinition = { ...potion, name: { en: 'Potion', de: 'Trank' } }
      const next = itemFromDraft({ ...draftOfItem(base, 'en'), name: 'Elixir' }, base, [base], 'en')
      expect(next.name).toStrictEqual({ en: 'Elixir', de: 'Trank' })
    })

    await it('opens an item as a draft, with the picture and price', async () => {
      const draft = draftOfItem({ ...potion, icon: { spriteSetId: 's', spriteId: 3 }, price: 4 }, 'en')
      expect(draft).toStrictEqual({
        name: 'Potion',
        kind: 'thing',
        spriteSetId: 's',
        spriteId: 3,
        price: 4,
        useActions: [],
        useConsumed: false,
        slot: 'hand',
        attack: 0,
        defense: 0,
        maxHp: 0,
      })
    })

    await it('stores gear: the slot and only the modifiers that are not zero, nothing for another kind', async () => {
      const gear = itemFromDraft(
        { ...EMPTY_ITEM_DRAFT, name: 'Sword', kind: 'gear', slot: 'body', attack: 2 },
        null,
        [],
        'en',
      )
      expect(gear.slot).toBe('body')
      expect(gear.modifiers).toStrictEqual({ attack: 2 })
      const thing = itemFromDraft({ ...EMPTY_ITEM_DRAFT, name: 'Rock', attack: 2, slot: 'hand' }, null, [], 'en')
      expect(thing.slot).toBe(undefined)
      expect(thing.modifiers).toBe(undefined)
    })

    await it('stores a use list, and never marks a key consumed', async () => {
      const heal = [{ id: 'h', type: 'heal' as const, amount: 2 }]
      const thing = itemFromDraft(
        { ...EMPTY_ITEM_DRAFT, name: 'Potion', useActions: heal, useConsumed: true },
        null,
        [],
        'en',
      )
      expect(thing.use).toStrictEqual({ consumed: true, actions: heal })
      const key = itemFromDraft(
        { ...EMPTY_ITEM_DRAFT, name: 'Key', kind: 'key', useActions: heal, useConsumed: true },
        null,
        [],
        'en',
      )
      expect(key.use).toStrictEqual({ actions: heal })
      expect(draftOfItem(thing, 'en').useConsumed).toBe(true)
    })

    await it('removes an unused item at once and Undo puts it back', async () => {
      const store = fakeStore([potion])
      const { host, log, undos } = fakeHost()
      expect(removeItemWithUndo(store, host, 'potion', 'en').removed).toBe(true)
      expect(store.items().length).toBe(0)
      expect(log).toStrictEqual(['removed Potion'])
      undos[0]()
      expect(store.items()).toStrictEqual([potion])
    })

    await it('keeps a used item and says where it is used', async () => {
      const store = fakeStore([potion], ['potion'])
      const { host, log } = fakeHost()
      const result = removeItemWithUndo(store, host, 'potion', 'en')
      expect(result.removed).toBe(false)
      expect(store.items().length).toBe(1)
      expect(log).toStrictEqual(['in-use Potion 1'])
    })

    await it('says nothing about an item that is not there', async () => {
      const { host, log } = fakeHost()
      expect(removeItemWithUndo(fakeStore([]), host, 'gone', 'en').removed).toBe(false)
      expect(log.length).toBe(0)
    })
  })
}
