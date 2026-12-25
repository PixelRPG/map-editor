import { describe, expect, it } from '@gjsify/unit'
import type { MapData } from '@pixelrpg/engine'
import { pictureMap } from './map-preview.picture.ts'

/** A map that shows `variety` different tiles. */
const map = (id: string, variety: number, visible = true): MapData => {
  const sprites = Array.from({ length: 40 }, (_, x) => ({ x, y: 0, spriteSetId: 's', spriteId: x % variety }))
  return { id, layers: [{ id: 'l', name: 'L', visible, sprites }] } as unknown as MapData
}

export default async () => {
  await describe('the picture of a game', async () => {
    await it('is the map it starts on', async () => {
      expect(pictureMap([map('a', 9), map('b', 5), map('c', 12)], 'b')?.id).toBe('b')
    })

    await it('is the one with most to see where the start is nearly bare', async () => {
      expect(pictureMap([map('meadow', 1), map('house', 5), map('village', 20)], 'meadow')?.id).toBe('village')
    })

    await it('does not count what a hidden layer has', async () => {
      expect(pictureMap([map('meadow', 2), map('hidden', 30, false)], 'meadow')?.id).toBe('meadow')
    })

    await it('is the first map where the start is gone, and none without maps', async () => {
      expect(pictureMap([map('a', 3), map('b', 3)], 'gone')?.id).toBe('a')
      expect(pictureMap([], 'a')).toBeUndefined()
    })
  })
}
