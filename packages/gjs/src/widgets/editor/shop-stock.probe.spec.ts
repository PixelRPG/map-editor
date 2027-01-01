/** "Take the goods of another shop…" against real widgets. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

const mia = { of: 'mia', name: 'Mia', stock: [{ itemId: 'apple' }, { itemId: 'lamp' }] }
const tom = { of: 'tom', name: 'Tom', stock: [{ itemId: 'apple' }, { itemId: 'rope', price: 4 }, { itemId: 'lamp' }] }
const ann = { of: 'ann', name: 'Ann', stock: [{ itemId: 'apple' }] }

export default async () => {
  await describe('the greeting of a shop', async () => {
    const probe = isGjs ? await import('./shop-stock.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: write what the shopkeeper says first')
      return
    }

    await it('is written above the goods in one step, and goes without a trace when it is emptied', async () => {
      const shop = probe.openShop([])
      expect(shop.greeting()).toBe('')
      shop.greet('Fresh apples!')
      expect(shop.data()).toStrictEqual({ type: 'shop', stock: [{ itemId: 'apple' }], line: 'Fresh apples!' })
      expect([shop.changes(), shop.greeting()]).toStrictEqual([1, 'Fresh apples!'])
      shop.greet('')
      expect(shop.data()).toStrictEqual({ type: 'shop', stock: [{ itemId: 'apple' }] })
      shop.close()
    })
  })

  await describe('the order of the goods', async () => {
    const probe = isGjs ? await import('./shop-stock.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: drag goods by their handle')
      return
    }

    await it('is changed by dragging them, in one step, and what was open stays open', async () => {
      const shop = probe.openShop([], [{ itemId: 'apple' }, { itemId: 'rope', price: 4 }, { itemId: 'lamp' }])
      shop.open('Apple')
      shop.drag('Apple')
      expect(['Apple', 'Rope', 'Lamp'].map(shop.landsAt)).toStrictEqual(['nowhere', 'below', 'below'])
      expect([shop.letGoOver('Apple'), shop.changes()]).toStrictEqual([false, 0])
      expect(shop.letGoOver('Lamp')).toBe(true)
      expect(shop.stock()).toStrictEqual([{ itemId: 'rope', price: 4 }, { itemId: 'lamp' }, { itemId: 'apple' }])
      expect(['Rope', 'Lamp', 'Apple'].map(shop.isOpen)).toStrictEqual([false, false, true])
      expect(shop.changes()).toBe(1)
      shop.close()
    })
  })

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
