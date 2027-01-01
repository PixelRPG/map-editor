import { describe, expect, it } from '@gjsify/unit'

import type { ChangedPixel } from './change.ts'
import { colourAt, type Picture, pictureOf } from './picture.ts'
import { AS_PICTURE, cellsOfStep, drawnOnStep, stepPixelsOf, stepsOfMoments, withStep } from './step-pixels.ts'

const [RED, BLUE, GREEN] = ['#d2504f', '#3a6fb0', '#4fa35a'] as const
const SIZE = { width: 4, height: 3 }

const plain = (colour: string): Picture =>
  pictureOf({ rows: Array.from({ length: SIZE.height }, () => 'g'.repeat(SIZE.width)), colours: { g: colour } })
const GRASS = plain(GREEN)
/** The grass with one pixel in another colour: a step that is easy to tell from the others. */
const dotted = (x: number): Picture => withStep(GRASS, stepPixelsOf([[x, 0, RED]], SIZE))

export default async () => {
  await describe('a step of a picture that moves', async () => {
    await it('is written in letters, only as large as what is drawn in it, and read back', async () => {
      const cells: ChangedPixel[] = [
        [2, 1, RED],
        [1, 2, null],
        [3, 2, BLUE],
        [0, 0, AS_PICTURE],
      ]
      const step = stepPixelsOf(cells, SIZE)
      const letters = Object.fromEntries(Object.entries(step.colours ?? {}).map(([letter, colour]) => [colour, letter]))
      expect([step.x, step.y, step.rows]).toStrictEqual([-1, 1, [`.${letters[RED]}.`, `-.${letters[BLUE]}`]])
      expect(cellsOfStep(step, SIZE)).toStrictEqual(cells.slice(0, 3))
      // The same pixels are the same letters for both of two people, whoever drew first.
      expect(JSON.stringify(stepPixelsOf(cells.toReversed(), SIZE))).toBe(JSON.stringify(step))
    })

    await it('says nothing where nobody drew, and is the picture itself then', async () => {
      expect(stepPixelsOf([[1, 1, AS_PICTURE]], SIZE)).toStrictEqual({})
      expect(withStep(GRASS, {}) === GRASS).toBe(true)
    })

    await it('takes more colours than there are letters', async () => {
      const wide = { width: 40, height: 40 }
      const cells = Array.from(
        { length: 1600 },
        (_, at): ChangedPixel => [at % 40, Math.floor(at / 40), `#${(at * 7919).toString(16).padStart(6, '0')}`],
      )
      const step = stepPixelsOf(cells, wide)
      expect(cellsOfStep(step, wide)).toStrictEqual(cells)
      expect(cellsOfStep(JSON.parse(JSON.stringify(step)), wide)).toStrictEqual(cells)
    })

    await it('leaves out what lies beside the picture or is no colour', async () => {
      const step = { x: -3, y: 1, colours: { a: RED, b: 'no colour' }, rows: ['aab?', 'aaaaaaaaa', 'aaa'] }
      expect(cellsOfStep(step, SIZE)).toStrictEqual([
        [0, 1, RED],
        [0, 2, RED],
        [1, 2, RED],
        [2, 2, RED],
      ])
    })

    await it('stays where it was drawn when the picture gets wider on both sides', async () => {
      for (const width of [4, 5]) {
        const step = stepPixelsOf([[1, 0, RED]], { ...SIZE, width })
        expect(cellsOfStep(step, { ...SIZE, width: width + 6 })).toStrictEqual([[4, 0, RED]])
      }
    })

    await it('goes along with the picture, except where it has a pixel of its own', async () => {
      const step = stepPixelsOf([[2, 1, RED]], SIZE)
      const shown = withStep(plain(BLUE), step)
      expect([colourAt(shown, 2, 1), colourAt(shown, 0, 0)]).toStrictEqual([RED, BLUE])
    })

    await it('gives a pixel back to the picture when it is painted as the picture is there', async () => {
      expect(
        drawnOnStep(GRASS, [
          [0, 0, GREEN],
          [1, 0, RED],
          [2, 0, null],
        ]),
      ).toStrictEqual([
        [0, 0, AS_PICTURE],
        [1, 0, RED],
        [2, 0, null],
      ])
    })
  })

  await describe('steps to draw on, out of a movement', async () => {
    const shown = (moments: Parameters<typeof stepsOfMoments>[1], most = 8) =>
      stepsOfMoments(GRASS, moments, most).map(({ ms, pixels }) => [cellsOfStep(pixels, SIZE)[0]?.[0] ?? 'picture', ms])

    await it('begin with the picture itself, wherever the movement rests', async () => {
      const moments = [
        { picture: dotted(1), ms: 100 },
        { picture: GRASS, ms: 900 },
        { picture: dotted(2), ms: 200 },
      ]
      expect(shown(moments)).toStrictEqual([
        ['picture', 900],
        [2, 200],
        [1, 100],
      ])
      // One that never rests gets the picture all the same, or there would be nowhere to draw it.
      expect(shown([moments[0], moments[2]])).toStrictEqual([
        ['picture', 100],
        [1, 100],
        [2, 200],
      ])
    })

    await it('join what looks the same', async () => {
      expect(
        shown([
          { picture: GRASS, ms: 300 },
          { picture: dotted(1), ms: 100 },
          { picture: dotted(1), ms: 100 },
          { picture: GRASS, ms: 400 },
        ]),
      ).toStrictEqual([
        ['picture', 700],
        [1, 200],
      ])
    })

    await it('are not more than fit, and take as long all together', async () => {
      const wide = pictureOf({ rows: ['g'.repeat(12)], colours: { g: GREEN } })
      const moments = Array.from({ length: 12 }, (_, x) => ({
        picture: x === 0 ? wide : withStep(wide, stepPixelsOf([[x, 0, RED]], wide)),
        ms: 100,
      }))
      const steps = stepsOfMoments(wide, moments, 8)
      expect(steps).toHaveLength(8)
      expect(steps[0].pixels).toStrictEqual({})
      expect(steps.reduce((sum, { ms }) => sum + ms, 0)).toBe(1200)
    })
  })
}
