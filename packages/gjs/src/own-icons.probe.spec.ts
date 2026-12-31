/** The storybook finds the icons this package brings. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; the node target stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the icons of the package', async () => {
    const probe = isGjs ? await import('./own-icons.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: only a display has an icon theme')
      return
    }

    await it('are all known to the storybook', async () => {
      const { names, unknown } = await probe.iconsOfStorybook()
      expect(names.includes('pencil-symbolic')).toBe(true)
      expect(unknown).toStrictEqual([])
    })
  })
}
