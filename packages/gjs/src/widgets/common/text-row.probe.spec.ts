/** A text that is longer than its row shows a second one; one that fits is left alone. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('a text longer than its row', async () => {
    const probe = isGjs ? await import('./text-row.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: it goes on in a second row')
      return
    }

    await it('goes on in a second row, and only then takes room for it', async () => {
      const isPencilInTheMiddle = true
      const line = 'Woof! Take my sword, the dragon waits.'
      expect(probe.rowsOf(line, 180)).toStrictEqual({ rows: 2, isPencilInTheMiddle })
      expect(probe.rowsOf(line, 600)).toStrictEqual({ rows: 1, isPencilInTheMiddle })
      expect(probe.rowsOf('Woof!', 180)).toStrictEqual({ rows: 1, isPencilInTheMiddle })
    })

    await it('takes a third row where it may, and only if it needs it', async () => {
      const isPencilInTheMiddle = true
      const long = 'Woof! Take my sword, the dragon waits. And take the shield, and the bread, and my old hat.'
      expect(probe.rowsOf(long, 180)).toStrictEqual({ rows: 2, isPencilInTheMiddle })
      expect(probe.rowsOf(long, 180, 3)).toStrictEqual({ rows: 3, isPencilInTheMiddle })
      expect(probe.rowsOf('Woof! Take my sword.', 180, 3)).toStrictEqual({ rows: 2, isPencilInTheMiddle })
    })
  })
}
