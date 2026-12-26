import { describe, expect, it } from '@gjsify/unit'
import { validateEntityDefinition } from '@pixelrpg/engine'
import {
  addStockLine,
  goodsToTake,
  hasGoods,
  moveStockLine,
  removeStockLine,
  setStockItem,
  setStockPrice,
  stockOf,
  stockPriceShown,
  withoutGoods,
} from './shop-stock.model.ts'

export default async () => {
  await describe('shop stock model', async () => {
    await it('reads a stock list and treats anything else as empty', async () => {
      expect(stockOf({ type: 'shop', stock: [{ itemId: 'a', price: 3 }] })).toStrictEqual([{ itemId: 'a', price: 3 }])
      expect(stockOf({ type: 'shop' })).toStrictEqual([])
      expect(stockOf({ type: 'shop', stock: 'x' })).toStrictEqual([])
    })

    await it('adds an empty line without touching the input', async () => {
      const input = [{ itemId: 'a' }]
      expect(addStockLine(input)).toStrictEqual([{ itemId: 'a' }, { itemId: '' }])
      expect(input).toStrictEqual([{ itemId: 'a' }])
    })

    await it('removes and moves lines', async () => {
      const list = [{ itemId: 'a' }, { itemId: 'b' }, { itemId: 'c' }]
      expect(removeStockLine(list, 1).map((l) => l.itemId)).toStrictEqual(['a', 'c'])
      expect(moveStockLine(list, 2, 0).map((l) => l.itemId)).toStrictEqual(['c', 'a', 'b'])
      expect(moveStockLine(list, 9, 0)).toStrictEqual(list)
    })

    await it('takes from another shop what is missing here, with its price and each once', async () => {
      const mine = [{ itemId: 'a', price: 9 }, { itemId: '' }]
      const theirs = [{ itemId: 'b', price: 3 }, { itemId: 'a', price: 1 }, { itemId: '' }, { itemId: 'c' }]
      const gone = { itemId: 'gone' }
      const taken = goodsToTake(mine, [...theirs, gone, { itemId: 'b', price: 5 }], (id) => id !== 'gone')
      expect(taken).toStrictEqual([{ itemId: 'b', price: 3 }, { itemId: 'c' }])
      expect(goodsToTake([...mine, ...taken], theirs, () => true)).toStrictEqual([])
    })

    await it('gives back only the lines nobody changed since', async () => {
      const taken = [{ itemId: 'b', price: 3 }, { itemId: 'c' }]
      const now = [{ itemId: 'a', price: 9 }, { itemId: 'b', price: 4 }, { itemId: 'c' }]
      expect(hasGoods(now, taken)).toBe(true)
      expect(withoutGoods(now, taken)).toStrictEqual([
        { itemId: 'a', price: 9 },
        { itemId: 'b', price: 4 },
      ])
      expect(hasGoods(withoutGoods(now, taken), taken)).toBe(false)
    })

    await it('swaps the item and keeps the price', async () => {
      expect(setStockItem([{ itemId: 'a', price: 4 }], 0, 'b')).toStrictEqual([{ itemId: 'b', price: 4 }])
    })

    await it('drops the price key for 0, so the item charges its own', async () => {
      expect(setStockPrice([{ itemId: 'a' }], 0, 7)).toStrictEqual([{ itemId: 'a', price: 7 }])
      expect(setStockPrice([{ itemId: 'a', price: 7 }], 0, 0)).toStrictEqual([{ itemId: 'a' }])
      expect(stockPriceShown({ itemId: 'a' })).toBe(0)
      expect(stockPriceShown({ itemId: 'a', price: 7 })).toBe(7)
    })

    await it('adds a line the project can be saved with', async () => {
      const stock = addStockLine([])
      expect(validateEntityDefinition({ id: 's', name: 's', components: [{ type: 'shop', stock }] })).toStrictEqual([])
    })
  })
}
