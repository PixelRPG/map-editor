/**
 * The cache of finished pictures is least-recently-STORED (not -read): `set`
 * refreshes the order, `get` does not, so a read can't save an entry from
 * eviction.
 */

import { describe, expect, it } from '@gjsify/unit'

import { BakeCache } from './bake-cache.ts'

export default async () => {
  await describe('BakeCache', async () => {
    await it('misses on an unknown key', async () => {
      const cache = new BakeCache<number>(2)
      expect(cache.get('x')).toBe(undefined)
    })

    await it('stores and retrieves a value', async () => {
      const cache = new BakeCache<number>(2)
      cache.set('a', 1)
      expect(cache.get('a')).toBe(1)
      expect(cache.size).toBe(1)
    })

    await it('updates the value when an existing key is re-set', async () => {
      const cache = new BakeCache<number>(2)
      cache.set('a', 1)
      cache.set('a', 2)
      expect(cache.get('a')).toBe(2)
      expect(cache.size).toBe(1)
    })

    await it('keeps exactly maxSize entries without evicting', async () => {
      const cache = new BakeCache<number>(2)
      cache.set('a', 1)
      cache.set('b', 2)
      expect(cache.size).toBe(2)
      expect(cache.get('a')).toBe(1)
      expect(cache.get('b')).toBe(2)
    })

    await it('evicts the oldest-stored entry when exceeding maxSize', async () => {
      const cache = new BakeCache<number>(2)
      cache.set('a', 1)
      cache.set('b', 2)
      cache.set('c', 3) // size 3 > 2 → evict 'a'
      expect(cache.size).toBe(2)
      expect(cache.get('a')).toBe(undefined)
      expect(cache.get('b')).toBe(2)
      expect(cache.get('c')).toBe(3)
    })

    await it('does NOT refresh order on read (least-recently-stored, not -read)', async () => {
      const cache = new BakeCache<number>(2)
      cache.set('a', 1)
      cache.set('b', 2)
      cache.get('a') // a read must not save 'a' from eviction
      cache.set('c', 3) // evicts the oldest STORED → 'a'
      expect(cache.get('a')).toBe(undefined)
      expect(cache.get('b')).toBe(2)
      expect(cache.get('c')).toBe(3)
    })

    await it('refreshes order when re-storing a key, so it survives the next eviction', async () => {
      const cache = new BakeCache<number>(2)
      cache.set('a', 1)
      cache.set('b', 2)
      cache.set('a', 11) // re-store 'a' → now newest; 'b' is oldest
      cache.set('c', 3) // evicts the oldest STORED → 'b'
      expect(cache.get('b')).toBe(undefined)
      expect(cache.get('a')).toBe(11)
      expect(cache.get('c')).toBe(3)
    })
  })
}
