/** The names of the things on the Brush page. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; the node target stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the things on the Brush page have names', async () => {
    const rig = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./things-palette.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: the name of the chosen thing')
      return
    }

    await it('says the name of the chosen one, for whoever has no pointer to hover with', async () => {
      const { page, says, hover, tap, close } = probe.thingsPage()
      expect([hover(0), hover(1)]).toStrictEqual(['Sign', 'House'])
      expect(says()).toBe('Choose a thing')
      page.selectObjectBrush('house')
      expect(says()).toBe('House')
      tap(0)
      expect(says()).toBe('Sign')
      page.selectObjectBrush(null)
      expect(says()).toBe('Choose a thing')
      close()
    })

    await it('says nothing where there is no thing to choose', async () => {
      const { page, isShown, close } = probe.thingsPage()
      page.setObjectBrushes([])
      expect(isShown()).toBe(false)
      close()
    })
  })
}
