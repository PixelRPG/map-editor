import type { SpriteSetData } from '@pixelrpg/engine'
import { describe, expect, it } from '@gjsify/unit'

import { isCutAlike, withTagsOf } from './starter-names.model.ts'

const cut = { columns: 2, rows: 1, spriteWidth: 16, spriteHeight: 16 }
const set = (sprites: object[], more: object = {}) => ({ ...cut, ...more, sprites }) as unknown as SpriteSetData

export default async () => {
  await describe('the names of the starter in an older game', async () => {
    const starter = set([
      { id: 0, col: 0, row: 0, name: 'Tree', tags: ['tree'], collision: { kind: 'solid' } },
      { id: 1, col: 1, row: 0, tags: ['door'] },
    ])

    await it('gives a cell its name and its tags and nothing else, and leaves the game as it was', async () => {
      // Another number for the same cell: the place on the picture counts.
      const own = set([{ id: 7, col: 0, row: 0 }])
      expect(withTagsOf(own, starter).sprites).toStrictEqual([{ id: 7, col: 0, row: 0, name: 'Tree', tags: ['tree'] }])
      expect(own.sprites).toStrictEqual([{ id: 7, col: 0, row: 0 }])
    })

    await it('is the sheet itself where nothing is missing', async () => {
      const own = set([{ id: 1, col: 1, row: 0, tags: ['gate'] }], { pieces: [] })
      expect(withTagsOf(own, set(starter.sprites, { pieces: [{ col: 0, row: 0, columns: 2, rows: 1 }] })) === own).toBe(
        true,
      )
    })

    await it('keeps the tags a cell has', async () => {
      const own = set([{ id: 1, col: 1, row: 0, tags: ['gate'] }])
      expect(withTagsOf(own, starter).sprites[0].tags).toStrictEqual(['gate'])
    })

    await it('gives a better name to a cell that somebody gave words', async () => {
      const own = set([
        { id: 0, col: 0, row: 0, name: 'Plant', tags: ['mine'] },
        { id: 1, col: 1, row: 0, name: 'Door' },
      ])
      expect(withTagsOf(own, starter).sprites).toStrictEqual([
        { id: 0, col: 0, row: 0, name: 'Tree', tags: ['mine'] },
        { id: 1, col: 1, row: 0, name: 'Door', tags: ['door'] },
      ])
    })

    await it('leaves a cell without words when somebody took the last one away', async () => {
      const own = set([{ id: 1, col: 1, row: 0, tags: [] }])
      expect(withTagsOf(own, starter).sprites[0].tags).toStrictEqual([])
    })

    await it('only fits a picture that is cut the same way', async () => {
      expect(isCutAlike(set([], { margin: 0 }), starter)).toBe(true)
      expect(isCutAlike(set([], { spacing: 1 }), starter)).toBe(false)
      expect(isCutAlike(set([], { spriteWidth: 8 }), starter)).toBe(false)
    })
  })
}
