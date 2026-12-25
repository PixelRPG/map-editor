/** Preferences are built anew on each opening; the closed ones must go. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('PreferencesDialog', async () => {
    const probe = isGjs ? await import('./preferences-dialog.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display')
      return
    }

    await it('is free to go once it was closed', async () => {
      expect(await probe.dialogsAlive()).toBe(0)
    })
  })
}
