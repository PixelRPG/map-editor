/** From "Run a routine" to the routine. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; the node target stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('"Run a routine" — the way to the routine', async () => {
    const rig = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./routine-visit.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: a row leads to the routine')
      return
    }

    await it('leads to the routine that is chosen', async () => {
      const call = probe.openCall('greet')
      expect(call.subtitle()).toBe('')
      await call.press()
      expect(call.steps).toStrictEqual(['visit greet'])
      call.close()
    })

    await it('says when nothing happens in it yet', async () => {
      const call = probe.openCall('race')
      expect(call.subtitle()).toBe('Nothing happens in it yet')
      call.close()
    })

    await it('leads nowhere without a routine, to a removed one, or to the one it stands in', async () => {
      for (const call of [probe.openCall(''), probe.openCall('gone'), probe.openCall('greet', 'greet')]) {
        expect(call.subtitle()).toBe(null)
        call.close()
      }
    })

    await it('opens a routine that was just made, once it is stored', async () => {
      const call = probe.openCall('')
      await call.makeNew('Wave')
      expect(call.steps).toStrictEqual(['store wave', 'visit wave'])
      // Where closing the page leads back to.
      expect(call.focused()).toBe('Change what it does')
      call.close()
    })
  })
}
