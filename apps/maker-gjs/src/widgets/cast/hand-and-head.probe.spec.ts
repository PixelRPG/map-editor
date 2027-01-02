/** Putting the hand and the head of a hero right. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'
/** A whole game is opened. */
const LIMIT = 40_000

export default async () => {
  await describe(
    'where the hand and the head of a figure are',
    async () => {
      const probe = isGjs ? await import('./hand-and-head.probe.ts') : null
      if (!probe?.hasDisplay()) {
        await it.skip('needs GJS + a display: hand and head')
        return
      }

      await it(
        'is asked for a hero and for who wears something, and for nobody else, keeps only what was moved, and gives it back to the game',
        async () => {
          const way = await probe.handAndHead()
          const points = () => way.points('people-child')
          try {
            // Granny has her apron on, the mayor nothing the game says so of.
            const asked = [await way.figure('granny'), await way.figure('mayor'), await way.figure('hero')]
            expect(asked).toStrictEqual([true, false, true])

            const first = await way.open()
            expect(first.places()).toStrictEqual([
              ['down', -5, 12.5],
              ['left', -4, 12.5],
              ['right', 4, 12.5],
              ['up', 5, 12.5],
            ])
            expect(first.canTakeBack()).toBe(false)
            // Half a picture is 48 px wide there, so 12 px are two pixels of the figure.
            first.canvases[1].dragBy(12, -18)
            expect([first.places()[1], first.canTakeBack()]).toStrictEqual([['left', -2, 9.5], true])
            first.choose('head')
            expect(first.canTakeBack()).toBe(false)
            const { x, y } = first.canvases[0].dot
            first.canvases[0].tapAt(x + 7, y + 13)
            await first.press('save')
            expect(points()).toStrictEqual({ left: { hand: { x: -2, y: 9.5 } }, down: { head: { x: 1, y: 5 } } })

            const second = await way.open()
            expect(second.places()[1]).toStrictEqual(['left', -2, 9.5])
            second.canvases[0].dragBy(30, 0)
            await second.press('cancel')
            expect(points()?.down).toStrictEqual({ head: { x: 1, y: 5 } })

            // A friend moved the hand on another side while the page is open.
            const third = await way.open()
            await third.press('guessed')
            way.store.sheets.changePoints('people-child', points(), { ...points(), up: { hand: { x: 6, y: 10.5 } } })
            expect(third.places()[3]).toStrictEqual(['up', 6, 10.5])
            expect(third.places()[1]).toStrictEqual(['left', -4, 12.5])
            await third.press('save')
            expect(points()).toStrictEqual({ down: { head: { x: 1, y: 5 } }, up: { hand: { x: 6, y: 10.5 } } })

            // An assistant puts two sides right while the page is open: they move, but for the dot that was moved here.
            const before = points()
            const fourth = await way.open()
            fourth.canvases[1].dragBy(12, -18)
            await way.assistantSets('people-child', {
              down: { hand: { x: -6, y: 11.5 } },
              left: { hand: { x: -5, y: 11.5 } },
            })
            expect(fourth.places().slice(0, 2)).toStrictEqual([
              ['down', -6, 11.5],
              ['left', -2, 9.5],
            ])
            await fourth.press('cancel')
            expect(points()?.left).toStrictEqual({ hand: { x: -5, y: 11.5 } })
            expect(way.said().at(-1)).toContain('An assistant changed “Hand and head” of “')
            way.undoLast()
            expect(points()).toStrictEqual(before)
          } finally {
            way.close()
          }
        },
        LIMIT,
      )
    },
    { timeout: LIMIT },
  )
}
