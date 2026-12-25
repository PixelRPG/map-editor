/** Enter presses the blue button of a small window. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('Enter in a small window', async () => {
    const probe = isGjs ? await import('./enter-presses.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: Enter presses the blue button')
      return
    }

    await it('presses the blue button, unless the field needs it for itself', async () => {
      expect(probe.enterOnEach()).toStrictEqual({
        name: 1,
        number: 1,
        onOff: 1,
        chosen: 1,
        other: 0,
        list: 0,
        stored: 0,
        search: 0,
        cancel: 0,
        greyedOut: 0,
      })
    })
  })
}
