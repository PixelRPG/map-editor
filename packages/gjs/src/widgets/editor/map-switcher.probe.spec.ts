/** The name of the open map, in front of the tools. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('MapSwitcher', async () => {
    const probe = isGjs ? await import('./map-switcher.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: the tools keep their place from map to map')
      return
    }

    await it('is as wide on every map where the tools stand behind it', async () => {
      const { widths, names } = probe.widths(true)
      expect(names).toStrictEqual(['Hut', 'Under the stairs'])
      expect(widths[0]).toBe(widths[1])
    })

    await it('takes only the room of its name where nothing does', async () => {
      const [short, long] = probe.widths(false).widths
      expect(short).toBeLessThan(long)
    })

    await it('marks the open map in its place in the list, and shows it there', async () => {
      const { names, marked, hasKeyboard } = await probe.openedList(30, 21)
      expect(names).toStrictEqual(Array.from({ length: 30 }, (_none, i) => `Map ${i}`))
      expect([marked, hasKeyboard]).toStrictEqual([[21], true])
    })
  })
}
