/** How long a play of the whole story over a real line may take (`scripts/harvest-over-line.mjs`). */

import { describe, expect, it } from '@gjsify/unit'
import { limitOf, rateOf, tooLateInWords } from '../../../../scripts/browser/pace.mjs'

/** Frames a second in the middle: the leader, the guest, the browser; and how many minutes it took. */
const PLAYED = [
  [18, 19, 12, 12.7],
  [18, 20, 12, 16.2],
  [16, 17, 9, 17],
  [15, 14, 9, 18.7],
  [13, 16, 8, 19.8],
  [14, 13, 9, 20.1],
  [15, 14, 7, 22],
]

export default async () => {
  await describe('The limit of a long play', async () => {
    await it('lets every play through that was green, with time to spare', async () => {
      for (const [leader, guest, browser, minutes] of PLAYED) {
        const limit = limitOf(rateOf([[leader], [guest], [browser]]))
        expect(limit >= Math.min(minutes * 1.1, 30)).toBe(true)
      }
    })

    await it('grows on a slow machine, and not for ever', async () => {
      expect([20, 15, 12, 10, 5].map(limitOf)).toStrictEqual([22, 22, 25, 30, 30])
      expect(limitOf(null)).toBe(22)
    })

    await it('goes by what each device drew most of the time, and leaves out one that was not measured', async () => {
      expect(rateOf([[1, 12, 60], [], [8, 8, 2]])).toBe(10)
      expect(rateOf([[], []])).toBe(null)
    })

    await it('says the number, and whether it was the machine', async () => {
      const [slow, fast] = [tooLateInWords(8.04, 30), tooLateInWords(12.3, 24.4)]
      expect([slow.includes('too slow'), slow.includes('8.0 frames')]).toStrictEqual([true, true])
      expect([fast.includes('too slow'), fast.includes('12.3 frames'), fast.includes('24 minutes')]).toStrictEqual([
        false,
        true,
        true,
      ])
    })
  })
}
