/** Where the keyboard goes when what had it is gone. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the place of the keyboard', async () => {
    const probe = isGjs ? await import('./keyboard-place.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: only a window has a focus')
      return
    }

    await it('is where the last key was pressed, or what the page names', async () => {
      expect(probe.afterItWasHidden('on the page')).toBe('before')
      expect(probe.afterItWasHidden('in a panel')).toBe('home')
    })

    await it('is given up for a mouse, in a run, and after words', async () => {
      expect(probe.afterItWasHidden('nowhere')).toBe('nobody')
      expect(probe.afterItWasHidden('on the page', true)).toBe('nobody')
      expect(probe.afterItWasHidden('in a field')).toBe('nobody')
    })
  })
}
