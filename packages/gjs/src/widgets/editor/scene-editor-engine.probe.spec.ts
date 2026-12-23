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

  await describe('PixelRpgSceneEditor.coveredAreas', async () => {
    const rig = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./scene-editor-engine.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: GTK has to lay the pills out')
      return
    }
    const report = probe.probeCoveredAreas()

    await it('names the toolbar and the Stop button of a run on wide', async () => {
      const [toolbar, stop] = report.wide
      expect(report.wide.length).toBe(2)
      expect([toolbar.x + toolbar.width, toolbar.y]).toStrictEqual([1000 - 12, 12])
      expect([stop.x + stop.width, stop.y + stop.height]).toStrictEqual([1000 - 12, 700 - 12])
    })

    await it('names the toolbar alone on phone, and follows a resize', async () => {
      expect(report.phone.length).toBe(1)
      expect(report.resized.length).toBe(1)
      expect(report.resized[0].x + report.resized[0].width).toBe(700 - 12)
    })

    await it('names nothing while another view is shown', async () => {
      expect(report.hidden).toStrictEqual([])
    })
  })
}
