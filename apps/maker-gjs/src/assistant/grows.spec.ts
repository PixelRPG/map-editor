import { describe, expect, it } from '@gjsify/unit'

import { planOfPicture } from '../services/growing-picture.ts'
import { Asked } from './asked.ts'
import { edgeWords, growsAsked, growsWords, sizesOf } from './grows.ts'

/** Four columns and five rows of tiles, the upper two above the hero. */
const HUT = { columns: 4, rows: 5, above: 2 }
const read = (grows: unknown, paper = HUT) => growsAsked(new Asked({ grows }, ['grows']), paper)
const why = (grows: unknown): string => {
  try {
    read(grows)
    return 'taken'
  } catch (error) {
    return (error as Error).message
  }
}

export default async () => {
  await describe('what grows of a paper', async () => {
    await it('is read in every form somebody writes it', async () => {
      for (const wider of ['column 1-2', 'columns 1 to 2', '1-2', '1, 2', 'column 1 and column 2', [1, 2], '2-1']) {
        expect(read({ wider })).toStrictEqual({ wider: [1, 2] })
      }
      expect(read({ wider: 1, taller: 'row 3' })).toStrictEqual({ wider: [1], taller: [3] })
      expect(read({ wider: 'column 1 3', door: 'column 2 row 4' })).toStrictEqual({
        wider: [1, 3],
        door: { x: 2, y: 4 },
      })
      expect(read({ taller: 'rows 2-3', door: 'row 4 column 2' }).door).toStrictEqual({ x: 2, y: 4 })
    })

    await it('is refused with the right form, or with what the paper has', async () => {
      expect(why({})).toBe('grows needs "wider", as "column 1-2", or "taller", as "row 2", or both.')
      expect(why({ wider: 'row 2' })).toBe(
        'grows.wider is "row 2", and it takes columns of tiles, counted from 0: "column 1-2", or "column 1 3" for two apart.',
      )
      expect(why({ taller: 'middle' })).toContain('it takes rows of tiles, counted from 0: "row 2"')
      expect(why({ wider: 'column 3-4' })).toBe(
        'grows.wider names column 4, and this paper has columns 0 to 3 of tiles.',
      )
      expect(why({ width: '2' })).toContain(
        'There is no "grows.width". There are: wider, taller, door, windows, colours.',
      )
      expect(why({ wider: 1, door: 'left' })).toContain('grows.door: expected "row 3 column 4", not "left"')
      expect(why({ wider: 1, door: 'column 2 row 5' })).toContain('this paper has rows 0 to 4 of tiles')
      expect(why({ wider: 1, door: 'column 2 row 1' })).toContain('above the hero')
      // Its drawing would be there as often as the column.
      expect(why({ wider: '1-2', door: 'column 2 row 4' })).toContain('column 2 repeats, and its door with it')
      expect(why({ taller: 4, door: 'column 2 row 4' })).toContain('row 4 repeats, and its door with it')
    })

    await it('is told back in words', async () => {
      expect(growsWords({ wider: [1, 2] })).toBe('wider by columns 1-2')
      expect(growsWords({ wider: [1, 3], taller: [2] })).toBe('wider by columns 1 and 3 and taller by row 2')
      expect(growsWords({ taller: [2, 3] })).toBe('taller by rows 2-3 in turn')
    })
  })

  await describe('a paper in its next size', async () => {
    // Three tiles of 2x2 beside each other: a post, a rail, a post.
    const fence = { rows: ['p..ppp', 'prrrrp'], colours: { p: '#111111', r: '#222222' } }
    const plan = (grows: object) => planOfPicture({ columns: 3, rows: 1, above: 0 }, grows)

    await it('has the columns in once more, in the letters of the paper', async () => {
      const { drawing, size } = sizesOf(fence, plan({ wider: [1] })).next
      expect(size).toBe('4x1')
      expect(drawing.rows).toStrictEqual(['p..p.ppp', 'prrrrrrp'])
    })

    await it('says where its edges jump, and nothing where it goes on as on the paper', async () => {
      // The upper line begins empty and ends in a rail.
      const torn = { ...fence, rows: ['p..rpp', 'prrrrp'] }
      expect(edgeWords(torn, plan({ wider: [1] }))).toStrictEqual([
        'column 1 beside column 1: 1 of 2 pixels at the edge jump, row 0 of the paper',
      ])
      expect(edgeWords({ ...fence, rows: ['p....p', 'prrrrp'] }, plan({ wider: [1] }))).toStrictEqual([])
      // A post at the end of the rail has the next rail beside it on the paper already.
      expect(edgeWords({ ...fence, rows: ['p....p', 'prrprp'] }, plan({ wider: [1] }))).toStrictEqual([])
    })

    await it('grows upwards the same way, with every row that comes in', async () => {
      const wall = { rows: ['aa', 'aa', 'bb', 'bc', 'cc', 'cc'], colours: { a: '#111111', b: '#222222', c: '#333333' } }
      const high = planOfPicture({ columns: 1, rows: 3, above: 1 }, { taller: [1] })
      expect(sizesOf(wall, high).next.drawing.rows).toStrictEqual(['aa', 'aa', 'bb', 'bc', 'bb', 'bc', 'cc', 'cc'])
      expect(edgeWords(wall, high)).toStrictEqual([
        'row 1 below row 1: 1 of 2 pixels at the edge jump, column 1 of the paper',
      ])
    })
  })
}
