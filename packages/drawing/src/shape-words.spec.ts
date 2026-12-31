import { describe, expect, it } from '@gjsify/unit'

import { DrawingProblem } from './drawing.error.ts'
import { boxPlaces, ellipsePlaces, lineBetween } from './places.ts'
import { refusalOf } from './refusal.fixture.ts'
import { placesOf } from './shape-words.ts'

export default async () => {
  await describe('shapes in words', async () => {
    await it('reads boxes and ovals, full and as an outline', async () => {
      const area = { row: 2, column: 7, width: 5, height: 4 }
      expect(placesOf('box row 2-5 column 7-11')).toStrictEqual(boxPlaces(area))
      expect(placesOf('oval row 2-5 column 7-11')).toStrictEqual(ellipsePlaces(area))
      expect(placesOf(' oval  outline row 2-5 column 7-11 ')).toStrictEqual(ellipsePlaces(area, 'outline'))
      expect(placesOf('box row 3 column 4')).toStrictEqual([{ row: 3, column: 4 }])
    })

    await it('lets a shape begin outside of the picture', async () => {
      expect(placesOf('box row -1-0 column -2')).toStrictEqual([
        { row: -1, column: -2 },
        { row: 0, column: -2 },
      ])
    })

    await it('reads a line over several points, with each pixel once', async () => {
      const [from, corner] = [
        { row: 0, column: 0 },
        { row: 0, column: 3 },
      ]
      const line = placesOf('line row 0 column 0 to row 0 column 3 to row 2 column 3')
      expect(line.slice(0, 4)).toStrictEqual(lineBetween(from, corner))
      expect(line.length).toBe(6)
    })

    await it('fills a polygon up to its lines', async () => {
      const triangle = placesOf('polygon row 0 column 2 to row 2 column 0 to row 2 column 4')
      const inRow = (row: number) => triangle.filter((place) => place.row === row).map(({ column }) => column)
      expect([0, 1, 2].map((row) => inRow(row).sort())).toStrictEqual([[2], [1, 2, 3], [0, 1, 2, 3, 4]])
    })

    await it('reads single pixels and runs of them', async () => {
      expect(placesOf('dots row 5 column 3-5 9').map(({ column }) => column)).toStrictEqual([3, 4, 5, 9])
    })

    await it('reads dots in several rows, and rows of them', async () => {
      const told = (words: string) => placesOf(words).map(({ row, column }) => `${row},${column}`)
      expect(told('dots row 11 column 31 row 14 column 31-32 40')).toStrictEqual(['11,31', '14,31', '14,32', '14,40'])
      expect(told('dots row 18-20 column 20')).toStrictEqual(['18,20', '19,20', '20,20'])
      expect(told('dots row 1 column 2, 4, row 3 column 5')).toStrictEqual(['1,2', '1,4', '3,5'])
      expect(refusalOf(() => placesOf('dots row 1 column 2 row 3'))?.problem).toBe(DrawingProblem.Shape)
    })

    await it('refuses what is far larger than any picture before it makes a single pixel', async () => {
      for (const words of [
        'oval row 0-99999999 column 0-99999999',
        'line row 0 column 0 to row 0 column -99999999',
        'polygon row 0 column 0 to row 99999999 column 0 to row 0 column 9',
        'dots row 0 column 0-99999999',
      ]) {
        expect(refusalOf(() => placesOf(words))?.message).toBe(
          `"${words}" is too large. 99999999 is far outside of any picture: rows and columns go up to 512.`,
        )
      }
      expect(placesOf('line row 0 column -512 to row 0 column 512').length).toBe(1025)
    })

    await it('shows how to write one when it does not understand', async () => {
      const refusal = refusalOf(() => placesOf('oval 2-17 7-23'))
      expect(refusal?.problem).toBe(DrawingProblem.Shape)
      expect(refusal?.message.startsWith('"oval 2-17 7-23" is no shape. Write one like "oval row 2-17')).toBe(true)
      expect(refusalOf(() => placesOf('box row 9-2 column 1'))?.message).toBe(
        '"9-2" in "box row 9-2 column 1" runs backwards. Write 2-9.',
      )
    })
  })
}
