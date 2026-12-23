/**
 * The canvas must survive being handed to the scene editor twice: a
 * `Gtk.GLArea` that leaves its parent loses its GL context for good, and the
 * map view then stays blank while the engine still reports ready. Needs GTK
 * and a display, so it skips (counted as ignored) without them.
 */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('PixelRpgSceneEditor.setEngine', async () => {
    const rig = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./scene-editor-engine.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: the slotted widget has to be realized')
      return
    }
    const report = probe.probeEngineSlot()

    await it('leaves the widget realized when it is set again', async () => {
      expect(report.afterSameWidget).toBe(0)
    })

    await it('takes the widget out when the slot is cleared', async () => {
      expect(report.afterClear).toBe(1)
      expect(report.cleared).toBe(true)
    })
  })
}
