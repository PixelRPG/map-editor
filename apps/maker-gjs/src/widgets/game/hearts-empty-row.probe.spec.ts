/** Game › Rules, "When the hearts are empty": what the row shows and what a tap reports. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

import { HeartsEmpty } from '../../services/game-rules-model.ts'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('Game › Rules — when the hearts are empty', async () => {
    const probe = isGjs ? await import('./hearts-empty-row.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: the row and its choice')
      return
    }

    await it('shows what the project says and reports only another choice', async () => {
      const over = probe.pickOnRow(HeartsEmpty.GameOver, [1])
      expect(over.shown).toBe(0)
      expect(over.chosen).toStrictEqual([HeartsEmpty.GetsUp])
      const up = probe.pickOnRow(HeartsEmpty.GetsUp, [])
      expect(up.shown).toBe(1)
      expect(up.chosen).toStrictEqual([])
    })
  })
}
