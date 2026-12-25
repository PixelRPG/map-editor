/** The first tips beside something that lies over the map. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; the node target stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('CoachMarks — held', async () => {
    const rig = isGjs ? await import('../editor/pixel-probe.ts') : null
    const probe = isGjs ? await import('./coach-marks.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: a tip goes away and comes back')
      return
    }

    await it('takes the tip away, brings the same one back, and leaves an asked-for one', async () => {
      expect(probe.heldTour()).toStrictEqual(['brush', null, null, 'brush', 'play', 'asked'])
    })

    await it('says how tall it is, for what it would lie on, and gives the room back', async () => {
      const { px, givenBack } = probe.roomForTip()
      expect(px).toBeGreaterThan(30)
      expect(givenBack).toBe(true)
    })
  })
}
