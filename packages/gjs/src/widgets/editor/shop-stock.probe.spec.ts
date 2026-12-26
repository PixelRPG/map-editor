/** "Take the goods of another shop…" against real widgets. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

const mia = { of: 'mia', name: 'Mia', stock: [{ itemId: 'apple' }, { itemId: 'lamp' }] }
const tom = { of: 'tom', name: 'Tom', stock: [{ itemId: 'apple' }, { itemId: 'rope', price: 4 }, { itemId: 'lamp' }] }
const ann = { of: 'ann', name: 'Ann', stock: [{ itemId: 'apple' }] }

export default async () => {
  await describe('the goods of another shop', async () => {
    const probe = isGjs ? await import('./shop-stock.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: take the goods of another shop, and undo it')
      return
    }

    await it('is offered only while another shop sells something that is missing here', async () => {
      const shop = probe.openShop([mia, ann])
      expect(shop.offers()).toBe(false)
      shop.setShops([mia, ann, tom])
      expect(shop.offers()).toBe(true)
      shop.close()
    })

    await it('names the shops with what each has, and takes it with the prices in one step', async () => {
      const shop = probe.openShop([mia, ann, tom, { ...mia, mapName: 'Town' }])
      expect(shop.list()).toStrictEqual(['Tom | Rope, Lamp', 'Mia | On the map “Town”.\nLamp'])
      shop.take('Tom')
      expect(shop.stock()).toStrictEqual([{ itemId: 'apple' }, { itemId: 'rope', price: 4 }, { itemId: 'lamp' }])
      expect(shop.changes()).toBe(1)
      expect(shop.offers()).toBe(false)
      expect(shop.offer()).toBe('Added 2 things to sell')
      expect(shop.canUndo()).toBe(true)
      shop.undo()
      expect(shop.stock()).toStrictEqual([{ itemId: 'apple' }])
      expect(shop.canUndo()).toBe(false)
      expect(shop.offers()).toBe(true)
      shop.close()
    })
  })
}
