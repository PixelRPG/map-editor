import { describe, expect, it } from '@gjsify/unit'

import { describeUsage } from './rule-usage.ts'

const none = { things: 0, placements: 0, maps: 0, others: [] }

export default async () => {
  await describe('describeUsage', async () => {
    await it('counts things, as every other page calls them', async () => {
      const usage = { ...none, things: 4, placements: 3, maps: 2 }
      expect(describeUsage(usage)).toBe('4 things · 3 placed on 2 maps')
    })

    await it('counts what is no thing by its own name', async () => {
      const usage = { ...none, others: [{ kind: 'routine', count: 1 } as const, { kind: 'area', count: 2 } as const] }
      expect(describeUsage(usage)).toBe('1 routine · 2 zones')
    })

    await it('says so when nothing uses it', async () => {
      expect(describeUsage(none)).toBe('Nothing uses it yet')
    })
  })
}
