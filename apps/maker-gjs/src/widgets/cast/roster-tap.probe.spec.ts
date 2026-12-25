/** On a phone the list and the page of a figure are two screens. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('a tap on a figure', async () => {
    const probe = isGjs ? await import('./roster-tap.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: the page of the chosen figure opens')
      return
    }

    await it('opens its page, also when it is chosen already', async () => {
      expect(probe.tapChosenFigure()).toStrictEqual(['open'])
    })
  })
}
