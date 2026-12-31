import { describe, expect, it } from '@gjsify/unit'
import type { MapData } from '@pixelrpg/engine'

import { type GroundCell, layInstead, liesOnTop, tilesStanding } from './ground-cell.ts'

const CELL = { layerId: 'ground', tileX: 2, tileY: 1 }
const FLOWER = { spriteSetId: 'garden', spriteId: 7 }
const OWN = { spriteSetId: 'garden', spriteId: 40 }

const exchange = (cell: GroundCell) => [{ cell, before: FLOWER, now: OWN }]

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

/** Its crown is the first, the trunk below it another row of the sheet. */
const TREE = { spriteSetId: 'garden', spriteIds: [2, 10], columns: 1 }
const TRUNK = { layerId: 'ground', tileX: 2, tileY: 2 }
const forest = (): MapData =>
  ({
    layers: [
      { id: 'ground', sprites: [{ x: 2, y: 2, spriteSetId: 'garden', spriteId: 10 }] },
      {
        id: 'above',
        sprites: [
          { x: 2, y: 1, spriteSetId: 'garden', spriteId: 2 },
          { x: 2, y: 1, spriteSetId: 'garden', spriteId: 3 },
        ],
      },
    ],
  }) as unknown as MapData

export default async () => {
  await describe('a picture of its own for one cell of the ground', async () => {
    await it('lies where the old one lay, with its wall, over the same ground', async () => {
      const step = layInstead(field(), exchange(CELL))
      expect(step?.payload).toStrictEqual({
        layerId: 'ground',
        label: { verb: 'paint' },
        cells: [
          {
            layerId: 'ground',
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
      expect(layInstead(map, exchange(CELL))).toBe(null)
      expect(layInstead(field(), exchange({ ...CELL, layerId: 'gone' }))).toBe(null)
      expect(layInstead(field(), exchange({ ...CELL, tileX: 5 }))).toBe(null)
    })

    await it('is a whole tree, trunk and crown, whatever layers they are on', async () => {
      const map = forest()
      const tiles = tilesStanding(map, TRUNK, { spriteSetId: 'garden', spriteId: 10 }, TREE)
      const above = { layerId: 'above', tileX: 2, tileY: 1 }
      expect(tiles).toStrictEqual([
        { cell: above, at: 0 },
        { cell: TRUNK, at: 1 },
      ])
      const step = layInstead(
        map,
        tiles.map(({ cell, at }) => ({
          cell,
          before: { spriteSetId: 'garden', spriteId: TREE.spriteIds[at] },
          now: { spriteSetId: 'mine', spriteId: at },
        })),
      )
      expect(step?.payload.cells.map(({ layerId, sprites }) => [layerId, sprites])).toStrictEqual([
        // A bird sat on the crown, and still does.
        [
          'above',
          [
            { spriteSetId: 'mine', spriteId: 0 },
            { spriteSetId: 'garden', spriteId: 3 },
          ],
        ],
        ['ground', [{ spriteSetId: 'mine', spriteId: 1 }]],
      ])
    })

    await it('is the whole of a wide one from its right side as well', async () => {
      const map = forest()
      const tile = (x: number, spriteId: number) => ({ x, y: 4, spriteSetId: 'garden', spriteId })
      map.layers[0].sprites = [tile(5, 20), tile(6, 21), tile(7, 20)]
      const wall = { spriteSetId: 'garden', spriteIds: [20, 21], columns: 2 }
      const [left, right] = [5, 6].map((tileX) => ({ layerId: 'ground', tileX, tileY: 4 }))
      expect(tilesStanding(map, right, { spriteSetId: 'garden', spriteId: 21 }, wall)).toStrictEqual([
        { cell: left, at: 0 },
        { cell: right, at: 1 },
      ])
    })

    await it('is a part of it where only that stands, or can be changed', async () => {
      const locked = forest()
      locked.layers[1].locked = true
      const alone = forest()
      alone.layers[1].sprites = [{ x: 3, y: 1, spriteSetId: 'garden', spriteId: 2 }]
      for (const map of [locked, alone]) {
        expect(tilesStanding(map, TRUNK, { spriteSetId: 'garden', spriteId: 10 }, TREE)).toStrictEqual([
          { cell: TRUNK, at: 1 },
        ])
      }
    })
  })
}
