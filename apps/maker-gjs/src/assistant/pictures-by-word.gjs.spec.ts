/** The pictures of a real game that have a word. GJS only: the node target stubs `gi`. */
import { describe, expect, it, on } from '@gjsify/unit'

import { benchAt, harvestCopy } from './bench.fixture.ts'
import { picturesByWord } from './pictures-by-word.ts'
import { callTool } from './tool-list.ts'
import type { SheetOfGame } from './workbench.ts'

const TILE = 16

/** A sheet of one row, without a file. */
function sheetOf(id: string, sprites: readonly object[], more: object = {}): SheetOfGame {
  const [columns, width] = [sprites.length, sprites.length * TILE]
  const numbered = sprites.map((sprite, i) => ({ id: i, row: 0, col: i, ...sprite }))
  const data = { columns, rows: 1, spriteWidth: TILE, spriteHeight: TILE, sprites: numbered, ...more }
  return {
    id,
    data: data as unknown as SheetOfGame['data'],
    picture: { data: new Uint8Array(width * TILE * 4).fill(90), width, height: TILE },
  }
}

const ROOM = sheetOf('room', [
  { name: 'Long table', solid: true },
  { name: 'Long table', solid: true },
  { tags: ['table', 'food'] },
  { name: 'Tablecloth' },
  { tags: ['counter'], tileProperties: { walkable: false } },
  {},
])

export default async () => {
  await on('Gjs', async () => {
    await describe('looking for pictures by a word', async () => {
      await it('tells their numbers by sheet, and which of them are in the way', async () => {
        const attic = sheetOf('attic', [{ tags: ['bed'] }, { name: 'Table' }])
        expect(picturesByWord([ROOM, attic], ['table', 'Counter'], 'none')).toStrictEqual({
          text: [
            'With the word "table" or "Counter": 5 pictures.',
            'room: in the way Long table 0-1, counter 4; not in the way table/food 2.',
            'attic: not in the way Table 1.',
          ].join('\n'),
          pictures: [],
        })
      })

      await it('takes a word of several, and not a part of one', async () => {
        expect(picturesByWord([ROOM], ['long TABLE'], 'none').text).toContain(': 2 pictures.')
        expect(picturesByWord([ROOM], ['tablecloth'], 'none').text).toContain(': 1 picture.')
        expect(picturesByWord([ROOM], ['"Long  table".'], 'none').text).toContain(': 2 pictures.')
      })

      await it('finds all tiles of a large picture, where only one has the name', async () => {
        const pieces = [{ col: 0, row: 0, columns: 2, rows: 1 }]
        const sheet = sheetOf('yard', [{ name: 'Cart', tags: ['first'] }, {}, {}], { pieces })
        expect(picturesByWord([sheet], ['cart'], 'none').text).toContain('2 pictures')
      })

      await it('says which words there are where nothing has it, and leaves figures out', async () => {
        const figure = sheetOf('child', [{ tags: ['sofa'] }], { kind: 'character' })
        let said = ''
        try {
          picturesByWord([ROOM, figure], ['sofa'], 'none')
        } catch (error) {
          said = String(error)
        }
        expect(said).toContain('No picture has the word "sofa". The sheets have: table, food, counter.')
      })

      await it('shows one picture for each sheet, and for small ones all in one', async () => {
        const many = sheetOf('many', Array(100).fill({ tags: ['table'] }))
        const full = picturesByWord([ROOM, many], ['table'], 'full')
        expect(full.pictures?.length).toBe(2)
        expect(full.text).toContain('Of each sheet the first 96 are shown.')
        expect(picturesByWord([ROOM], ['table'], 'full').text.includes('are shown')).toBe(false)
        const small = picturesByWord([ROOM, many], ['table'], 'small').pictures ?? []
        expect([small.length, (small[0]?.width ?? 999) <= 512]).toStrictEqual([1, true])
      })

      await it('looks on all sheets of a game or on one, and refuses what does not go together', async () => {
        const bench = await benchAt(harvestCopy())
        const ask = async (input: object) => callTool(bench, 'look_at_pictures', input)
        const [all, one] = [await ask({ words: ['table'] }), await ask({ words: ['table'], sheet: 'hall' })]
        expect(all.text).toContain('\nhall: ')
        expect(all.text.split('\n').length).toBeGreaterThan(one.text.split('\n').length)
        expect(
          one.text
            .split('\n')
            .slice(1)
            .every((line) => line.startsWith('hall: ')),
        ).toBe(true)
        expect((await ask({ words: ['table'], sheet: 'nowhere' })).text).toContain('There is no sheet "nowhere"')
        expect((await ask({ words: ['table'], pictures: ['hall#1'] })).text).toContain('take one of the two')
        for (const words of [[], [' ']]) {
          const { text, isRefused } = await ask({ words })
          expect([isRefused, text.includes('words has to name what you look for')]).toStrictEqual([true, true])
        }
        expect((await ask({ words: ['zeppelin'] })).text).toContain('No picture has the word "zeppelin"')
      })
    })
  })
}
