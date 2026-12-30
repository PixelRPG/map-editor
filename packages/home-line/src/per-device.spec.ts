import { describe, expect, it } from '@gjsify/unit'

import { PerDevice } from './per-device.ts'

export default async () => {
  await describe('what each device may do in a while', async () => {
    await it('ends at a number, for that device alone, and begins anew after the while', async () => {
      let now = 0
      const limit = new PerDevice(2, 100, () => now)
      expect([limit.isFine('a'), limit.isFine('a'), limit.isFine('a')].join()).toBe('true,true,false')
      expect(limit.isFine('b')).toBe(true)
      now = 99
      expect(limit.isFine('a')).toBe(false)
      now = 100
      expect(limit.isFine('a')).toBe(true)
    })
  })
}
