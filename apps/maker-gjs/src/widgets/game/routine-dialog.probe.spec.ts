/**
 * When an open routine page writes to the project: a name typed but not
 * applied is stored when the person closes the page, and never when the
 * page is closed from outside (which would bring a removed routine back).
 * Needs GTK and a display.
 */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('routine page — what a close stores', async () => {
    const probe = isGjs ? await import('./routine-dialog.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: pending name on close and on discard')
      return
    }

    await it('stores a pending name when the person closes the page', async () => {
      expect(probe.pendingName('close').saved).toStrictEqual(['Typed'])
    })

    await it('stores nothing when the routine or project is gone, a late action edit included', async () => {
      expect(probe.pendingName('discard').saved).toStrictEqual([])
    })

    await it('leads to what runs it, but not from above another dialog', async () => {
      expect(probe.usageLeads(true)).toBe(true)
      expect(probe.usageLeads(false)).toBe(false)
    })

    await it('opens with the focus inside the page and in no entry', async () => {
      const { focusInside, focusInEntry } = await probe.initialFocus()
      expect(focusInside).toBe(true)
      expect(focusInEntry).toBe(false)
    })

    await it('leaves the cursor in the name to whoever put it there at once', async () => {
      expect(await probe.staysInTheName()).toBe(true)
    })
  })
}
