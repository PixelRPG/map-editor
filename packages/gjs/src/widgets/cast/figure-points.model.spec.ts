/** Which sides of a figure one puts a hand right on, and where it lands. */

import { describe, expect, it } from '@gjsify/unit'
import type { CharacterAnimation } from '@pixelrpg/engine'
import { drawnSides, placeAt } from './figure-points.model.ts'

const stands = (id: string, spriteId: number, mirrored = false): CharacterAnimation => ({
  id,
  frames: [{ spriteId, duration: 200, ...(mirrored && { mirrored }) }],
})
const [FRONT, LEFT, BACK] = [stands('idle-down', 3), stands('idle-left', 6), stands('idle-up', 0)]
const seen = (...animations: CharacterAnimation[]) =>
  drawnSides(animations).map(({ facing, spriteId, isMirrored }) => `${facing} ${spriteId}${isMirrored ? 'm' : ''}`)

export default async () => {
  await describe('the points of a figure in the maker', async () => {
    await it('leave out the side that is the other one in a mirror, whichever that is', async () => {
      expect(seen(BACK, FRONT, LEFT, stands('idle-right', 6, true))).toStrictEqual(['down 3', 'left 6', 'up 0'])
      expect(seen(FRONT, stands('idle-left', 6, true), stands('idle-right', 6))).toStrictEqual(['down 3', 'right 6'])
      expect(seen(FRONT, LEFT, BACK)).toStrictEqual(['down 3', 'left 6', 'up 0'])
    })

    await it('have both sides where both are drawn, and only what there is of an unfinished figure', async () => {
      expect(seen(LEFT, stands('idle-right', 9))).toStrictEqual(['left 6', 'right 9'])
      // Its one side is drawn to the right: that is the picture to look at, and the left is it in a mirror.
      expect(seen(stands('idle-down', 3, true), stands('idle-left', 6, true))).toStrictEqual(['down 3m', 'right 6'])
      expect([seen(FRONT), seen()]).toStrictEqual([['down 3'], []])
    })

    await it('stay on the half pixel of the guess, and in the picture', async () => {
      const [size, hand, head] = [
        { width: 16, height: 16 },
        { x: 3, y: 12.5 },
        { x: 7.5, y: 1 },
      ]
      expect(placeAt({ x: 5.4, y: 9.2 }, hand, size)).toStrictEqual({ x: -3, y: 9.5 })
      expect(placeAt({ x: 5.4, y: 9.2 }, head, size)).toStrictEqual({ x: -2.5, y: 9 })
      expect(placeAt({ x: -4, y: -4 }, hand, size)).toStrictEqual({ x: -8, y: 0.5 })
      expect(placeAt({ x: 40, y: 40 }, hand, size)).toStrictEqual({ x: 8, y: 15.5 })
      expect(placeAt({ x: 40, y: 40 }, head, size)).toStrictEqual({ x: 7.5, y: 16 })
    })
  })
}
