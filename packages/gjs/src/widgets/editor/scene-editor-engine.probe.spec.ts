/**
 * The canvas must survive being handed to the scene editor twice: a
 * `Gtk.GLArea` that leaves its parent loses its GL context for good, and the
 * map view then stays blank while the engine still reports ready. Needs GTK
 * and a display, so it skips (counted as ignored) without them.
 */

import { describe, expect, it } from '@gjsify/unit'

import type { SheetDetent } from './sheet-detents.ts'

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

  await describe('PixelRpgSceneEditor zoom readout', async () => {
    const rig = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./scene-editor-engine.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display')
      return
    }

    await it('goes as a run begins, and comes for a step in the run', async () => {
      expect(probe.probeZoomReadout()).toStrictEqual([true, false, true])
    })
  })

  await describe('PixelRpgSceneEditor phone sheet in a window that changes its height', async () => {
    const rig = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./scene-editor-engine.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: GTK has to allocate the sheet')
      return
    }
    const report = probe.probeSheetResize()
    const expected = (detent: SheetDetent) =>
      probe.SHEET_WINDOW_HEIGHTS.map((windowHeight) => probe.sheetHeightAt(detent, windowHeight))

    await it('keeps Half at its share of the window', async () => {
      expect(report.half).toStrictEqual(expected('half'))
    })

    await it('keeps Full just below the top edge', async () => {
      expect(report.full).toStrictEqual(expected('full'))
    })

    await it('leaves the sheet to a finger that is dragging it', async () => {
      expect(report.dragged).toBe(expected('half')[0] + 100)
    })
  })

  await describe('PixelRpgSceneEditor canvas on phone when a run starts and ends', async () => {
    const rig = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./scene-editor-engine.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: GTK has to allocate the canvas')
      return
    }
    const report = probe.probeRunCanvas()

    await it('gives the run its full height at once, not as the bar slides', async () => {
      expect(report.bar).toBeGreaterThan(0)
      expect(report.atOnce).toBe(probe.RUN_WINDOW.height)
    })

    await it('shows no height in between', async () => {
      expect(report.starting).toStrictEqual([report.editing, probe.RUN_WINDOW.height])
    })

    await it('docks the bar under the canvas again on Stop', async () => {
      expect(report.stoppedBar).toBe(report.bar)
      expect(report.stopped).toBe(report.editing)
    })
  })
}
