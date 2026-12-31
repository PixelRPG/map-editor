import { describe, expect, it } from '@gjsify/unit'

import {
  gearModifiers,
  gearSlot,
  isItemDefinition,
  itemError,
  itemWarning,
  ITEM_SWINGS,
  SWING_PRESETS,
  swingOf,
  itemIdFromName,
  type ItemDefinition,
  newItemId,
  sanitizeItems,
} from './items.ts'

const potion: ItemDefinition = { id: 'potion', name: 'Potion', kind: 'thing' }

export default async () => {
  await describe('ItemDefinition validation', async () => {
    await it('accepts the minimal and the full shape', async () => {
      expect(itemError(potion)).toBe(null)
      expect(
        itemError({
          id: 'old-key_2',
          name: { en: 'Old key', de: 'Alter Schlüssel' },
          note: 'opens the cellar',
          kind: 'key',
          icon: { spriteSetId: 'items', spriteId: 3 },
          price: 0,
          stack: 1,
        }),
      ).toBe(null)
    })

    await it('rejects each malformed field with a reason', async () => {
      const table: [string, unknown][] = [
        ['not an object', null],
        ['not an object', []],
        ['id', { ...potion, id: '' }],
        ['id', { ...potion, id: 'Has Key' }],
        ['id', { ...potion, id: 'a'.repeat(65) }],
        ['name', { ...potion, name: '  ' }],
        ['name', { ...potion, name: {} }],
        ['name', { ...potion, name: { en: 3 } }],
        ['note', { ...potion, note: 4 }],
        ['kind', { ...potion, kind: 'weapon' }],
        ['icon', { ...potion, icon: 'x' }],
        ['icon', { ...potion, icon: { spriteSetId: '', spriteId: 1 } }],
        ['icon', { ...potion, icon: { spriteSetId: 's', spriteId: -1 } }],
        ['price', { ...potion, price: -1 }],
        ['price', { ...potion, price: 1.5 }],
        ['stack', { ...potion, stack: 0 }],
        ['stack', { ...potion, stack: Number.NaN }],
      ]
      for (const [word, bad] of table) {
        const reason = itemError(bad)
        expect(reason === null).toBe(false)
        expect(isItemDefinition(bad)).toBe(false)
        expect(word === 'not an object' ? reason : reason!.includes(word)).toBe(
          word === 'not an object' ? 'not an object' : true,
        )
      }
    })

    await it('sanitizeItems keeps the first of a duplicate id, drops invalid ones, keeps unknown fields', async () => {
      const out = sanitizeItems([
        potion,
        { ...potion, name: 'Second' },
        null,
        { ...potion, id: 'x y' },
        { ...potion, id: 'b', extra: 1 },
      ])
      expect(out).toStrictEqual([potion, { id: 'b', name: 'Potion', kind: 'thing', extra: 1 } as ItemDefinition])
    })

    await it('validates and sanitizes `use`', async () => {
      const use = { consumed: true, actions: [{ id: 'h', type: 'heal', amount: 'full' }] }
      expect(itemError({ ...potion, use })).toBe(null)
      expect(itemError({ ...potion, use: { actions: [] } })).toBe(null)
      expect(itemError({ ...potion, use: { actions: [{ id: 'f', type: 'fly' }] } })).toBe(null) // of a newer version
      for (const bad of [
        { actions: [{ id: 'x', type: 'wait' }] },
        { consumed: 'yes', actions: [] },
        { consumed: true },
        'x',
      ]) {
        expect(itemError({ ...potion, use: bad }) === null).toBe(false)
      }
      expect(sanitizeItems([{ ...potion, use }])).toStrictEqual([{ ...potion, use }])
    })

    await it('ids: a valid id is kept, a name becomes a stable slug, newItemId avoids a clash', async () => {
      expect(itemIdFromName('potion')).toBe('potion')
      const slug = itemIdFromName('Rote Beere!')
      expect(slug.startsWith('rote-beere-')).toBe(true)
      expect(itemIdFromName(slug)).toBe(slug)
      expect(itemIdFromName('Rote Beere!')).toBe(slug)
      expect(newItemId([potion], 'potion')).toBe('potion-2')
      expect(newItemId([], '')).toBe(itemIdFromName('item'))
    })

    await it('gear: slot, modifiers and look validate, copy through sanitize, and read as zeros for anything else', async () => {
      const sword: ItemDefinition = {
        id: 'sword',
        name: 'Sword',
        kind: 'gear',
        slot: 'hand',
        modifiers: { attack: 2, maxHp: -1 },
        look: { isHidden: true, sheets: [{ figure: 'child', spriteSetId: 'child-sword' }] },
      }
      expect(itemError(sword)).toBe(null)
      expect(sanitizeItems([sword])).toStrictEqual([sword])
      expect(gearSlot(sword)).toBe('hand')
      expect(gearModifiers(sword)).toStrictEqual({ attack: 2, defense: 0, maxHp: -1 })
      for (const bad of [
        { slot: 3 },
        { modifiers: 'x' },
        { modifiers: { attack: 1.5 } },
        { modifiers: { defense: 100 } },
        { look: 'x' },
        { look: [] },
        { look: { isHidden: 1 } },
        { look: { sheets: {} } },
        { look: { sheets: [null] } },
        { look: { sheets: [{ figure: 'child' }] } },
        { look: { sheets: [{ figure: '', spriteSetId: 'child-sword' }] } },
      ]) {
        expect(itemError({ ...sword, ...bad }) === null).toBe(false)
      }
    })

    await it('a thing or key that carries slot or modifiers warns and stays inert', async () => {
      const potion2: ItemDefinition = { ...potion, slot: 'hand', modifiers: { attack: 5 } }
      expect(itemError(potion2)).toBe(null)
      expect(itemWarning(potion2) === null).toBe(false)
      expect(itemWarning({ ...potion2, kind: 'key' }) === null).toBe(false)
      expect(gearSlot(potion2)).toBe(null)
      expect(gearModifiers(potion2)).toStrictEqual({ attack: 0, defense: 0, maxHp: 0 })
      expect(itemWarning(potion)).toBe(null)
      expect(itemWarning({ id: 'g', name: 'G', kind: 'gear', slot: 'body' })).toBe(null)
      expect(itemWarning({ id: 'g', name: 'G', kind: 'gear', modifiers: { attack: 1 } }) === null).toBe(false)
      const unknown = { id: 'g', name: 'G', kind: 'gear', slot: 'feet' } as unknown as ItemDefinition
      expect(itemError(unknown)).toBe(null)
      expect(itemWarning(unknown) === null).toBe(false)
      expect(gearSlot(unknown)).toBe(null)
    })

    await it('swing: each preset resolves, absent and unknown are steady, a body item ignores it', async () => {
      const spear = (swing?: string, slot: 'hand' | 'body' = 'hand'): ItemDefinition => ({
        id: 's',
        name: 'S',
        kind: 'gear',
        slot,
        ...(swing !== undefined ? { swing } : {}),
      })
      for (const id of ITEM_SWINGS) expect(swingOf(spear(id))).toStrictEqual(SWING_PRESETS[id])
      expect(SWING_PRESETS.steady).toStrictEqual({ reachTiles: 1, swingMs: 250, knockbackTiles: 0.5 })
      expect(swingOf(spear())).toStrictEqual(SWING_PRESETS.steady)
      expect(swingOf(spear('lance'))).toStrictEqual(SWING_PRESETS.steady)
      expect(swingOf(spear('long', 'body'))).toStrictEqual(SWING_PRESETS.steady)
      expect(swingOf({ kind: 'thing', slot: 'hand', swing: 'long' })).toStrictEqual(SWING_PRESETS.steady)
      expect(swingOf(undefined)).toStrictEqual(SWING_PRESETS.steady)
      expect(swingOf(null)).toStrictEqual(SWING_PRESETS.steady)
      expect(itemWarning(spear('long'))).toBe(null)
      expect(itemWarning(spear('long', 'body')) === null).toBe(false)
      expect(itemWarning({ id: 't', name: 'T', kind: 'thing', swing: 'long' }) === null).toBe(false)
      expect(itemWarning(spear('lance')) === null).toBe(false)
      expect(itemError(spear('lance'))).toBe(null)
      expect(sanitizeItems([spear('lance')])).toStrictEqual([spear('lance')])
    })
  })
}
