import { describe, expect, it } from '@gjsify/unit'

import { isItemDefinition, itemError, itemIdFromName, type ItemDefinition, newItemId, sanitizeItems } from './items.ts'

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

    await it('sanitizeItems keeps the first of a duplicate id, drops invalid ones, copies only known fields', async () => {
      const out = sanitizeItems([
        potion,
        { ...potion, name: 'Second' },
        null,
        { ...potion, id: 'x y' },
        { ...potion, id: 'b', extra: 1 },
      ])
      expect(out).toStrictEqual([potion, { id: 'b', name: 'Potion', kind: 'thing' }])
    })

    await it('validates and sanitizes `use`', async () => {
      const use = { consumed: true, actions: [{ id: 'h', type: 'heal', amount: 'full' }] }
      expect(itemError({ ...potion, use })).toBe(null)
      expect(itemError({ ...potion, use: { actions: [] } })).toBe(null)
      for (const bad of [
        { actions: [{ id: 'x', type: 'bogus' }] },
        { consumed: 'yes', actions: [] },
        { consumed: true },
        'x',
      ]) {
        expect(itemError({ ...potion, use: bad }) === null).toBe(false)
      }
      expect(sanitizeItems([{ ...potion, use, junk: 1 }])).toStrictEqual([{ ...potion, use }])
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
  })
}
