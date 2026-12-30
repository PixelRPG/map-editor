/** The way of a hit: back, ahead, back again, and the hand with the thing in it. */

import { describe, expect, it } from '@gjsify/unit'
import type { Facing } from '../types/data/index.ts'
import { SWING_PRESETS } from '../types/data/items.ts'
import { drawnBackMs, handAt, hitStep } from './hit-step.ts'

const FACINGS: readonly Facing[] = ['up', 'down', 'left', 'right']

export default async () => {
  await describe('the way of a hit', async () => {
    await it('is back first, then ahead, and over within the time of every swing', async () => {
      for (const { swingMs } of Object.values(SWING_PRESETS)) {
        const steps = Array.from({ length: swingMs + 2 }, (_, ms) => hitStep(ms, swingMs))
        const [least, most] = [Math.min(...steps), Math.max(...steps)]
        expect([steps[0], steps[swingMs], steps[swingMs + 1], most]).toStrictEqual([0, 0, 0, 1])
        expect(steps.indexOf(least)).toBe(Math.round(drawnBackMs(swingMs)))
        // Out there soon, for the hit counts with the press.
        expect(least < 0 && steps.indexOf(most) > steps.indexOf(least) && steps.indexOf(most) <= 100).toBe(true)
        // In no frame does it jump: 5 px are the whole way, and a frame is 16 ms.
        expect(Math.max(...steps.slice(1).map((step, i) => Math.abs(step - steps[i]))) < 0.1).toBe(true)
      }
    })

    await it('takes the hand from behind the shoulder past the front', async () => {
      const ahead = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] } as const
      for (const facing of FACINGS) {
        const [x, y] = ahead[facing]
        const along = (step: number, isOver = false) => {
          const hand = handAt(facing, step, isOver, 16)
          return hand.x * x + hand.y * y
        }
        expect(along(-0.4) <= 0 && along(0.8) >= 9 && along(1) > 5).toBe(true)
        // It stays there while the body goes back.
        expect(handAt(facing, 0.2, true, 16)).toStrictEqual(handAt(facing, 1, false, 16))
      }
    })

    await it('is downwards what it is upwards, turned half round', async () => {
      for (const step of [-0.4, 0, 0.5, 1]) {
        const [up, down] = [handAt('up', step, false, 16), handAt('down', step, false, 16)]
        expect([up.x + down.x, up.y + down.y]).toStrictEqual([0, 0])
        expect(Math.abs(down.turn - up.turn - Math.PI) < 1e-9).toBe(true)
      }
    })

    await it('is to the left what it is to the right in a mirror', async () => {
      for (const step of [-0.4, 0, 0.5, 1]) {
        const [left, right] = [handAt('left', step, false, 16), handAt('right', step, false, 16)]
        expect([left.x + right.x, left.y - right.y, left.turn + right.turn]).toStrictEqual([0, 0, 0])
        expect([left.isMirrored, right.isMirrored]).toStrictEqual([true, false])
      }
    })
  })
}
