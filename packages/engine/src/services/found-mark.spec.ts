import { describe, expect, it } from '@gjsify/unit'

import { FOUND_MARK_MS, foundMarkStrength } from './found-mark.ts'

export default async () => {
  await describe('the mark on a found thing', async () => {
    const strengths = (isStill: boolean) =>
      Array.from({ length: 28 }, (_none, i) => foundMarkStrength((i * FOUND_MARK_MS) / 28, isStill) ?? 0)

    await it('comes and goes, is never quite gone, and then it is over', async () => {
      expect(Math.max(...strengths(false))).toBe(1)
      expect(Math.min(...strengths(false)) < 0.4).toBe(true)
      expect(Math.min(...strengths(false)) > 0.3).toBe(true)
      expect(foundMarkStrength(FOUND_MARK_MS, false)).toBe(null)
    })

    await it('is still where less motion is wanted, for as long', async () => {
      expect(new Set(strengths(true)).size).toBe(1)
      expect(foundMarkStrength(FOUND_MARK_MS, true)).toBe(null)
    })
  })
}
