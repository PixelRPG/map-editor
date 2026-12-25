/** When the picture of the map on Game › Start is drawn anew. */

import { describe, expect, it } from '@gjsify/unit'
import type { GameProjectResource, MapData } from '@pixelrpg/engine'
import { coverKey } from './cover-key.ts'

function game() {
  const mapData = {
    id: 'village',
    name: 'Village',
    columns: 4,
    rows: 4,
    layers: [{ id: 'ground', name: 'Ground', visible: true, sprites: [{ x: 0, y: 0, spriteId: 5 }] }],
  } as unknown as MapData
  let missing = 0
  const resource = {
    path: 'game-project.json',
    maps: new Map([['village', { mapData }]]),
    missingPictures: () => Array(missing).fill({}),
  } as unknown as GameProjectResource
  return {
    mapData,
    key: () => coverKey(resource, 'village'),
    other: () => coverKey(resource, 'gone'),
    lose: () => missing++,
  }
}

export default async () => {
  await describe('the picture on the Start page', async () => {
    await it('is drawn anew after painting', async () => {
      const { mapData, key } = game()
      const before = key()
      mapData.layers[0].sprites?.push({ x: 1, y: 0, spriteSetId: 'a', spriteId: 9 })
      expect(key()).not.toBe(before)
    })

    await it('stays while only words change', async () => {
      const { mapData, key } = game()
      const before = key()
      mapData.name = 'Town'
      expect(key()).toBe(before)
    })

    await it('is drawn anew when a lost picture is back, and not at all without a map', async () => {
      const { key, other, lose } = game()
      const before = key()
      lose()
      expect(key()).not.toBe(before)
      expect(other()).toBe(null)
    })
  })
}
