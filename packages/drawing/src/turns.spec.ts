import { describe, expect, it } from '@gjsify/unit'

import { DrawingProblem } from './drawing.error.ts'
import { drawing } from './drawing.ts'
import { refusalOf } from './refusal.fixture.ts'
import { drawingOf, pictureOf } from './picture.ts'
import { mirrored, mirroredPicture, shifted, turned, withMirroredHalf } from './turns.ts'

const colours = { a: '#b32a45', b: '#5a8ad6', c: '#f8c832' }
const flag = drawing(['ab.', '..c'], colours)

export default async () => {
  await describe('turns', async () => {
    await it('mirrors sideways and upside down', async () => {
      expect(mirrored(flag).rows).toStrictEqual(['.ba', 'c..'])
      expect(mirrored(flag, 'upside-down').rows).toStrictEqual(['..c', 'ab.'])
    })

    await it('makes a whole picture of a left half', async () => {
      expect(withMirroredHalf(flag).rows).toStrictEqual(['ab..ba', '..cc..'])
    })

    await it('turns clockwise, and back', async () => {
      expect(turned(flag).rows).toStrictEqual(['.a', '.b', 'c.'])
      expect(turned(flag, 2).rows).toStrictEqual(['c..', '.ba'])
      expect(turned(turned(flag), -1)).toStrictEqual(flag)
      expect(turned(flag, 4)).toStrictEqual(flag)
    })

    await it('moves a picture on its ground', async () => {
      const small = drawing(['...', '.a.', '...'], colours)
      expect(shifted(small, { right: 1, down: -1 }).rows).toStrictEqual(['..a', '...', '...'])
      expect(shifted(small, {}).rows).toStrictEqual(small.rows)
    })

    await it('refuses to lose pixels, and says how many', async () => {
      const refusal = refusalOf(() => shifted(flag, { right: 1 }))
      expect(refusal?.problem).toBe(DrawingProblem.Outside)
      expect(refusal?.message.startsWith('1 pixels would go out of the picture')).toBe(true)
    })

    await it('mirrors a picture as it does its letters, also one with padded rows', async () => {
      expect(drawingOf(mirroredPicture(pictureOf(flag)), colours).rows).toStrictEqual(mirrored(flag).rows)
      const padded = {
        data: Uint8Array.from([1, 1, 1, 255, 2, 2, 2, 255, 9, 9, 9, 9]),
        width: 2,
        height: 1,
        stride: 12,
      }
      expect([...mirroredPicture(padded).data]).toStrictEqual([2, 2, 2, 255, 1, 1, 1, 255])
    })

    await it('lets a tile come in again on the other side', async () => {
      expect(shifted(flag, { right: 1, wraps: true }).rows).toStrictEqual(['.ab', 'c..'])
      expect(shifted(flag, { right: -4, down: 3, wraps: true }).rows).toStrictEqual(['.c.', 'b.a'])
    })
  })
}
