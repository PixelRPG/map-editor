/**
 * A number row must let a swipe and the wheel scroll the page. Needs GTK and a
 * display.
 */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('number row', async () => {
    const probe = isGjs ? await import('./number-row.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: a swipe and the wheel leave the number alone')
      return
    }

    await it('hears no swipe, and the wheel only with the focus', async () => {
      const result = probe.handlers()
      expect(result.swipes).toStrictEqual([false])
      expect(result.wheelAway).toStrictEqual([false])
      expect(result.wheelFocused).toStrictEqual([true])
    })

    await it('keeps the wheel off a slider until it has the focus', async () => {
      const result = probe.sliderHandlers()
      expect(result.wheelAway).toStrictEqual([false])
      expect(result.wheelFocused).toStrictEqual([true])
    })
  })
}
