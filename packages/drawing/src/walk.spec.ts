import { describe, expect, it } from '@gjsify/unit'

import { DrawingProblem } from './drawing.error.ts'
import { drawing, sizeOf } from './drawing.ts'
import { cutOut } from './edits.ts'
import { refusalOf } from './refusal.fixture.ts'
import { mirrored } from './turns.ts'
import { walkingPictures, walkingPicturesCut, walkSheet } from './walk.ts'

const C = { o: '#27305e', b: '#5a8ad6', w: '#ffffff' }
const withFeet = drawing(['......', '.oooo.', '.obbo.', '.o..w.'], C)
const withLegs = drawing(['........', '..oooo..', '..obbo..', '..oowo..', '..oo.w..'], C)

export default async () => {
  await describe('a walk', async () => {
    await it('lifts the body and leaves one foot on the ground', async () => {
      const [standing, first, second] = walkingPictures(withFeet, 'down')
      expect(standing).toStrictEqual(withFeet)
      expect(first.rows).toStrictEqual(['.oooo.', '.obbo.', '.o....', '.o....'])
      expect(second.rows).toStrictEqual(['.oooo.', '.obbo.', '....w.', '....w.'])
    })

    await it('lets the other leg hang with the body', async () => {
      const [, first] = walkingPictures(withLegs, 'up', 2)
      expect(first.rows).toStrictEqual(['..oooo..', '..obbo..', '..oowo..', '..oo.w..', '..oo....'])
    })

    await it('moves the legs apart and together where one sees it from the side', async () => {
      const [, apart, together] = walkingPictures(withLegs, 'left', 2)
      expect(apart.rows.slice(2)).toStrictEqual(['.oo..wo.', '.oo..wo.', '.oo...w.'])
      expect(together.rows.slice(2)).toStrictEqual(['...oo...', '...oo...', '...oo...'])
    })

    await it('puts all twelve in one row, the right side mirrored from the left', async () => {
      const sheet = walkSheet({ up: withFeet, down: withFeet, left: withFeet })
      expect(sizeOf(sheet)).toStrictEqual({ width: 72, height: 4 })
      const picture = (at: number) => cutOut(sheet, { row: 0, column: at * 6, width: 6, height: 4 })
      expect(picture(4).rows).toStrictEqual(walkingPictures(withFeet, 'down')[1].rows)
      expect([9, 10, 11].map((at) => picture(at).rows)).toStrictEqual([6, 7, 8].map((at) => mirrored(picture(at)).rows))
      const own = walkSheet({ up: withFeet, down: withFeet, left: withFeet, right: withFeet })
      expect(own.rows[3].slice(54, 60)).toBe('.o..w.')
    })

    await it('takes pictures whose letters mean different colours', async () => {
      const up = drawing(withFeet.rows, { ...C, o: '#b32a45' })
      const sheet = walkSheet({ up, down: withFeet, left: withFeet })
      expect([sheet.rows[1][1], sheet.rows[1][19]].map((letter) => sheet.colours[letter])).toStrictEqual([
        '#b32a45',
        '#27305e',
      ])
    })

    await it('hops on a foot of one pixel', async () => {
      const [, first, second] = walkingPictures(drawing(['...', '.o.', '.b.'], C), 'down')
      expect([first.rows, second.rows]).toStrictEqual([
        ['.o.', '.b.', '.b.'],
        ['.o.', '.b.', '.b.'],
      ])
    })

    await it('cuts the top row off where a figure has no room above', async () => {
      const tall = drawing(withFeet.rows.slice(1), C)
      const [standing, first, second] = walkingPicturesCut(tall, 'down')
      expect(standing).toStrictEqual(tall)
      expect([first.rows, second.rows]).toStrictEqual([
        ['.obbo.', '.o....', '.o....'],
        ['.obbo.', '....w.', '....w.'],
      ])
      // Where there is room nothing is lost.
      expect(walkingPicturesCut(withLegs, 'left', 2)).toStrictEqual(walkingPictures(withLegs, 'left', 2))
    })

    await it('says why a figure cannot walk', async () => {
      const tall = refusalOf(() => walkingPictures(drawing(['oo', 'oo'], C), 'down'))
      expect(tall?.problem).toBe(DrawingProblem.Walk)
      expect(tall?.message).toBe(
        'The figure begins in row 0. Leave that row free: it goes up by one pixel at each step.',
      )
      expect(refusalOf(() => walkingPictures(withFeet, 'down', 3))?.message).toBe(
        'The figure is 3 rows high: its legs can be 1 to 2 of them, not 3.',
      )
      expect(refusalOf(() => walkingPictures(drawing(['..'], C), 'down'))?.problem).toBe(DrawingProblem.Walk)
    })
  })
}
