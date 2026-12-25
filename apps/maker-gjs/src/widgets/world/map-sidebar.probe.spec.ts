/** The list of maps on World. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('The list of maps', async () => {
    const probe = isGjs ? await import('./map-sidebar.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: Enter opens a map')
      return
    }

    await it('chooses with one click and opens with Enter or two', async () => {
      const { chosen, said, oneClickOpens } = probe.chooseThenActivate()
      expect(chosen).toStrictEqual(['chose cave'])
      expect(said).toStrictEqual(['chose cave', 'opened cave'])
      expect(oneClickOpens).toBe(false)
    })

    await it('keeps the open menu of a map while a friend works on the maps', async () => {
      const { before, after, gone, tips } = probe.menuWhileAFriendWorks()
      expect(before).toBe(true)
      expect(after).toStrictEqual({ open: true, isThere: true, titles: ['beach', 'meadow', 'Den'] })
      expect(gone).toStrictEqual({ isThere: false, titles: ['meadow'] })
      // The tip of "⋮" would lie on the first entry.
      expect(tips).toStrictEqual([false, true])
    })
  })
}
