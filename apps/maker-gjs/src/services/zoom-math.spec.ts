/**
 * What the readout says of the camera (`EngineController`'s
 * `onCameraZoomChanged` filter), pinned independently of the gi-bound engine widget.
 */

import { describe, expect, it } from '@gjsify/unit'

import { shouldReportZoomChange, ZoomReport } from './zoom-math.ts'

export default async () => {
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
