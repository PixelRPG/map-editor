import { describe, expect, it } from '@gjsify/unit'

import { SendBacklog } from './send-backlog.ts'

/** How often somebody is let go while so much waits, look by look. */
function lettingGo(...waiting: number[]): number {
  let times = 0
  const backlog = new SendBacklog({ maxBytes: 10, looks: 3, onStuck: () => times++ })
  for (const bytes of waiting) backlog.look(bytes)
  return times
}

export default async () => {
  await describe('SendBacklog', async () => {
    await it('lets nobody go for a big pile that gets smaller', async () => {
      expect(lettingGo(100, 90, 90, 90, 80, 80, 80, 70, 11, 11, 11, 0)).toBe(0)
    })

    await it('does not mind a small one', async () => {
      expect(lettingGo(10, 10, 10, 10, 10)).toBe(0)
    })

    await it('lets go once of a pile that stays or grows', async () => {
      expect(lettingGo(20, 20, 20)).toBe(0)
      expect(lettingGo(20, 20, 20, 20, 20, 20)).toBe(1)
      expect(lettingGo(20, 30, 25, 40)).toBe(1)
    })

    await it('begins anew after the pile was gone', async () => {
      expect(lettingGo(20, 20, 20, 5, 20, 20, 20)).toBe(0)
    })
  })
}
