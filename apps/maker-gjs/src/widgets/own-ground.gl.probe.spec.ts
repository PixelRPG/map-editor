/** A ground of one's own over an open map, in the real window. Needs GTK and a display with GL. */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'
/** It opens a whole game, and GL is slow in software. */
const PATIENT = { timeout: 60_000 }

export default async () => {
  await describe('a ground of one’s own', async () => {
    const probe = isGjs ? await import('./own-ground.probe.ts') : null
    if (!probe?.hasGl()) {
      await it.skip('needs GJS + a display with GL: a ground of one’s own')
      return
    }

    await it(
      'is one tile, a name and an edge, and the next touch of the map paints with it',
      async () => {
        const seen = await probe.drawGrounds()
        expect(seen.proposed).toBe('My ground')
        // A tap on an edge only chooses it.
        expect(seen.ticks).toStrictEqual([
          ['Soft', true, false, false],
          ['Stones', false, true, false],
        ])
        // Closed without an answer: the drawing is still there, and the game as it was.
        expect([seen.isBackAtDrawing, seen.keptByClosing]).toStrictEqual([true, 0])
        expect(seen.inHand).toStrictEqual(['own-grounds Lava', 'own-grounds My ground', 'own-grounds Moss'])
        // Whatever was in the hand before.
        expect(seen.tool).toBe('pencil')
        // The tab stays, with path and pond; the newest is the first behind them, and in sight.
        expect([seen.tab, seen.chips, seen.isInSight]).toStrictEqual(['garden', ['My ground', 'Lava'], true])
        // Drawn while the tab of them is open, it stands there as the others do.
        expect(seen.onOwnTab).toStrictEqual(['own-grounds', ['Lava', 'My ground', 'Moss']])
        expect(seen.isDrawn).toBe(true)
        // On a map that does not have the sheet yet, the brush brings it along.
        expect(seen.elsewhere).toStrictEqual([false, true, true])
        expect(seen.painted).toBe('own-grounds')
        expect(seen.hasStones).toBe(true)
        expect(seen.offered.includes('Lava')).toBe(true)
      },
      PATIENT,
    )
  })
}
