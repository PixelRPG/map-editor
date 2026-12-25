/** The rows a context menu sits on are drawn anew on each change; the old ones must go. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('RowContextMenu', async () => {
    const probe = isGjs ? await import('./row-context-menu.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display')
      return
    }

    await it('frees the rows of the Characters list', async () => {
      expect(await probe.characterRowsAlive()).toBe(0)
    })

    await it('frees the rows of the Things list', async () => {
      expect(await probe.thingRowsAlive()).toBe(0)
    })
  })
}
