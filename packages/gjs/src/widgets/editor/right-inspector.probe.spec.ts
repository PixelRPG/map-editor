/** A page of the side panel must not open where the one before it was scrolled to. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('side panel', async () => {
    const probe = isGjs ? await import('./right-inspector.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: a page opens at its top')
      return
    }

    await it('opens a page at its top', async () => {
      expect(probe.scrolledAfterPageChange()).toBe(0)
    })
  })
}
