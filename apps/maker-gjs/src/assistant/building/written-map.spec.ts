import { describe, expect, it } from '@gjsify/unit'

import { areaWords, lettersWritten, originsIn, tileAsked, tilesOfShape } from './written-map.ts'

const MAP = { left: 0, top: 0, columns: 20 }
const told = (rows: readonly string[], from?: { x: number; y: number }) =>
  lettersWritten({ rows, from, map: MAP }, 'block').map(({ letter, x, y }) => `${letter}${x},${y}`)
const refused = (work: () => unknown) => {
  try {
    work()
    return ''
  } catch (error) {
    return String((error as Error).message)
  }
}
const names = (tiles: readonly { x: number; y: number }[]) => tiles.map(({ x, y }) => `${x},${y}`).join(' ')

export default async () => {
  await describe('a map somebody wrote', async () => {
    await it('is read from its first letter on, or by its numbers', async () => {
      expect(told(['ab', 'c'], { x: 4, y: 3 })).toStrictEqual(['a4,3', 'b5,3', 'c4,4'])
      expect(told(['    9        17', ' 8| abcdefgh ij', '10| k']).join(' ')).toBe(
        'a9,8 b10,8 c11,8 d12,8 e13,8 f14,8 g15,8 h16,8 i17,8 j18,8 k9,10',
      )
      expect(told(['\n    9\n 8| ab\n']).join(' ')).toBe('a9,8 b10,8')
      // Somebody who took the gaps out.
      expect(told(['8| abcdefghij'], { x: 9, y: 8 }).at(-1)).toBe('j18,8')
    })

    await it('has to say where it is', async () => {
      expect(refused(() => told(['ab']))).toContain('needs "at"')
      expect(refused(() => told(['8| ab']))).toContain('numbers of the columns')
      expect(refused(() => told(['    9', ' 8| ab'], { x: 9, y: 7 }))).toContain('row 7 column 9')
      expect(refused(() => told(['    9', ' 8| ab', 'cd']))).toContain('without a number')
      expect(told(['a'.repeat(20)]).length).toBe(20)
    })

    await it('takes rows and columns in either order, for they have their names', async () => {
      expect(tileAsked('row 3 column 4', 'at')).toStrictEqual({ x: 4, y: 3 })
      expect(tileAsked('column 4 row 3', 'at')).toStrictEqual({ x: 4, y: 3 })
      expect(names(tilesOfShape('row 3-4 column 7'))).toBe('7,3 7,4')
      expect(names(tilesOfShape('columns 7-8, rows 3'))).toBe('7,3 8,3')
      expect(names(tilesOfShape('dots row 5 column 3 7'))).toBe('3,5 7,5')
      expect(names(tilesOfShape('Rows 3-4, column 7 row 9 columns 1 2'))).toBe('7,3 7,4 1,9 2,9')
    })

    await it('tells a place in both ways', async () => {
      expect(areaWords(tilesOfShape('row 3-8 column 4-11'))).toBe('row 3-8 column 4-11 (4,3 to 11,8)')
      expect(areaWords([{ x: 4, y: 3 }])).toBe('row 3 column 4 (4,3)')
    })

    await it('puts a picture where its tiles are marked, once for each whole one', async () => {
      const tree = { columns: 2, rows: 3 }
      const marked = (...shapes: string[]) => names(originsIn(shapes.flatMap(tilesOfShape), tree))
      expect(marked('row 2 column 5')).toBe('5,2')
      expect(marked('row 2-4 column 5-6')).toBe('5,2')
      expect(marked('row 2-5 column 5-9')).toBe('5,2 7,2')
      expect(marked('row 2 column 5', 'row 2 column 8')).toBe('5,2 8,2')
      expect(marked('row 2 column 5-9')).toBe('5,2 7,2')
    })
  })
}
