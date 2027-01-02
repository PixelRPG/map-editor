/** A picture somebody drew becomes one they pull as large as they like. Needs GTK, a display and GL. */

import { describe, expect, it } from '@gjsify/unit'

export default async () => {
  await describe(
    'a picture that is pulled larger',
    async () => {
      const probe = await import('./pull-larger.probe.ts')
      if (!probe.hasGl()) {
        await it.skip('needs a display with GL: a picture that is pulled larger')
        return
      }

      await it(
        'is offered for the picture in the hand, and all of the page works by keys',
        async () => {
          const seen = await probe.pullByKeys()
          expect(seen.isOffered).toBe(true)
          expect(seen.guess).toStrictEqual(['Column 2', 'Column 4', 'Row 3'].map((one) => `${one} may come more often`))
          expect([seen.before.wider, seen.after.wider, seen.smallest.wider]).toStrictEqual([1, 2, 0])
          expect(seen.hasKeys).toBe(true)
          expect(seen.movedDoor).toBe(3)
          expect(seen.kept).toStrictEqual({ wider: [0, 1, 3], door: { x: 2, y: 3 }, name: 'Drawn by me 1' })
          expect(seen.isInHand).toBe(true)
        },
        { timeout: 60_000 },
      )

      await it(
        'has room on a small phone with letters twice as large',
        async () => {
          const seen = await probe.pullWithLargeLetters()
          expect(seen).toStrictEqual({ width: 360, shortened: [], cutOff: [], count: 11 })
        },
        { timeout: 60_000 },
      )

      await it(
        'comes in other colours, which one takes by keys and sees by a tick, and the last one is in the hand',
        async () => {
          const { smallest, ...seen } = await probe.chooseLooks()
          expect(seen).toStrictEqual({
            isHandleInSight: true,
            names: [
              'Blue roof',
              'Green roof',
              'Violet roof and yellow door',
              'Blue walls',
              'Orange roof and green walls',
              'Grey roof and red door',
            ],
            before: [],
            after: ['Blue roof', 'Violet roof and yellow door'],
            hasKeys: true,
            parts: ['Roof', 'Wall', 'Door'],
            kept: ['As it was drawn', 'Blue roof', 'Violet roof and yellow door'],
            inHand: [2, 2, 1],
          })
          expect(smallest).toBeGreaterThanOrEqual(44)
        },
        { timeout: 60_000 },
      )

      await it(
        'stands for its sheet, and is what is selected while it has a frame',
        async () => {
          expect(await probe.showHut()).toStrictEqual({
            onChip: [80, 64],
            forNewMap: [80, 64],
            said: ['Nothing selected', 'A picture is selected', 'Nothing selected'],
          })
        },
        { timeout: 60_000 },
      )

      await it(
        'has its windows come again with one tap, and not before',
        async () => {
          expect(await probe.chooseWindows()).toStrictEqual({
            before: { columns: 5, isTicked: [true, false] },
            after: { columns: 7, isTicked: [false, true], hasKeys: true },
            wider: [2, 3],
          })
        },
        { timeout: 60_000 },
      )

      await it(
        'is known to the map before it is in the hand, or the first tap would lay nothing',
        async () => {
          expect(await probe.holdWhileTheMapReads()).toStrictEqual({ before: 'stops', after: 'stops', isInHand: true })
        },
        { timeout: 60_000 },
      )

      await it(
        'is offered once to whoever drew on it, and not for a small picture',
        async () => {
          expect(await probe.offerAfterDrawing()).toStrictEqual({
            ...{ looked: false, drawn: true, isOpened: true },
            ...{ again: false, bush: false },
          })
        },
        { timeout: 60_000 },
      )

      await it(
        'closes its page when somebody deletes it',
        async () => {
          expect(await probe.pullWhatIsGone()).toStrictEqual({ isOpen: false })
        },
        { timeout: 60_000 },
      )
    },
    { timeout: 200_000 },
  )
}
