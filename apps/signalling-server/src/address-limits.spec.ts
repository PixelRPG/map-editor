import { describe, expect, it } from '@gjsify/unit'

import { AddressLimits } from './address-limits.ts'

export default async () => {
  await describe('what one address may do', async () => {
    await it('has so many connections at once, and gets one back when one closes', async () => {
      const limits = new AddressLimits({ maxOpen: 2 })
      expect([limits.enter('a'), limits.enter('a'), limits.enter('a'), limits.enter('b')]).toStrictEqual([
        true,
        true,
        false,
        true,
      ])
      limits.left('a')
      expect(limits.enter('a')).toBe(true)
    })

    await it('has so many new ones and wrong codes a minute', async () => {
      let now = 0
      const limits = new AddressLimits({ maxNew: 1, maxMisses: 1, now: () => now })
      limits.enter('a')
      limits.missed('a')
      expect([limits.enter('a'), limits.mayTry('a'), limits.mayTry('b')]).toStrictEqual([false, false, true])
      now = 60_000
      expect([limits.enter('a'), limits.mayTry('a')]).toStrictEqual([true, true])
    })

    await it('forgets who is gone, not who is there', async () => {
      let now = 0
      const limits = new AddressLimits({ now: () => now })
      limits.enter('here')
      limits.missed('gone')
      limits.sweep()
      expect(limits.size).toBe(2)
      now = 60_000
      limits.sweep()
      expect(limits.size).toBe(1)
    })
  })
}
