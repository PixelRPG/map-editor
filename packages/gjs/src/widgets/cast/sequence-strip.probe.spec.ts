/**
 * The strip on real buttons. Needs GTK and a display, so it skips
 * (counted as ignored) under the node target and headless runners.
 */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; the node target stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('sequence strip', async () => {
    const rig = isGjs ? await import('../editor/pixel-probe.ts') : null
    const probe = isGjs ? await import('./sequence-strip.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: the strip')
      return
    }
    const list = (...durations: number[]) => durations.map((duration, spriteId) => ({ spriteId, duration }))

    await it('draws longer pictures wider and marks the selected and the playing one', async () => {
      expect(probe.showLists([list(50, 200, 400)], 1, 2)).toStrictEqual({
        widths: [48, 64, 96],
        selected: [1],
        playing: [2],
      })
    })

    await it('follows a list that grows, shrinks and empties', async () => {
      expect(probe.showLists([list(50), list(200, 200, 200), list(400, 50)], 0, -1)).toStrictEqual({
        widths: [96, 48],
        selected: [0],
        playing: [],
      })
      expect(probe.showLists([list(200, 200), []], -1, -1).widths).toStrictEqual([])
    })
  })
}
