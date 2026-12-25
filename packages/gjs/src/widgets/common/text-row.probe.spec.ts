/** A text that is longer than its row fades at the end; one that fits is left alone. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('a text longer than its row', async () => {
    const probe = isGjs ? await import('./text-row.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: it fades where the row ends')
      return
    }

    await it('fades where the row ends, and only there', async () => {
      expect(probe.fades('Woof! Take my sword, the dragon waits.', 180)).toBe(true)
      expect(probe.fades('Woof! Take my sword, the dragon waits.', 600)).toBe(false)
      expect(probe.fades('Woof!', 180)).toBe(false)
    })
  })
}
