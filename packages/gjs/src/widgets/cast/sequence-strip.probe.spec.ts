/**
 * The strip on real buttons. Needs GTK and a display, so it skips
 * (counted as ignored) under the node target and headless runners.
 */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; the node target stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('sequence strip: a tap', async () => {
    const rig = isGjs ? await import('../editor/pixel-probe.ts') : null
    const probe = isGjs ? await import('./sequence-strip.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: the tap')
      return
    }

    await it('selects the picture and never changes the list', async () => {
      const run = probe.tapEveryPicture([6, 7, 8].map((spriteId) => ({ spriteId, duration: 200 })))
      expect(run.sprites).toStrictEqual([6, 7, 8])
      expect(run.selected).toBe(2)
      expect(run.marked).toStrictEqual([2])
    })
  })
}
