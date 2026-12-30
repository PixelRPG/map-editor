/** A hat made to fit a head, and how it sits there. */

import { describe, expect, it } from '@gjsify/unit'
import { drawnSprite } from './drawn-sprite.fixture.ts'
import { hatLayer } from './hat-picture.ts'

/** `width` by `height` px of a hat, with room around it. */
function hat(width: number, height: number) {
  const row = `..${'#'.repeat(width)}..`
  const air = '.'.repeat(width + 4)
  return drawnSprite([air, air, air, ...Array.from({ length: height }, () => row), air])
}

export default async () => {
  await describe('a hat', async () => {
    if (typeof document === 'undefined') return
    /** Its size, where its lower edge is from the top of the head, and how far its middle is beside that of the head. */
    const seen = (item: Parameters<typeof hatLayer>[0], headWidth: number, width: number, height: number) => {
      const layer = hatLayer(item, headWidth)
      if (!layer) return null
      const { picture, x, y } = layer
      const [left, top] = [x - picture.width / 2, y - picture.height / 2]
      return { size: [picture.width, picture.height], low: top + height, beside: left + width / 2 }
    }

    await it('is made smaller than the head, and sits in the hair', async () => {
      expect(seen(hat(14, 14), 14, 11, 11)).toStrictEqual({ size: [12, 12], low: 3, beside: 0 })
    })

    await it('is never made larger', async () => {
      expect(seen(hat(8, 6), 30, 8, 6)).toStrictEqual({ size: [8, 6], low: 2, beside: 0 })
    })

    await it('sits in the hair also when it is flat', async () => {
      expect(seen(hat(8, 1), 30, 8, 1)?.low).toBe(1)
    })

    await it('is not there on an empty picture, and on nobody whose head cannot be seen', async () => {
      expect([hatLayer(drawnSprite(['....', '....']), 14), hatLayer(hat(8, 6), 0)]).toStrictEqual([null, null])
    })
  })
}
