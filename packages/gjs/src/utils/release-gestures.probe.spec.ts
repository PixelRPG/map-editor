/** A widget that was thrown away must be free to go. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('releaseGestures', async () => {
    const probe = isGjs ? await import('./release-gestures.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display')
      return
    }

    await it('frees a widget whose gesture uses the widget', async () => {
      expect(await probe.widgetsAlive()).toBe(0)
    })

    await it('frees the engine widget of a map editor that was left', async () => {
      // The last one may stay: `requestAnimationFrame` of the page is still its own.
      expect(await probe.enginesAlive()).toBeLessThan(2)
    })
  })
}
