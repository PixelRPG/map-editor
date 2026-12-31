/** A phone on its side has the map and the brushes beside each other. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('two panes on a phone on its side', async () => {
    const probe = isGjs ? await import('./two-panes.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: two panes on a phone on its side')
      return
    }

    for (const [width, height] of [
      [640, 360],
      [800, 360],
    ]) {
      await it(`paints with the brushes open at ${width}x${height}`, async () => {
        const seen = await probe.seenAt(width, height)
        expect(seen.isShutWithTools).toBe(true)
        expect(seen.mapPx).not.toBeLessThan(300)
        expect(seen.areToolsInPanel).toBe(true)
        expect(seen.areToolsInSight).toBe(true)
        expect(seen.rowsOfTiles).not.toBeLessThan(2)
        // World has the whole width, and what lies over it keeps apart.
        expect(seen.isListOpen).toBe(false)
        expect(seen.onWorld).toStrictEqual([])
        for (const px of seen.besideNewMap) expect(px).not.toBeLessThan(6)
        expect(seen.onMap).toStrictEqual([])
      })
    }

    await it('has the picked map at the edge of World on a phone, above the row of the buttons', async () => {
      const seen = await probe.seenAt(360, 640)
      expect(seen.mapBarStart).toBe(seen.zoomStart)
      expect(seen.onWorld).toStrictEqual([])
      expect(seen.besideNewMap[1]).toBe(8)
      // They stay when the canvas moves by itself, are away while somebody pans, and back when the view rests.
      expect(seen.barsAway).toStrictEqual([false, true, false])
    })

    await it('keeps the zoom of a tablet clear of “New map”', async () => {
      const seen = await probe.seenAt(768, 1024)
      expect(seen.areToolsInPanel).toBe(false)
      expect(seen.isListOpen).toBe(true)
      expect(seen.onWorld).toStrictEqual([])
      for (const px of seen.besideNewMap) expect(px).not.toBeLessThan(6)
    })
  })
}
