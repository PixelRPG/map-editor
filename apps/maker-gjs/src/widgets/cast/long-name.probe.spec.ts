/** A long name never makes the page wider than a phone. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the name of a character', async () => {
    const probe = isGjs ? await import('./long-name.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: one very long word breaks')
      return
    }

    await it('breaks, also when it is one long word', async () => {
      expect(probe.headWidth('Donaudampfschifffahrtskapitaenswitwe'.repeat(2)) <= 200).toBe(true)
    })
  })
}
