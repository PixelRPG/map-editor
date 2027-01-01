import { describe, expect, it } from '@gjsify/unit'

import { asBuilt } from './painted-things.ts'

const box = (left: number, top: number, right: number, bottom: number) => ({
  from: [left, top] as const,
  to: [right, bottom] as const,
})

export default async () => {
  await describe('a building on a map that is larger than its picture', async () => {
    await it('is one again, and the one beside it another', async () => {
      // Three tiles wide, pulled to five; the next one begins at its edge.
      const all = [box(0, 0, 2, 1), box(5, 0, 7, 1), box(2, 0, 4, 1), box(1, 0, 3, 1)]
      const built = asBuilt(all).sort((a, b) => a.from[0] - b.from[0])
      expect(built).toStrictEqual([box(0, 0, 4, 1), box(5, 0, 7, 1)])
    })

    await it('is one in whatever order its tiles come', async () => {
      expect(asBuilt([box(0, 0, 2, 2), box(4, 0, 6, 2), box(2, 2, 4, 4)])).toStrictEqual([box(0, 0, 6, 4)])
    })
  })
}
