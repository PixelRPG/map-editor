import { describe, expect, it } from '@gjsify/unit'
import { goneAgain, type Spot } from './gone-again.ts'

/** Nobody gets to the left of `x`, down to `y`. */
const wallAt =
  (x: number, y = Number.POSITIVE_INFINITY) =>
  (from: Spot, to: Spot) =>
    Math.min(from.x, to.x) >= x || Math.min(from.y, to.y) > y
const LEFT = [50, 47, 44, 41].map((x) => ({ x, y: 10 }))

export default async () => {
  await describe('a way that is gone again from elsewhere', async () => {
    await it('is the same way where nothing stops it', async () => {
      const again = goneAgain({ x: 90, y: 12 }, LEFT, () => true)
      expect(again).toStrictEqual([87, 84, 81].map((x) => ({ x, y: 12 })))
    })

    await it('ends at the wall that was not in the way the first time', async () => {
      const again = goneAgain({ x: 90, y: 12 }, LEFT, wallAt(85))
      expect(again).toStrictEqual([87, 87, 87].map((x) => ({ x, y: 12 })))
    })

    await it('goes on along the wall, and past its end', async () => {
      const down = [0, 1, 2, 3, 4].map((i) => ({ x: 50 - 3 * i, y: 10 + 4 * i }))
      const again = goneAgain({ x: 90, y: 0 }, down, wallAt(89, 9))
      expect(again).toStrictEqual([
        { x: 90, y: 4 },
        { x: 90, y: 8 },
        { x: 90, y: 12 },
        { x: 87, y: 16 },
      ])
    })

    await it('leads out of a wall somebody was put into', async () => {
      const again = goneAgain({ x: 80, y: 12 }, LEFT, wallAt(85))
      expect(again).toStrictEqual([77, 74, 71].map((x) => ({ x, y: 12 })))
    })
  })
}
