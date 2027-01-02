/** What somebody drew goes from the paper into the hand, in the real window. Needs GTK and a display with GL. */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'
/** It opens a whole game, and GL is slow in software. */
const PATIENT = { timeout: 60_000 }

export default async () => {
  await describe('what somebody has just drawn', async () => {
    const probe = isGjs ? await import('./drawn-in-hand.probe.ts') : null
    if (!probe?.hasGl()) {
      await it.skip('needs GJS + a display with GL: what somebody has just drawn')
      return
    }

    await it(
      'is in the hand on a phone, with the map free and the words for the next tap',
      async () => {
        const seen = await probe.drawAndLay('draw-tiles')
        expect([seen.wasOpen, seen.isOpen]).toStrictEqual([true, false])
        expect([seen.tool, seen.hand]).toStrictEqual(['pencil', '2 tiles across'])
        // Not that it is on the map: nothing of it is there yet.
        expect(seen.said).toStrictEqual(['Click the map to put it there.'])
        expect(seen.saidOnceLaid).toStrictEqual([])
        // A thing says the same, and that goes the same way.
        expect(seen.things).toStrictEqual([['Click the map to put it there.'], []])
        // The message had an Undo for the sheet, and "More" has the same.
        expect([seen.isOnMap, seen.canGoAgain]).toStrictEqual([true, true])
      },
      PATIENT,
    )

    await it(
      'is asked about first if it may be a house, and the words for the tap come after that',
      async () => {
        const seen = await probe.drawAndLay('draw-tiles', true)
        expect([seen.isOpen, seen.tool, seen.hand]).toStrictEqual([false, 'pencil', '3 tiles across'])
        expect([seen.said, seen.saidNext]).toStrictEqual([['Is it a house?'], ['Click the map to put it there.']])
        expect(seen.saidOnceLaid).toStrictEqual([])
      },
      PATIENT,
    )

    await it(
      'is a brush at once if it is a ground',
      async () => {
        const seen = await probe.drawAndLay('draw-ground')
        expect([seen.wasOpen, seen.isOpen]).toStrictEqual([true, false])
        expect([seen.tool, seen.hand]).toStrictEqual(['pencil', 'own-grounds'])
        expect(seen.said).toStrictEqual(['Click the map to paint'])
        expect(seen.saidOnceLaid).toStrictEqual([])
      },
      PATIENT,
    )
  })
}
