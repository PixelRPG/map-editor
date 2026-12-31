/**
 * Pure camera-zoom math used by `EngineController.stepZoom` (button/key
 * zoom) and its `onCameraZoomChanged` filter (OSD-label de-spam), pinned
 * independently of the gi-bound engine widget.
 */

import { describe, expect, it } from '@gjsify/unit'

import { ZOOM_MAX, ZOOM_MIN, calculateNextZoom, shouldReportZoomChange, ZoomReport } from './zoom-math.ts'

export default async () => {
  await describe('calculateNextZoom', async () => {
    await it('steps up by delta, rounded to one decimal', async () => {
      expect(calculateNextZoom(1, 0.2)).toBe(1.2)
      expect(calculateNextZoom(2, 0.2)).toBe(2.2)
    })

    await it('quantises to tenths (rounds independently each step)', async () => {
      expect(calculateNextZoom(1.05, 0.001)).toBe(1.1)
      expect(calculateNextZoom(1.234, 0.567)).toBe(1.8)
      // 0.05 + 0.1 rounds to 0.2 — repeated steps != initial + Σdeltas.
      expect(calculateNextZoom(0.05, 0.1)).toBe(0.2)
    })

    await it('clamps to the max bound', async () => {
      expect(calculateNextZoom(7.9, 0.2)).toBe(ZOOM_MAX)
      expect(calculateNextZoom(7.95, 0.1)).toBe(ZOOM_MAX)
      expect(calculateNextZoom(10, 0)).toBe(ZOOM_MAX)
    })

    await it('goes on from every zoom a run can end with', async () => {
      for (const zoom of [4, 5, 6]) {
        expect([calculateNextZoom(zoom, 0.2), calculateNextZoom(zoom, -0.2)]).toStrictEqual([zoom + 0.2, zoom - 0.2])
      }
    })

    await it('clamps to the min bound', async () => {
      expect(calculateNextZoom(0.1, -0.05)).toBe(ZOOM_MIN)
      expect(calculateNextZoom(0.2, -1)).toBe(ZOOM_MIN)
      expect(calculateNextZoom(0, 0)).toBe(ZOOM_MIN)
    })

    await it('is a no-op for a zero delta on an in-range value', async () => {
      expect(calculateNextZoom(1, 0)).toBe(1)
    })
  })

  await describe('shouldReportZoomChange', async () => {
    await it('reports only what the percent label shows', async () => {
      expect(shouldReportZoomChange(1, 1)).toBe(false)
      expect(shouldReportZoomChange(1.004, 1)).toBe(false)
      expect(shouldReportZoomChange(0.996, 1)).toBe(false)
      expect(shouldReportZoomChange(1.01, 1)).toBe(true)
      expect(shouldReportZoomChange(2, 1)).toBe(true)
    })

    await it('lets the tail of an eased step arrive', async () => {
      let last = 1
      for (const zoom of [1.7, 1.93, 1.985, 1.992, 1.997, 1.9995, 2]) {
        if (shouldReportZoomChange(zoom, last)) last = zoom
      }
      expect(Math.round(last * 100)).toBe(200)
    })
  })

  await describe('ZoomReport', async () => {
    const run = {}

    await it('tells what somebody asked for, in the editor and in a run', async () => {
      const report = new ZoomReport()
      expect([report.isNews(1.5, null), report.isNews(1.5, null)]).toStrictEqual([true, false])
      report.isNews(3, run)
      expect([report.isNews(3.4, run), report.isNews(4, run)]).toStrictEqual([true, true])
    })

    await it('keeps quiet about the zoom a run begins with, sets again and leaves behind', async () => {
      const report = new ZoomReport()
      report.isNews(1.5, null)
      const surfaceGrew = {}
      const told = [report.isNews(3, run), report.isNews(3, run), report.isNews(4, surfaceGrew)]
      expect([...told, report.isNews(4, null), report.isNews(4, null)]).toStrictEqual(Array(5).fill(false))
      expect(report.isNews(4.2, null)).toBe(true)
    })
  })
}
