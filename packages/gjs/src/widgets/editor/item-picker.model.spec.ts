import { describe, expect, it } from '@gjsify/unit'

import {
  cleanNewItemName,
  existingItemId,
  isUnseenOn,
  itemDisplayName,
  itemsFor,
  itemsLike,
} from './item-picker.model.ts'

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

    await it('offers what is for that place, and keeps what somebody has on that is for another one by now', async () => {
      const [hat, twig] = [
        { value: 'hat', label: 'Hat', slot: 'head' as const },
        { value: 'twig', label: 'Twig', slot: 'hand' as const },
      ]
      const all = [...items, hat, twig]
      expect(itemsFor(all, 'hand', '')).toStrictEqual([twig])
      expect(itemsFor(all, 'hand', 'hat')).toStrictEqual([hat, twig])
      expect(itemsFor(items, 'hand', '')).toStrictEqual([])
      expect(itemsLike(all, false, 'head')).toStrictEqual([hat])
    })

    await it('knows on whom clothes are not seen, and that a hat and what is held always are', async () => {
      const apron = { value: 'apron', label: 'Apron', drawnFor: ['granny'] }
      const unseen = (slot: 'hand' | 'head' | 'body' | 'charm', figure?: string) => isUnseenOn(apron, slot, figure)
      expect([unseen('body', 'granny'), unseen('body', 'mayor'), unseen('charm', 'mayor')]).toStrictEqual([
        false,
        true,
        true,
      ])
      expect([unseen('hand', 'mayor'), unseen('head', 'mayor'), unseen('body')]).toStrictEqual([false, false, true])
      expect(isUnseenOn(undefined, 'body', 'mayor')).toBe(false)
    })
  })
}
