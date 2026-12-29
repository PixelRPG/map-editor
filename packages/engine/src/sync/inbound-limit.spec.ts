import { describe, expect, it } from '@gjsify/unit'

import { InboundLimit } from './inbound-limit.ts'

const LIMITS = { messageLength: 100, messagesPerSecond: 10, charactersPerSecond: 500 }

export default async () => {
  await describe('how much the other side may send', async () => {
    await it('lets a burst through, and then so many a second', async () => {
      let now = 0
      const limit = new InboundLimit(LIMITS, () => now)
      const passed = () => Array.from({ length: 50 }, () => limit.lets(1)).filter(Boolean).length
      expect(passed()).toBe(30)
      expect(passed()).toBe(0)
      now = 1_000
      expect(passed()).toBe(10)
      now = 100_000
      expect(passed()).toBe(30)
    })

    await it('counts characters too, and lets no message through that is too long', async () => {
      const limit = new InboundLimit(LIMITS, () => 0)
      expect(limit.lets(101)).toBe(false)
      expect(Array.from({ length: 20 }, () => limit.lets(100)).filter(Boolean)).toHaveLength(15)
    })

    await it('takes nothing away when the clock is set back', async () => {
      let now = 10_000
      const limit = new InboundLimit(LIMITS, () => now)
      now = 0
      expect(limit.lets(1)).toBe(true)
    })
  })
}
