/** What the assistant proposes while the game is open, from its call to its answer. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

export default async () => {
  await describe(
    'a proposal of the assistant in the open game',
    async () => {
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

      await it(
        'is said once while somebody builds, leads to the figure, and is taken on all sides with one undo',
        async () => {
          const seen = await probe.followTheLine()
          expect([seen.words, seen.title]).toStrictEqual(['The assistant has a proposal for “Child”.', 'Child'])
          expect(seen.says).toBe('Changes all sides and steps.')
          expect(seen.taken >= 12).toBe(true)
          expect(seen.told).toContain('taken as it is.')
          expect([seen.undone, seen.isThereAgain, seen.isSaidAgain]).toStrictEqual([0, true, false])
          expect([seen.inGame, seen.after]).toStrictEqual([null, '2 proposals of the assistant'])
        },
        { timeout: 60_000 },
      )
    },
    { timeout: 120_000 },
  )
}
