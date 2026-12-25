/** A drawing with all its pixels stays small in the row "Who". Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; the node target stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the picture of a person to choose', async () => {
    const rig = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./person-picture.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: a large drawing makes no row larger')
      return
    }

    await it('makes no row larger, however large the drawing', async () => {
      for (const [width, height] of [
        [1080, 1440],
        [3000, 300],
        [300, 3000],
      ]) {
        const [before, after] = await probe.personRowSize(width, height)
        expect(after).toStrictEqual(before)
      }
    })
  })
}
