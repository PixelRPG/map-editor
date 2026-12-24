/** Opening a section of the Game page. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the Game page on a phone', async () => {
    const probe = isGjs ? await import('./game-view.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: opening Info raises no keyboard')
      return
    }

    await it('opens Info and Start without putting the cursor into a text', async () => {
      expect(probe.textFocusAfterOpening('about')).toBe(false)
      expect(probe.textFocusAfterOpening('start')).toBe(false)
    })

    await it('leads from the name on Info to where it is changed', async () => {
      expect(probe.sectionAfterNameTap()).toBe('start')
    })
  })
}
