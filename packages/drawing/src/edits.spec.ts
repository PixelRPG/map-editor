import { describe, expect, it } from '@gjsify/unit'

import { DrawingProblem } from './drawing.error.ts'
import { drawing } from './drawing.ts'
import { cutOut, withBlock, withColours, withLetters, withPicture, withRows, inOneLegend } from './edits.ts'
import { pictureOf } from './picture.ts'
import { refusalOf } from './refusal.fixture.ts'

const box = drawing(['oooo', 'obbo', 'obbo', 'oooo'], { o: '#27305e', b: '#5a8ad6', w: '#ffffff' })

export default async () => {
  await describe('edits', async () => {
    await it('puts whole rows anew by their number and leaves the picture it came from', async () => {
      expect(withRows(box, { 1: 'ow bo', 3: '.oo.' }).rows).toStrictEqual(['oooo', 'owbo', 'obbo', '.oo.'])
      expect(box.rows[1]).toBe('obbo')
    })

    await it('says all that is wrong with new rows at once, by the numbers of the picture', async () => {
      const refusal = refusalOf(() => withRows(box, { 1: 'obo', 2: 'oxbo' }))
      expect(refusal?.message).toBe(
        'Row 1 has 3 letters, not 4 (1 too few): obo\n' +
          'No colour belongs to "x" in row 2, column 1. There are: o b w and . for clear.',
      )
      expect(refusalOf(() => withRows(box, { 4: 'oooo' }))?.message).toBe('There is no row 4: the rows are 0 to 3.')
    })

    await it('puts a block at its place, which wipes or keeps what is under its clear pixels', async () => {
      const place = { row: 1, column: 2 }
      expect(withBlock(box, place, ['w.', '.w']).rows).toStrictEqual(['oooo', 'obw.', 'ob.w', 'oooo'])
      expect(withBlock(box, place, ['w.', '.w'], 'keeps').rows).toStrictEqual(['oooo', 'obwo', 'obbw', 'oooo'])
    })

    await it('cuts nothing off a block that goes over the edge', async () => {
      const refusal = refusalOf(() => withBlock(box, { row: 3, column: 3 }, ['ww']))
      expect(refusal?.problem).toBe(DrawingProblem.Outside)
      expect(refusal?.message).toBe('2x1 at row 3, column 3 is not inside the picture of 4x4.')
      for (const area of [
        { row: -1, column: 0, width: 1, height: 1 },
        { row: 0, column: 0, width: 0, height: 1 },
        { row: 0, column: 0.5, width: 1, height: 1 },
      ]) {
        expect(refusalOf(() => cutOut(box, area))?.problem).toBe(DrawingProblem.Outside)
      }
    })

    await it('cuts a part out', async () => {
      expect(cutOut(box, { row: 1, column: 0, width: 2, height: 2 }).rows).toStrictEqual(['ob', 'ob'])
    })

    await it('puts another picture on it, whose letters mean something else there', async () => {
      const other = drawing(['ob', '.w'], { o: '#b32a45', b: '#5a8ad6', w: '#27305e' })
      const both = withPicture(box, { row: 1, column: 1 }, other)
      // Its `o` is a red one here, its `w` is what is called `o` here.
      expect(both.rows).toStrictEqual(['oooo', 'orbo', 'oboo', 'oooo'])
      expect(both.colours).toStrictEqual({ ...box.colours, r: '#b32a45' })
    })

    await it('keeps two letters of one colour apart', async () => {
      const eyes = drawing(['oe'], { o: '#27305e', e: '#27305e' })
      expect(withPicture(eyes, { row: 0, column: 0 }, drawing(['.o'], { o: '#27305e' })).rows).toStrictEqual(['oo'])
      expect(withPicture(eyes, { row: 0, column: 0 }, drawing(['e.'], eyes.colours)).rows).toStrictEqual(['ee'])
    })

    await it('mixes a shadow with what it falls on, and leaves it a shadow where nothing is', async () => {
      const ground = drawing(['g.'], { g: '#6fb552' })
      const shaded = withPicture(ground, { row: 0, column: 0 }, drawing(['ss'], { s: '#14322846' }))
      expect(shaded.rows.join('').length).toBe(2)
      expect([...shaded.rows[0]].map((letter) => shaded.colours[letter])).toStrictEqual(['#569146', '#14322846'])
    })

    await it('gives a letter another colour, everywhere', async () => {
      const red = withColours(box, { b: '#B32A45' })
      expect(red.rows).toStrictEqual(box.rows)
      expect(red.colours.b).toBe('#b32a45')
    })

    await it('lets letters change places, and only where it was asked', async () => {
      expect(withLetters(box, { o: 'b', b: 'o' }).rows).toStrictEqual(['bbbb', 'boob', 'boob', 'bbbb'])
      const corner = { row: 0, column: 0, width: 2, height: 2 }
      expect(withLetters(box, { o: '.' }, corner).rows).toStrictEqual(['..oo', '.bbo', 'obbo', 'oooo'])
      expect(refusalOf(() => withLetters(box, { o: 'bb' }))?.message).toBe(
        'No colour belongs to "bb". Give it one first.',
      )
    })

    await it('gives several pictures one legend, and the first one keeps its letters', async () => {
      const first = drawing(['ab'], { a: '#ff0000', b: '#0000ff' })
      const second = drawing(['ax', 'y.'], { a: '#00ff00', x: '#0000ff', y: '#ffffff' })
      const [one, other] = inOneLegend([first, second])
      expect(one.rows).toStrictEqual(['ab'])
      expect(one.colours).toStrictEqual(other.colours)
      expect(other.rows[0][1]).toBe('b')
      expect(other.rows[1]).toBe('y.')
      expect(pictureOf(other).data).toStrictEqual(pictureOf(second).data)
    })
  })
}
