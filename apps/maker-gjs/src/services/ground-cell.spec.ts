import { describe, expect, it } from '@gjsify/unit'
import type { MapData } from '@pixelrpg/engine'

import { layInstead, liesOnTop } from './ground-cell.ts'

const CELL = { layerId: 'ground', tileX: 2, tileY: 1 }
const FLOWER = { spriteSetId: 'garden', spriteId: 7 }
const OWN = { spriteSetId: 'garden', spriteId: 40 }

const field = () =>
  ({
    layers: [
      {
        id: 'ground',
        sprites: [
          { x: 1, y: 1, spriteSetId: 'garden', spriteId: 7 },
          { x: 2, y: 1, spriteSetId: 'garden', spriteId: 1 },
          { x: 2, y: 1, spriteSetId: 'garden', spriteId: 7, solid: true, animationId: 'sway' },
        ],
      },
      { id: 'above', sprites: [{ x: 2, y: 1, spriteSetId: 'garden', spriteId: 9 }] },
    ],
  }) as unknown as MapData

export default async () => {
  await describe('a picture of its own for one cell of the ground', async () => {
    await it('lies where the old one lay, with its wall, over the same ground', async () => {
      const step = layInstead(field(), CELL, FLOWER, OWN)
      expect(step?.payload).toStrictEqual({
        layerId: 'ground',
        label: { verb: 'paint' },
        cells: [
          {
            tileX: 2,
            tileY: 1,
            sprites: [
              { spriteSetId: 'garden', spriteId: 1 },
              { spriteSetId: 'garden', spriteId: 40, solid: true },
            ],
            previousSprites: [
              { spriteSetId: 'garden', spriteId: 1 },
              { spriteSetId: 'garden', spriteId: 7, solid: true, animationId: 'sway' },
            ],
          },
        ],
      })
    })

    await it('changes nothing when something else lies there by now', async () => {
      const map = field()
      map.layers[0].sprites?.pop()
      expect(liesOnTop(map, CELL, FLOWER)).toBe(false)
      expect(layInstead(map, CELL, FLOWER, OWN)).toBe(null)
      expect(layInstead(field(), { ...CELL, layerId: 'gone' }, FLOWER, OWN)).toBe(null)
      expect(layInstead(field(), { ...CELL, tileX: 5 }, FLOWER, OWN)).toBe(null)
    })
  })
}
