import { describe, expect, it } from '@gjsify/unit'

import { cleanNewItemName, existingItemId, itemDisplayName, itemsLike } from './item-picker.model.ts'

const items = [
  { value: 'potion', label: 'Potion' },
  { value: 'coin', label: 'Coin' },
]

export default async () => {
  await describe('item-picker.model', async () => {
    await it('names a lost item "Missing item", never its raw id', async () => {
      expect(itemDisplayName(items, 'coin', 'Missing item')).toBe('Coin')
      expect(itemDisplayName(items, 'potion-6c6e44d0', 'Missing item')).toBe('Missing item')
      expect(itemDisplayName([], 'coin', 'Missing item')).toBe('Missing item')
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

    await it('counts only a weapon as the weapon of that name', async () => {
      const axe = { value: 'axe', label: 'Axe', isWeapon: true }
      expect(itemsLike([...items, axe], true)).toStrictEqual([axe])
      expect(itemsLike(items, false)).toStrictEqual(items)
    })
  })
}
