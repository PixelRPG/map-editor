/**
 * What the About page says a player can change, on the real Game view.
 * Needs GTK and a display.
 */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('About: what players can change', async () => {
    const probe = isGjs ? await import('./player-options-row.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: the row')
      return
    }
    const page = probe.openGamePage()

    await it('names the rows, and those of a touchscreen apart', async () => {
      page.show({ always: ['Sound', 'Volume'], touch: ['Buttons'] })
      expect(page.row.get_subtitle()).toBe('Under Pause → Options: Sound, Volume\nOn a touchscreen also: Buttons')
    })

    await it('says so where only a touchscreen has something', async () => {
      page.show({ always: [], touch: ['Buttons'] })
      expect(page.row.get_subtitle()).toBe('On a touchscreen only, under Pause → Options: Buttons')
    })

    await it('is not there for a game with nothing to change', async () => {
      page.show({ always: [], touch: [] })
      expect(page.row.get_visible()).toBe(false)
    })
    page.close()
  })
}
