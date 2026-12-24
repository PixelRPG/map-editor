/** A toast keeps clear of undo, Play and the words after an undo. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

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

    await it('drops to the bottom edge while the sheet is up', async () => {
      expect(probe.toastCovers('phone', 360, 640, { sheet: true }).gapBelow < 30).toBe(true)
    })
  })
}
