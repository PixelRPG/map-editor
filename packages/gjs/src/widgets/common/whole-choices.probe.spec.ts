/** Long choices on a phone. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; the node target stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

const ALIKE = [
  'Die Spielfigur drückt den Aktionsknopf',
  'Deine Spielfigur geht darauf',
  'Deine Spielfigur geht davon weg',
]

export default async () => {
  await describe('The choices of a row', async () => {
    const rig = isGjs ? await import('../editor/pixel-probe.ts') : null
    const probe = isGjs ? await import('./whole-choices.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: long choices on a phone')
      return
    }

    await it('are read to their end on a phone, the chosen one ticked', async () => {
      const read = await probe.openChoice('Wann …', ALIKE, 1)
      expect(read.listed).toStrictEqual(ALIKE)
      expect(read.cut).toStrictEqual([])
      expect(read.ticked).toStrictEqual([ALIKE[1]])
      expect(read.under).toBe(ALIKE[1])
      expect(read.fits).toBe(true)
    })

    await it('stay beside the title while they are short', async () => {
      const read = await probe.openChoice('Art', ['Ja', 'Nein'], 0)
      expect(read.listed).toStrictEqual(['Ja', 'Nein'])
      expect(read.under === 'Ja').toBe(false)
    })
  })
}
