import { describe, expect, it } from '@gjsify/unit'
import type { GameProjectResource, SpriteSetData } from '@pixelrpg/engine'

import { namesOfPictures, roomWords } from './room-words.ts'

const sheet = {
  ...{ id: 'yard', columns: 4, rows: 2, spriteWidth: 16, spriteHeight: 16 },
  pieces: [{ col: 0, row: 0, columns: 2, rows: 2 }],
  sprites: [
    { id: 0, col: 0, row: 0 },
    { id: 1, col: 1, row: 0 },
    { id: 4, col: 0, row: 1, name: 'Old oak' },
    { id: 2, col: 2, row: 0, name: 'Bench' },
    { id: 3, col: 3, row: 0 },
  ],
} as unknown as SpriteSetData
const game = { spriteSets: new Map([['yard', { data: sheet, path: 'yard.json' }]]) } as unknown as GameProjectResource
const yard = (...ids: number[]) => ids.map((spriteId) => ({ spriteSetId: 'yard', spriteId }))

export default async () => {
  await describe('what makes room for a house', async () => {
    await it('is named once each, a tree by whichever of its tiles has a name', async () => {
      expect(namesOfPictures(game, yard(0, 1, 2, 4, 2))).toStrictEqual(['Old oak', 'Bench'])
      expect(namesOfPictures(game, [...yard(3), { spriteSetId: 'gone', spriteId: 1 }])).toStrictEqual([])
    })

    await it('is said with three names at most, and shorter where that does not fit', async () => {
      expect(roomWords(['Tree', 'Bench', 'Well', 'Fence', 'Pot'])).toStrictEqual([
        'Makes room: Tree, Bench, Well and 2 more',
        'Makes room: Tree, Bench and 3 more',
        'Makes room: Tree and 4 more',
      ])
      expect(roomWords(['Tree'])).toStrictEqual(['Makes room: Tree'])
      expect(roomWords([])).toStrictEqual([])
    })
  })
}
