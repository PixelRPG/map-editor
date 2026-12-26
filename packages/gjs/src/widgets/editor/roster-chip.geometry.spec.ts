import { describe, expect, it } from '@gjsify/unit'
import { AVATAR_MAX, avatarSlots, avatarStackWidth, playMark } from './roster-chip.geometry.ts'

export default async () => {
  await describe('the discs of the roster chip', async () => {
    await it('keep the mark of somebody who plays off every other disc', async () => {
      for (let bits = 0; bits < 2 ** AVATAR_MAX; bits++) {
        const playing = Array.from({ length: AVATAR_MAX }, (_, i) => (bits & (1 << i)) !== 0)
        const slots = avatarSlots(playing)
        for (const slot of slots.filter(({ index }) => playing[index])) {
          const mark = playMark(slot)
          expect(mark.x >= slot.x && mark.x + mark.size <= slot.x + slot.size).toBe(true)
          const under = slots.filter(
            (other) => other !== slot && other.x < mark.x + mark.size && mark.x < other.x + other.size,
          )
          expect(under).toStrictEqual([])
        }
      }
    })

    await it('are as wide as they need, and four at most', async () => {
      expect(avatarStackWidth([])).toBe(0)
      expect(avatarStackWidth([false, false])).toBe(36)
      expect(avatarStackWidth([true, false])).toBe(46)
      expect(avatarStackWidth([false, true])).toBe(36)
      expect(avatarSlots(Array(9).fill(false)).length).toBe(AVATAR_MAX)
    })
  })
}
