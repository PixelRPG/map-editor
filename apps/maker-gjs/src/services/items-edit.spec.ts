import { describe, expect, it } from '@gjsify/unit'
import { isItemId, type ItemDefinition, textLanguages } from '@pixelrpg/engine'

import {
  draftNameText,
  draftOfItem,
  EMPTY_ITEM_DRAFT,
  type ItemDraft,
  type ItemForm,
  type ItemRemoveHost,
  type ItemStore,
  itemDialogRows,
  itemDraftComplete,
  itemFromDraft,
  nameDraft,
  removeItemWithUndo,
  saveItemForm,
  type SlotChoice,
} from './items-edit.ts'
import { DeletedParts } from './deleted-parts.ts'
import type { UndoOffer } from './undo-toasts.ts'

const potion: ItemDefinition = { id: 'potion', name: 'Potion', kind: 'thing', note: 'heals', stack: 5 }

/** A store over a plain list that refuses removal of the ids in `used`. */
function fakeStore(items: ItemDefinition[], used: string[] = []): ItemStore & { items(): ItemDefinition[] } {
  return {
    deleted: new DeletedParts(),
    idMark: () => undefined,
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
              owner: { kind: 'thing', id: 'chest' },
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
  const undos: UndoOffer[] = []
  const host: ItemRemoveHost = {
    reportItemRemoved: (name, offer) => {
      log.push(`removed ${name}`)
      undos.push(offer)
    },
    reportItemInUse: (name, count) => log.push(`in-use ${name} ${count}`),
  }
  return { host, log, undos }
}

const EN = textLanguages(null)

/** The form of `item`, or of a new one, with `changes` made in it. */
function form(item: ItemDefinition | null, changes: Partial<ItemDraft>): ItemForm {
  const opened = item ? draftOfItem(item, EN) : { ...EMPTY_ITEM_DRAFT }
  return { id: item?.id ?? null, draft: { ...opened, ...changes }, opened }
}
/** The game's words are English, and German became the default later. */
const SWAPPED = textLanguages({ languages: { default: 'de', others: ['en'] }, plainTextLanguage: 'en' })

export default async () => {
  await describe('items-edit', async () => {
    await it('adds an item with a free id and the default-language name', async () => {
      const store = fakeStore([potion])
      const made = saveItemForm(store, form(null, { name: ' Potion ', kind: 'key', price: 12 }), EN)
      expect(made?.previous).toBe(null)
      expect(isItemId(made?.item.id)).toBe(true)
      expect(made?.item.id).not.toBe('potion')
      expect(made?.item.kind).toBe('key')
      expect(made?.item.price).toBe(12)
      expect(store.items().length).toBe(2)
    })

    await it('refuses a draft without a name', async () => {
      expect(itemDraftComplete({ ...EMPTY_ITEM_DRAFT, name: '   ' })).toBe(false)
      expect(saveItemForm(fakeStore([]), form(null, {}), EN)).toBe(null)
    })

    await it('edits in place: keeps id, note and stack, drops a zero price and an empty picture', async () => {
      const draft = {
        ...draftOfItem({ ...potion, price: 9, icon: { spriteSetId: 's', spriteId: 3 } }, EN),
        price: 0,
        spriteSetId: '',
      }
      const next = itemFromDraft({ ...draft, name: 'Elixir' }, potion, [potion], EN)
      expect(next).toStrictEqual({ id: 'potion', name: 'Elixir', kind: 'thing', note: 'heals', stack: 5 })
    })

    await it('renames only the default language of a translated name', async () => {
      const base: ItemDefinition = { ...potion, name: { en: 'Potion', de: 'Trank' } }
      const next = itemFromDraft({ ...draftOfItem(base, EN), name: 'Elixir' }, base, [base], EN)
      expect(next.name).toStrictEqual({ en: 'Elixir', de: 'Trank' })
    })

    await it('writes the name in each language it was given one in, and takes an emptied one away', async () => {
      const three = textLanguages({ languages: { default: 'en', others: ['de', 'fr'] } })
      const base: ItemDefinition = { ...potion, name: { en: 'Potion', de: 'Trank' } }
      const opened = draftOfItem(base, three)
      expect([opened.name, opened.otherNames]).toStrictEqual(['Potion', { de: 'Trank' }])
      const said = (otherNames: ItemDraft['otherNames']) =>
        itemFromDraft({ ...opened, otherNames }, base, [base], three).name
      expect(said({ de: 'Trank' })).toBe(base.name)
      expect(said({ de: 'Zaubertrank ', fr: ' Potion ' })).toStrictEqual({
        en: 'Potion',
        de: 'Zaubertrank',
        fr: 'Potion',
      })
      expect(said({ de: '' })).toStrictEqual({ en: 'Potion' })
      // Written by a friend while the form was open.
      const store = fakeStore([{ ...base, name: { en: 'Potion', de: 'Trank', fr: 'Breuvage' } }])
      const saved = saveItemForm(
        store,
        { id: 'potion', draft: { ...opened, otherNames: { de: 'Saft' } }, opened },
        three,
      )
      expect(saved?.item.name).toStrictEqual({ en: 'Potion', de: 'Saft', fr: 'Breuvage' })
      const fresh = itemFromDraft({ ...EMPTY_ITEM_DRAFT, name: 'Rope', otherNames: { de: 'Seil' } }, null, [], three)
      expect(fresh.name).toStrictEqual({ en: 'Rope', de: 'Seil' })
    })

    await it('names a draft in each language, and keeps an emptied name so that the item loses it', async () => {
      const three = textLanguages({ languages: { default: 'en', others: ['de', 'fr'] } })
      const base: ItemDefinition = { ...potion, name: { en: 'Potion', de: 'Trank' } }
      const draft = draftOfItem(base, three)
      expect(draftNameText(draft, three)).toStrictEqual({ en: 'Potion', de: 'Trank' })
      nameDraft(draft, { en: 'Brew', fr: 'Philtre' }, three)
      expect([draft.name, draft.otherNames]).toStrictEqual(['Brew', { de: '', fr: 'Philtre' }])
      expect(itemFromDraft(draft, base, [base], three).name).toStrictEqual({ en: 'Brew', fr: 'Philtre' })
    })

    await it('writes down nothing for a language in which a draft never had a name', async () => {
      const two = textLanguages({ languages: { default: 'en', others: ['de'] } })
      const draft = { ...EMPTY_ITEM_DRAFT }
      nameDraft(draft, { en: 'Rope' }, two)
      expect([draft.name, draft.otherNames]).toStrictEqual(['Rope', {}])
      expect(EMPTY_ITEM_DRAFT.name).toBe('')
    })

    await it('keeps the language of an older name after another one became the default', async () => {
      const draft = draftOfItem(potion, SWAPPED)
      expect(draft.name).toBe('Potion')
      expect(itemFromDraft({ ...draft, price: 3 }, potion, [potion], SWAPPED).name).toBe('Potion')
      const renamed = itemFromDraft({ ...draft, name: 'Trank' }, potion, [potion], SWAPPED)
      expect(renamed.name).toStrictEqual({ en: 'Potion', de: 'Trank' })
      const fresh = itemFromDraft({ ...EMPTY_ITEM_DRAFT, name: 'Seil' }, null, [], SWAPPED)
      expect(fresh.name).toStrictEqual({ de: 'Seil' })
    })

    await it('opens an item as a draft, with the picture and price', async () => {
      const draft = draftOfItem({ ...potion, icon: { spriteSetId: 's', spriteId: 3 }, price: 4 }, EN)
      expect(draft).toStrictEqual({
        name: 'Potion',
        otherNames: {},
        kind: 'thing',
        spriteSetId: 's',
        spriteId: 3,
        price: 4,
        useActions: [],
        useConsumed: false,
        slot: 'hand',
        swing: 'steady',
        isSeen: true,
        sheets: [],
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
        EN,
      )
      expect(gear.slot).toBe('body')
      expect(gear.modifiers).toStrictEqual({ attack: 2 })
      const thing = itemFromDraft({ ...EMPTY_ITEM_DRAFT, name: 'Rock', attack: 2, slot: 'hand' }, null, [], EN)
      expect(thing.slot).toBe(undefined)
      expect(thing.modifiers).toBe(undefined)
    })

    await it('shows the slot row for gear only, its effects once it goes somewhere, the swing and whether it is seen for a hand', async () => {
      expect(itemDialogRows({ ...EMPTY_ITEM_DRAFT, kind: 'thing', slot: 'hand' })).toStrictEqual({
        slot: false,
        effects: false,
        swing: false,
        isSeen: false,
        wearers: false,
      })
      expect(itemDialogRows({ ...EMPTY_ITEM_DRAFT, kind: 'key', slot: 'hand' }).slot).toBe(false)
      expect(itemDialogRows({ ...EMPTY_ITEM_DRAFT, kind: 'gear', slot: 'none' })).toStrictEqual({
        slot: true,
        effects: false,
        swing: false,
        isSeen: false,
        wearers: false,
      })
      expect(itemDialogRows({ ...EMPTY_ITEM_DRAFT, kind: 'gear', slot: 'body' })).toStrictEqual({
        slot: true,
        effects: true,
        swing: false,
        isSeen: false,
        wearers: true,
      })
      expect(itemDialogRows({ ...EMPTY_ITEM_DRAFT, kind: 'gear', slot: 'charm' }).swing).toBe(false)
      expect(itemDialogRows({ ...EMPTY_ITEM_DRAFT, kind: 'gear', slot: 'head' })).toStrictEqual({
        slot: true,
        effects: true,
        swing: false,
        isSeen: true,
        wearers: true,
      })
      expect(itemDialogRows({ ...EMPTY_ITEM_DRAFT, kind: 'gear', slot: 'hand' })).toStrictEqual({
        slot: true,
        effects: true,
        swing: true,
        isSeen: true,
        wearers: false,
      })
    })

    await it('shows the figures for what one wears, and the switch once there is something to see', async () => {
      const sheets = [{ figure: 'child', spriteSetId: 'apron' }]
      const rows = (slot: SlotChoice, isSeen: boolean, of: ItemDraft['sheets']) => {
        const shown = itemDialogRows({ kind: 'gear', slot, isSeen, sheets: of })
        return [shown.isSeen, shown.wearers]
      }
      expect(rows('body', true, [])).toStrictEqual([false, true])
      expect(rows('charm', true, sheets)).toStrictEqual([true, true])
      expect(rows('body', false, sheets)).toStrictEqual([true, false])
      expect(rows('head', true, [])).toStrictEqual([true, true])
      expect(rows('hand', true, sheets)).toStrictEqual([true, false])
      expect(rows('none', true, sheets)).toStrictEqual([false, false])
    })

    await it('stores the pictures on the figures, and what a newer build wrote beside them', async () => {
      const sheets = [{ figure: 'child', spriteSetId: 'apron' }]
      const base = { id: 'apron', name: 'Apron', kind: 'gear', slot: 'body', look: { sheets, tint: 'red' } } as const
      const draft = draftOfItem(base as ItemDefinition, EN)
      expect(draft.sheets).toStrictEqual(sheets)
      const look = (change: Partial<ItemDraft>) =>
        itemFromDraft({ ...draft, ...change }, base as ItemDefinition, [], EN).look as unknown
      expect(look({})).toStrictEqual({ tint: 'red', sheets })
      expect(look({ isSeen: false })).toStrictEqual({ tint: 'red', isHidden: true, sheets })
      expect(look({ sheets: [] })).toStrictEqual({ tint: 'red' })
      expect(look({ slot: 'hand' })).toStrictEqual({ tint: 'red' })
    })

    await it('opens gear that goes nowhere on "Nowhere", and any other thing on the hand', async () => {
      expect(draftOfItem({ id: 'trophy', name: 'Trophy', kind: 'gear' }, EN).slot).toBe('none')
      expect(draftOfItem({ id: 'cloak', name: 'Cloak', kind: 'gear', slot: 'body' }, EN).slot).toBe('body')
      expect(draftOfItem(potion, EN).slot).toBe('hand')
    })

    await it('stores a swing for a hand item, nothing for steady, and keeps one a newer build wrote', async () => {
      const spear = itemFromDraft(
        { ...EMPTY_ITEM_DRAFT, name: 'Spear', kind: 'gear', slot: 'hand', swing: 'long' },
        null,
        [],
        EN,
      )
      expect(spear.swing).toBe('long')
      const steady = itemFromDraft({ ...EMPTY_ITEM_DRAFT, name: 'Stick', kind: 'gear', slot: 'hand' }, null, [], EN)
      expect(steady.swing).toBe(undefined)
      const body = itemFromDraft(
        { ...EMPTY_ITEM_DRAFT, name: 'Cloak', kind: 'gear', slot: 'body', swing: 'long' },
        null,
        [],
        EN,
      )
      expect(body.swing).toBe(undefined)
      const newer: ItemDefinition = { id: 'whip', name: 'Whip', kind: 'gear', slot: 'hand', swing: 'lash' }
      const kept = itemFromDraft(draftOfItem(newer, EN), newer, [newer], EN)
      expect(kept.swing).toBe('lash')
      expect(draftOfItem(newer, EN).swing).toBe('steady')
    })

    await it('stores gear that goes nowhere with no slot and no modifiers', async () => {
      const trophy = itemFromDraft(
        { ...EMPTY_ITEM_DRAFT, name: 'Trophy', kind: 'gear', slot: 'none', attack: 3 },
        null,
        [],
        EN,
      )
      expect(trophy.slot).toBe(undefined)
      expect(trophy.modifiers).toBe(undefined)
    })

    await it('stores gear that shall not be seen, nothing for what is, and keeps what a newer build wrote', async () => {
      const gear = { ...EMPTY_ITEM_DRAFT, name: 'Letter', kind: 'gear' as const }
      expect(itemFromDraft(gear, null, [], EN).look).toBe(undefined)
      const hidden = itemFromDraft({ ...gear, isSeen: false }, null, [], EN)
      expect(hidden.look).toStrictEqual({ isHidden: true })
      expect(draftOfItem(hidden, EN).isSeen).toBe(false)
      expect(itemFromDraft({ ...draftOfItem(hidden, EN), isSeen: true }, hidden, [hidden], EN).look).toBe(undefined)
      const newer = { ...hidden, look: { isHidden: true, glows: true } } as ItemDefinition
      expect(itemFromDraft({ ...draftOfItem(newer, EN), isSeen: true }, newer, [newer], EN).look).toStrictEqual({
        glows: true,
      } as never)
      expect(itemFromDraft({ ...gear, kind: 'thing', isSeen: false }, null, [], EN).look).toBe(undefined)
    })

    await it('undoes a swing change with one step', async () => {
      const spear: ItemDefinition = { id: 'spear', name: 'Spear', kind: 'gear', slot: 'hand' }
      const list = [spear]
      const store = fakeStore(list)
      const saved = saveItemForm(store, form(spear, { swing: 'long' }), EN)
      expect(saved?.item.swing).toBe('long')
      expect(list[0].swing).toBe('long')
      store.upsertItem(saved!.previous!)
      expect(list[0]).toStrictEqual(spear)
    })

    await it('stores a use list, and never marks a key consumed', async () => {
      const heal = [{ id: 'h', type: 'heal' as const, amount: 2 }]
      const thing = itemFromDraft(
        { ...EMPTY_ITEM_DRAFT, name: 'Potion', useActions: heal, useConsumed: true },
        null,
        [],
        EN,
      )
      expect(thing.use).toStrictEqual({ consumed: true, actions: heal })
      const key = itemFromDraft(
        { ...EMPTY_ITEM_DRAFT, name: 'Key', kind: 'key', useActions: heal, useConsumed: true },
        null,
        [],
        EN,
      )
      expect(key.use).toStrictEqual({ actions: heal })
      expect(draftOfItem(thing, EN).useConsumed).toBe(true)
    })

    await it('removes an unused item at once and Undo puts it back', async () => {
      const store = fakeStore([potion])
      const { host, log, undos } = fakeHost()
      expect(removeItemWithUndo(store, host, 'potion', 'en').removed).toBe(true)
      expect(store.items().length).toBe(0)
      expect(log).toStrictEqual(['removed Potion'])
      undos[0].undo()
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
