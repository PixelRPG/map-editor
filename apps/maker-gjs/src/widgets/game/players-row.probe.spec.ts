/** Game › Rules, "How many can play together": what the row shows and what a tap reports. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('Game › Rules — how many can play together', async () => {
    const probe = isGjs ? await import('./players-row.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: the row and its choice')
      return
    }

    await it('shows what the project says and reports only another choice', async () => {
      expect(probe.pickPlayers(1, [])).toStrictEqual({ shown: 0, chosen: [] })
      expect(probe.pickPlayers(1, [1, 1, 3])).toStrictEqual({ shown: 0, chosen: [2, 4] })
      expect(probe.pickPlayers(4, [0])).toStrictEqual({ shown: 3, chosen: [1] })
    })
  })
}
