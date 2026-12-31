import { describe, expect, it } from '@gjsify/unit'

import { PieceStore } from './piece-store.ts'

export default async () => {
  await describe('PieceStore', async () => {
    const filled = (...keys: string[]) => {
      const store = new PieceStore<string>(30)
      for (const key of keys) store.set(key, key, 10)
      return store
    }
    const left = (store: PieceStore<string>) => [...'abcdef'].filter((key) => store.has(key)).join('')

    await it('lets the longest unused piece go once there are too many', async () => {
      const store = filled('a', 'b', 'c')
      store.get('a')
      store.set('d', 'd', 10)
      expect([left(store), store.bytes]).toStrictEqual(['acd', 30])
    })

    await it('keeps what somebody shows, also where that alone is too much', async () => {
      const store = filled()
      const holder = { needs: (key: string) => key !== 'c' }
      store.hold(holder)
      for (const key of 'abcde') store.set(key, key, 10)
      expect([left(store), store.bytes]).toStrictEqual(['abde', 40])
      store.release(holder)
      store.set('f', 'f', 10)
      expect([left(store), store.bytes]).toStrictEqual(['def', 30])
    })

    await it('counts a piece that is set again once', async () => {
      const store = filled('a', 'b')
      store.set('a', 'new', 20)
      expect([store.get('a'), store.bytes]).toStrictEqual(['new', 30])
    })
  })
}
