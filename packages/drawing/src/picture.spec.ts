import { describe, expect, it } from '@gjsify/unit'

import { DrawingProblem } from './drawing.error.ts'
import { drawing } from './drawing.ts'
import { drawingOf, isClear, isFull, pictureOf } from './picture.ts'
import { refusalOf } from './refusal.fixture.ts'

const leaf = drawing(['.gg', 'gGs'], { g: '#4da843', G: '#1d4a35', s: '#14322846' })

export default async () => {
  await describe('picture', async () => {
    await it('is the bytes of the letters', async () => {
      const { data, width, height } = pictureOf(leaf)
      expect([width, height]).toStrictEqual([3, 2])
      expect([...data.subarray(0, 8)]).toStrictEqual([0, 0, 0, 0, 0x4d, 0xa8, 0x43, 255])
      expect([...data.subarray(20)]).toStrictEqual([0x14, 0x32, 0x28, 0x46])
    })

    await it('comes back as the same letters where the colours are known', async () => {
      expect(drawingOf(pictureOf(leaf), leaf.colours)).toStrictEqual(leaf)
    })

    await it('gives colours it does not know a letter of their own', async () => {
      const read = drawingOf(pictureOf(leaf), { x: '#4da843' })
      expect(read.rows).toStrictEqual(['.xx', 'xgk'])
      expect(read.colours).toStrictEqual({ x: '#4da843', g: '#1d4a35', k: '#14322846' })
      expect([...pictureOf(read).data]).toStrictEqual([...pictureOf(leaf).data])
    })

    await it('reads rows with bytes to spare, and nothing where a clear pixel hides a colour', async () => {
      const data = new Uint8Array([1, 2, 3, 255, 9, 9, 9, 9, 1, 2, 3, 0, 9, 9, 9, 9])
      expect(drawingOf({ data, width: 1, height: 2, stride: 8 }).rows).toStrictEqual(['k', '.'])
    })

    await it('knows whether all of it is there, or nothing', async () => {
      const seen = (rows: string[]) => {
        const picture = pictureOf(drawing(rows, leaf.colours))
        return [isFull(picture), isClear(picture)]
      }
      expect(seen(['gg', 'gG'])).toStrictEqual([true, false])
      expect(seen(['gg', '.G'])).toStrictEqual([false, false])
      // Half of what lies below shines through.
      expect(seen(['gg', 'sG'])).toStrictEqual([false, false])
      expect(seen(['..', '..'])).toStrictEqual([false, true])
    })

    await it('refuses a photo', async () => {
      const data = new Uint8Array(200 * 4).map((_, i) => (i % 4 === 3 ? 255 : (i >> 2) + (i % 4)))
      const refusal = refusalOf(() => drawingOf({ data, width: 20, height: 10 }))
      expect(refusal?.problem).toBe(DrawingProblem.TooManyColours)
      expect(refusal?.message.startsWith('The picture has 200 colours')).toBe(true)
    })
  })
}
