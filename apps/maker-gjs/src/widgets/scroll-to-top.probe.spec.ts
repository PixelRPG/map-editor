/** A page of the Library starts at its top. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the page of a thing', async () => {
    const probe = isGjs ? await import('./scroll-to-top.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: another thing starts at the top')
      return
    }

    await it('starts at the top for another thing, and stays where it is for the same', async () => {
      expect(probe.atTop()).toStrictEqual([false, true])
    })
  })
}
