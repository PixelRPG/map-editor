/** Each page leads to what was deleted on it. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the row for what was deleted', async () => {
    const probe = isGjs ? await import('./deleted-parts.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: the row is there while a map can be brought back')
      return
    }

    const isThere = async () => {
      expect(await probe.rowThroughADelete()).toStrictEqual({ row: [false, true, true, false], isBack: true })
    }
    // Two games are read from disk, more slowly on a busy machine and behind specs that left many windows:
    // GJS keeps each with its wiring, and with seventy of them every collection takes three times as long.
    await it('is there while a map can be brought back, also after the game was opened again', isThere, 40_000)

    const isOnItsPage = async () => {
      const pages = ['graphics', 'characters', 'things', 'items', 'tasks', 'flags', 'routines']
      expect(await probe.rowsOfThePages()).toStrictEqual(
        Object.fromEntries(pages.map((page) => [page, { rows: [page], left: 0 }])),
      )
    }
    await it('is on the page where it was deleted, and nowhere else', isOnItsPage, 40_000)
  })
}
