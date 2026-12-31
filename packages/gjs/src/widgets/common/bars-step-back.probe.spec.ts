/** The bars over a canvas give way to a hand, never to the keyboard. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('bars over a canvas', async () => {
    const probe = isGjs ? await import('./bars-step-back.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: the bars step back while one draws')
      return
    }

    await it('are away while one draws or moves the view, and back after it', async () => {
      const rig = new probe.BarsRig()
      rig.press()
      expect(rig.isAway).toBe(false)
      rig.moveBy(40)
      expect(rig.isAway).toBe(true)
      rig.letGo()
      expect(rig.isAway).toBe(true)
      rig.untilBack()
      rig.scroll()
      expect(rig.isAway).toBe(true)
      rig.untilBack()
      rig.close()
    })

    await it('stay for a tap that wanders, for a pointer that only passes, and where they may not go', async () => {
      const rig = new probe.BarsRig()
      rig.moveBy(200)
      rig.press()
      rig.moveBy(4)
      expect(rig.isAway).toBe(false)
      rig.isAllowed = false
      rig.moveBy(40)
      expect(rig.isAway).toBe(false)
      rig.close()
    })

    await it('stay while the focus is in one of them, and come back at once when it gets there', async () => {
      const rig = new probe.BarsRig()
      rig.focusBar()
      rig.press()
      rig.moveBy(40)
      rig.scroll()
      expect(rig.isAway).toBe(false)
      rig.focusCanvas()
      rig.moveBy(60)
      expect(rig.isAway).toBe(true)
      rig.focusBar()
      expect(rig.isAway).toBe(false)
      rig.close()
    })
  })
}
