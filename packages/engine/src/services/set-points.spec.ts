/** What somebody put right about where a hand and a head are, beside what the engine guesses. */

import { describe, expect, it } from '@gjsify/unit'
import type { SheetPoints } from '../types/data/index.ts'
import { setPointIn, withSetPoints } from './set-points.ts'

const GUESS = { hand: { x: 3, y: 12.5 }, head: { x: 8, y: 1 }, headWidth: 9 }
const LEFT: SheetPoints = { left: { hand: { x: -4, y: 10.5 } } }

export default async () => {
  await describe('points somebody put right', async () => {
    await it('count before the guess, and what nobody touched stays the guess', async () => {
      expect(withSetPoints(GUESS, LEFT, { facing: 'left', width: 16 })).toStrictEqual({
        hand: { x: 4, y: 10.5 },
        head: { x: 8, y: 1 },
        headWidth: 9,
      })
      expect(withSetPoints(GUESS, LEFT, { facing: 'down', width: 16 })).toStrictEqual(GUESS)
      expect(withSetPoints(GUESS, undefined, { facing: 'left', width: 16 })).toBe(GUESS)
    })

    await it('hold in the mirror for the side that is drawn as the other one, and only there', async () => {
      const right = (isMirrored: boolean, points = LEFT) =>
        withSetPoints(GUESS, points, { facing: 'right', width: 16, isMirrored }).hand
      expect([right(true), right(false)]).toStrictEqual([{ x: 12, y: 10.5 }, GUESS.hand])
      expect(right(true, { ...LEFT, right: { hand: { x: 2, y: 9.5 } } })).toStrictEqual({ x: 10, y: 9.5 })
    })

    await it('stay on the figure when its sheet gets wider', async () => {
      const handIn = (width: number) => withSetPoints(GUESS, LEFT, { facing: 'left', width }).hand.x - width / 2
      expect([handIn(16), handIn(20)]).toStrictEqual([-4, -4])
    })

    await it('are the guess where a file says no place', async () => {
      for (const hand of [null, {}, { x: '3', y: 1 }, { x: Number.NaN, y: 1 }]) {
        const points = { left: { hand }, down: null } as unknown as SheetPoints
        expect(withSetPoints(GUESS, points, { facing: 'left', width: 16 }).hand).toStrictEqual(GUESS.hand)
        expect(withSetPoints(GUESS, points, { facing: 'down', width: 16 }).hand).toStrictEqual(GUESS.hand)
      }
    })

    await it('are stored one by one, and nothing is left when the last one goes back to the guess', async () => {
      const one = setPointIn(undefined, 'up', 'head', { x: 0, y: 2 })
      const two = setPointIn(one, 'up', 'hand', { x: 5, y: 11.5 })
      expect(two).toStrictEqual({ up: { head: { x: 0, y: 2 }, hand: { x: 5, y: 11.5 } } })
      expect(setPointIn(two, 'up', 'head', null)).toStrictEqual({ up: { hand: { x: 5, y: 11.5 } } })
      expect(setPointIn(one, 'up', 'head', null)).toBeUndefined()
      expect(setPointIn(undefined, 'up', 'head', null)).toBeUndefined()
    })
  })
}
