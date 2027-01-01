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

      await it(
        'is brought along to the one bale or person it is taken for, and the others stay',
        async () => {
          const seen = await probe.takeOnlyHere()
          expect([seen.body, seen.isBrought]).toStrictEqual(['This picture is on this map 3 times.', true])
          expect(seen.told).toMatch(/: for one place alone, .+, "village#\d+": taken as it is\.$/)
          expect(seen.bale).toStrictEqual({ isOld: true, isOwn: true, isRed: true })
          expect(seen.toldOfFigure).toMatch(
            /: for one place alone, which has a figure of its own now, .+ taken as it is\.$/,
          )
          expect(seen.isFigureOld).toBe(true)
        },
        { timeout: 60_000 },
      )

      await it(
        'is found in a list, which is there again after each and says when all are answered',
        async () => {
          const seen = await probe.goThroughTheList()
          expect(seen.title).toBe('Proposals of the assistant')
          expect(seen.first).toStrictEqual([
            ['Garden sign', 'A red edge'],
            ['Hay bale', 'With a red edge, too'],
          ])
          expect(seen.second).toStrictEqual([['Hay bale', 'With a red edge, too']])
          expect(seen.end).toBe('You have answered all of them.')
          expect([seen.menus, seen.menusAfter]).toStrictEqual([Array(4).fill(true), Array(4).fill(false)])
        },
        { timeout: 60_000 },
      )

      await it(
        'is for clothes, new ones and those that are there, and the item wears them at once',
        async () => {
          expect(await probe.dressFromTheList()).toStrictEqual({
            words: 'The assistant has a proposal for “Mushroom hat (Child)”.',
            title: 'Mushroom hat (Child)',
            scope: 'Changes all sides.',
            taken: 3,
            // One undo for all of them, whichever one sees.
            undone: [0, true],
            told: '"p1" for "mushroom-hat on people-child" ("A red brim"): taken as it is.',
            hatOnChild: [8, 8, 8],
            name: 'Thick apron (Child)',
            apronScope: 'Changes all sides.',
            isSame: true,
            collar: [8, 8, 8],
            collarAfter: [0, 0, 0],
          })
        },
        { timeout: 60_000 },
      )
    },
    { timeout: 240_000 },
  )
}
