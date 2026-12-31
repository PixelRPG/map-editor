/** What the assistant proposes while the game is open, from its call to its answer. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

export default async () => {
  await describe('a proposal of the assistant in the open game', async () => {
    const probe = await import('./proposal.probe.ts')
    if (!probe.hasDisplay()) {
      await it.skip('needs a display: a proposal on the drawing page')
      return
    }

    await it(
      'comes while the page is open, is taken into the game, and the assistant hears of it',
      async () => {
        const seen = await probe.takeWhatComes()
        expect(seen.proposed).toContain('Proposed as p1 for "garden#188"')
        expect(seen.taken).toBe('"p1" for "garden#188" ("A red edge"): taken as it is.')
        expect([seen.isEmpty, seen.isOver]).toStrictEqual([true, true])
        expect(seen.undone).toContain('Nothing of it is there any more.')
      },
      { timeout: 60_000 },
    )
  })
}
