import type { SpriteSetData } from '@pixelrpg/engine'
import { describe, expect, it } from '@gjsify/unit'

import { isCutAlike, starterCells, withTagsOf } from './starter-names.model.ts'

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

  await describe('what is left of the starter in a copy of its sheet', async () => {
    const cells = [0, 1, 2, 3, 4].map((col) => ({ id: col, col, row: 0 }))
    const data = { ...cut, columns: 5, spriteWidth: 2, spriteHeight: 1, sprites: cells } as unknown as SpriteSetData
    /** Each cell two pixels of one grey, `null` for nothing to see. */
    const sheet = (greys: readonly (number | null)[], more: object = {}) => ({
      data: { ...data, ...more } as SpriteSetData,
      picture: {
        data: Uint8Array.from(
          greys.flatMap((grey) => [grey, grey]).flatMap((g) => (g === null ? [0, 0, 0, 0] : [g, g, g, 255])),
        ),
        width: 10,
        height: greys.length / 5,
      },
    })
    const starter = sheet([10, 20, 30, 40, null])
    const left = (own: ReturnType<typeof sheet>) => {
      const found = starterCells(own, starter)
      return found && { same: [...found.same], wiped: [...found.wiped] }
    }

    await it('tells a cell somebody drew on from one they wiped, and counts none that was empty', async () => {
      const all = ['0,0', '1,0', '2,0', '3,0']
      expect(left(starter)).toStrictEqual({ same: all, wiped: [] })
      expect(left(sheet([11, 20, 30, 40, 50]))).toStrictEqual({ same: all.slice(1), wiped: [] })
      expect(left(sheet([null, 20, 30, 40, null]))).toStrictEqual({ same: all.slice(1), wiped: ['0,0'] })
    })

    await it('knows it again with more pictures below', async () => {
      expect(left(sheet([10, 20, 30, 40, null, 1, 2, 3, 4, 5], { rows: 2 }))?.same.length).toBe(4)
    })

    await it('does not take another sheet for it', async () => {
      expect(left(sheet([10, 20, 3, 4, null]))).toBeNull()
      expect(left(sheet([10, 20, 30, 40, null], { spacing: 1 }))).toBeNull()
    })

    await it('does not mind what colour a pixel has that nobody sees', async () => {
      const own = sheet([10, 20, 30, 40, null])
      const pixels = Uint8Array.from(starter.picture.data)
      pixels.set([9, 9, 9, 0], 32)
      const seen = starterCells({ ...own, picture: { ...own.picture, data: pixels } }, starter)
      expect([...(seen?.same ?? [])].length).toBe(4)
    })
  })
}
