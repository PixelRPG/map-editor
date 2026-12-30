import { describe, expect, it } from '@gjsify/unit'

import { DrawingProblem } from './drawing.error.ts'
import { clearDrawing, drawing, sizeOf } from './drawing.ts'
import { refusalOf } from './refusal.fixture.ts'

const colours = { o: '#27305E', w: '#ffffffff', s: '#14322846' }

export default async () => {
  await describe('drawing', async () => {
    await it('takes rows as somebody writes them, with blanks between the letters', async () => {
      expect(drawing(['oo.. ..oo', 'o w s w o . . .'], colours)).toStrictEqual({
        rows: ['oo....oo', 'owswo...'],
        colours: { o: '#27305e', w: '#ffffff', s: '#14322846' },
      })
    })

    await it('refuses a row of another length and names its number, both lengths and the row', async () => {
      const refusal = refusalOf(() => drawing(['oooo', 'ooo', 'oooo', 'ooooow'], colours))
      expect(refusal?.problem).toBe(DrawingProblem.RowLength)
      expect(refusal?.message).toBe(
        'Row 1 has 3 letters, not 4 (1 too few): ooo\nRow 3 has 6 letters, not 4 (2 too many): ooooow',
      )
    })

    await it('goes by the size that was asked for, not by what most rows have', async () => {
      const refusal = refusalOf(() => drawing(['ooo', 'ooo', 'oooo'], colours, { width: 4, height: 3 }))
      expect(refusal?.message.split('\n').length).toBe(2)
      const short = refusalOf(() => drawing(['oooo', 'oooo'], colours, { width: 4, height: 3 }))
      expect(short?.message).toBe('There are 2 rows, not 3.')
    })

    await it('names only the first of many wrong rows', async () => {
      const refusal = refusalOf(() => drawing(new Array(12).fill('ooo'), colours, { width: 4, height: 12 }))
      expect(refusal?.message.split('\n').at(-1)).toBe('and 4 more')
    })

    await it('refuses a letter without a colour and says where it is', async () => {
      const refusal = refusalOf(() => drawing(['ooo', 'oxo'], colours))
      expect(refusal?.problem).toBe(DrawingProblem.Letter)
      expect(refusal?.message).toBe('No colour belongs to "x" in row 1, column 1. There are: o w s and . for clear.')
    })

    await it('refuses what cannot stand for a colour, and what is none', async () => {
      for (const letter of ['.', '|', 'oo', ' ', 'ä']) {
        expect(refusalOf(() => drawing(['.'], { [letter]: '#000000' }))?.problem).toBe(DrawingProblem.Letter)
      }
      for (const colour of ['red', '#fff', '#12345g', '']) {
        expect(refusalOf(() => drawing(['.'], { o: colour }))?.problem).toBe(DrawingProblem.Colour)
      }
    })

    await it('is no picture without a pixel', async () => {
      expect(refusalOf(() => drawing([], colours))?.problem).toBe(DrawingProblem.RowCount)
      expect(refusalOf(() => drawing(['', ''], colours))?.problem).toBe(DrawingProblem.RowCount)
    })

    await it('begins with an empty picture', async () => {
      const empty = clearDrawing({ width: 3, height: 2 })
      expect(empty.rows).toStrictEqual(['...', '...'])
      expect(sizeOf(empty)).toStrictEqual({ width: 3, height: 2 })
    })
  })
}
