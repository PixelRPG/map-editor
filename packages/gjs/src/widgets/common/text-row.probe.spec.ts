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
      expect(probe.twoRows(line, 180)).toStrictEqual({ isInTwoRows: true, isHigher: true, isPencilInTheMiddle })
      expect(probe.twoRows(line, 600)).toStrictEqual({ isInTwoRows: false, isHigher: false, isPencilInTheMiddle })
      expect(probe.twoRows('Woof!', 180)).toStrictEqual({ isInTwoRows: false, isHigher: false, isPencilInTheMiddle })
    })
  })
}
