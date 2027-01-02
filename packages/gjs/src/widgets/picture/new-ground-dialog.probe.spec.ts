/** What is asked about a new ground, on a phone. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; the node target stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

const PHONE = { width: 360, height: 640 }
/** "Dark line" goes onto two lines somewhere among these. In German it does with the usual letters. */
const LETTERS = [1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.75]

export default async () => {
  await describe('the question about a new ground', async () => {
    const rig = isGjs ? await import('../editor/pixel-probe.ts') : null
    const probe = isGjs ? await import('./new-ground-dialog.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: the edges on a phone')
      return
    }

    for (const letters of LETTERS) {
      await it(`shows the edges with all their words, with letters at ${letters}`, async () => {
        expect(await probe.hiddenBelow(PHONE, letters)).toBe(0)
      })
    }
  })
}
