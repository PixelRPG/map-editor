/** The first screen against a real view. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the first screen', async () => {
    const probe = isGjs ? await import('./welcome-view.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: the games of one’s own come first')
      return
    }

    await it('shows the games of one’s own before the example', async () => {
      expect(probe.order()).toStrictEqual(['continue', 'recent', 'new'])
    })
  })
}
