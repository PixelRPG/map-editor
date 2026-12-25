/** A toast keeps clear of undo, Play and the words after an undo. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'
import { touchLayout } from '@pixelrpg/engine'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('toast clearance', async () => {
    const probe = isGjs ? await import('./toast-clearance.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: a toast covers no button')
      return
    }

    await it('covers no button and no words on a phone', async () => {
      expect(probe.toastCovers('phone', 360, 640).covered).toStrictEqual([])
    })

    await it('covers no button and no words on a computer, with the side panel open or not', async () => {
      const message = { lifted: 80 }
      expect(probe.toastCovers('wide', 960, 720, message).covered).toStrictEqual([])
      expect(probe.toastCovers('wide', 1280, 720, message).covered).toStrictEqual([])
    })

    await it('covers no word of a long sentence after an undo either', async () => {
      expect(probe.toastCovers('phone', 360, 640, { nothingUndone: true }).covered).toStrictEqual([])
    })

    await it('stays above the buttons of the game in a run on a phone', async () => {
      const buttons = touchLayout({
        viewport: { width: 360, height: 640 },
        ratio: 1,
        verbs: ['attack', 'action'],
      }).buttons
      const highest = Math.min(...buttons.map(({ y }) => y))
      expect(buttons.length).toBe(2)
      expect(probe.toastCovers('phone', 360, 640, { playing: true }).gapBelow >= 640 - highest).toBe(true)
    })

    await it('lifts nothing on a page without the map', async () => {
      expect(probe.liftsWhileHidden()).toBe(false)
    })

    await it('drops to the bottom edge while the sheet is up', async () => {
      expect(probe.toastCovers('phone', 360, 640, { sheet: true }).gapBelow < 30).toBe(true)
    })
  })
}
