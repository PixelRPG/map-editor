/** What a preview of a map in an open project makes and draws. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('map in detail', async () => {
    const probe = isGjs ? await import('./map-detail.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: makes the pieces of a map that are seen')
      return
    }

    await it('makes the pieces that are seen, only the touched ones after a stroke, and none after Undo', async () => {
      const { opened, stroke, undo, closeUp } = probe.piecesMade()
      expect(opened).toStrictEqual(['1:0:0', '1:0:1', '1:1:0', '1:1:1', '2:0:0'])
      expect(stroke).toStrictEqual(['1:0:0', '2:0:0'])
      expect(undo).toStrictEqual([])
      expect(closeUp).toStrictEqual(['0:3:3'])
    })

    await it('makes each piece once for all pictures of a map', async () => {
      expect(probe.piecesForAll(6)).toBe(5)
    })

    await it('never has a hole on the way to a sharp picture, and shows the old piece until the new one is there', async () => {
      const { states, holes, sharp, shownBefore } = probe.holesOnTheWay()
      expect(states > 20).toBe(true)
      expect({ holes, sharp, shownBefore }).toStrictEqual({ holes: 0, sharp: true, shownBefore: true })
    })

    await it('has no line between two pieces where a screen has 1.25 pixels per unit', async () => {
      const [darkest, lightest] = probe.linesBetweenPieces()
      // The tiles have 100, and what is behind the map has 0.
      expect([darkest >= 98, lightest <= 102]).toStrictEqual([true, true])
    })

    await it('is sharp to the pixel on a screen with two pixels per unit', async () => {
      expect(probe.wrongOnADenseScreen()).toBe(0)
    })

    await it('makes nothing for a picture nobody sees', async () => {
      expect(probe.madeUnseen()).toBe(false)
    })

    await it('is drawn anew when a sheet that was deleted is back', async () => {
      const [without, back] = await probe.withItsSheetBack()
      expect([without, back]).toStrictEqual([probe.pink, probe.colourOf(1)])
    })
  })
}
