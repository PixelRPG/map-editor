import { describe, expect, it } from '@gjsify/unit'

import {
  cleanNewItemName,
  existingItemId,
  itemDisplayName,
  itemPickerOptions,
  isNewItemChoice,
  NEW_ITEM_VALUE,
} from './item-picker.model.ts'

const labels = { none: '(None)', create: 'New…', missing: 'Missing item' }
const items = [
  { value: 'potion', label: 'Potion' },
  { value: 'coin', label: 'Coin' },
]

export default async () => {
  await describe('item-picker.model', async () => {
    await it('lists none, the items by name, then New…', async () => {
      const rows = itemPickerOptions(items, 'coin', labels)
      expect(rows.map((r) => r.label)).toStrictEqual(['(None)', 'Potion', 'Coin', 'New…'])
      expect(rows[rows.length - 1].value).toBe(NEW_ITEM_VALUE)
    })

    await it('keeps a stored id the project lost visible', async () => {
      const rows = itemPickerOptions(items, 'gone', labels)
      expect(rows.map((r) => r.value)).toStrictEqual(['', 'potion', 'coin', 'gone', NEW_ITEM_VALUE])
      expect(rows[3].label).toBe('Missing item')
    })

    await it('adds no missing row for an empty choice', async () => {
      expect(itemPickerOptions(items, '', labels).length).toBe(4)
    })

    await it('names a lost item "Missing item", never its raw id', async () => {
      expect(itemDisplayName(items, 'coin', 'Missing item')).toBe('Coin')
      expect(itemDisplayName(items, 'potion-6c6e44d0', 'Missing item')).toBe('Missing item')
      expect(itemDisplayName([], 'coin', 'Missing item')).toBe('Missing item')
    })

    await it('recognises the New… entry', async () => {
      expect(isNewItemChoice(NEW_ITEM_VALUE)).toBe(true)
      expect(isNewItemChoice('coin')).toBe(false)
    })

    await it('trims a new name and refuses empty or duplicate ones', async () => {
      expect(cleanNewItemName('  Red Potion ', items)).toBe('Red Potion')
      expect(cleanNewItemName('   ', items)).toBe(null)
      expect(cleanNewItemName('potion', items)).toBe(null)
    })

    await it('finds an item by name, case-blind', async () => {
      expect(existingItemId('COIN', items)).toBe('coin')
      expect(existingItemId('nope', items)).toBe(null)
    })
  })
}
