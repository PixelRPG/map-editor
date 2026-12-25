/**
 * The camera's offset for chrome that covers part of the canvas.
 *
 * The sign is the whole test: getting it backwards hides the focused
 * tile *further* behind the sheet, which looks like the focus failing
 * rather than like an arithmetic slip.
 */

import { describe, expect, it } from '@gjsify/unit'

import {
  EMPTY_VIEWPORT_INSET,
  insetCameraTarget,
  normalizeViewportInset,
  openingTarget,
  scrollAlong,
  uncoveredView,
  uncoverTarget,
  type ViewportInset,
} from './viewport-inset.ts'

export default async () => {
  await describe('normalizeViewportInset', async () => {
    await it('keeps a positive inset', async () => {
      expect(normalizeViewportInset({ bottom: 256 }).bottom).toBe(256)
    })

    await it('treats every non-value as no inset', async () => {
      for (const input of [null, undefined, {}, { bottom: 0 }, { bottom: -10 }, { bottom: Number.NaN }]) {
        expect(normalizeViewportInset(input as Partial<ViewportInset>).bottom).toBe(0)
      }
    })
  })

  await describe('insetCameraTarget', async () => {
    await it('moves the camera down so the point rises above the chrome', async () => {
      const target = insetCameraTarget({ x: 100, y: 200 }, { bottom: 256, top: 0 }, 1)
      expect(target.y).toBe(200 + 128)
    })

    await it('leaves the horizontal axis alone', async () => {
      expect(insetCameraTarget({ x: 100, y: 200 }, { bottom: 256, top: 0 }, 1).x).toBe(100)
    })

    await it('measures the inset in screen px, not world units', async () => {
      // At 4× zoom, 256 screen px is 64 world units — half of that is 32.
      expect(insetCameraTarget({ x: 0, y: 0 }, { bottom: 256, top: 0 }, 4).y).toBe(32)
    })

    await it('returns the point unchanged without an inset', async () => {
      const target = insetCameraTarget({ x: 7, y: 9 }, EMPTY_VIEWPORT_INSET, 2)
      expect(target.x).toBe(7)
      expect(target.y).toBe(9)
    })

    await it('falls back to 1× for a nonsense zoom', async () => {
      for (const zoom of [0, -2, Number.NaN]) {
        expect(insetCameraTarget({ x: 0, y: 0 }, { bottom: 10, top: 0 }, zoom).y).toBe(5)
      }
    })
  })

  await describe('openingTarget', async () => {
    const view = { zoom: 2, resolution: { width: 360, height: 640 }, inset: normalizeViewportInset({ top: 60 }) }
    /** Where the map's first and last row are on the canvas. */
    const rows = (height: number, cameraY: number) => [0, height].map((y) => (y - cameraY) * view.zoom + 320)

    await it('has a map that fits whole below the bar, wherever its hero starts', async () => {
      const map = { width: 160, height: 272 }
      const target = openingTarget({ x: 8, y: 264 }, map, view)
      expect(target.x).toBe(80)
      expect(rows(map.height, target.y)).toStrictEqual([78, 622])
    })

    await it('ends a bigger map at the bar when its hero starts at the top, and at the lower edge at the bottom', async () => {
      const map = { width: 800, height: 800 }
      expect(rows(map.height, openingTarget({ x: 400, y: 0 }, map, view).y)[0]).toBe(60)
      expect(rows(map.height, openingTarget({ x: 400, y: 800 }, map, view).y)[1]).toBe(640)
    })

    await it('looks at a hero far from every edge', async () => {
      const target = openingTarget({ x: 400, y: 400 }, { width: 800, height: 800 }, view)
      expect(target).toStrictEqual({ x: 400, y: 385 })
    })
  })

  await describe('uncoverTarget', async () => {
    // A 360x640 phone at zoom 1 with an 80 px bar along the top; the camera looks at (500, 500).
    const view = {
      pos: { x: 500, y: 500 },
      zoom: 1,
      resolution: { width: 360, height: 640 },
      inset: normalizeViewportInset({ top: 80 }),
    }
    const tile = { width: 16, height: 16 }

    await it('leaves the map alone when the figure is in view', async () => {
      expect(uncoverTarget({ x: 500, y: 500 }, tile, view)).toBe(null)
    })

    await it('centres a figure behind the bar in what is left of the canvas', async () => {
      // 20 px below the top edge.
      const figure = { x: 500, y: 200 }
      const target = uncoverTarget(figure, tile, view)
      expect(target).toStrictEqual({ x: 500, y: 160 })
      // On screen it is now in the middle of 80..640.
      expect((figure.y - (target?.y ?? 0)) * view.zoom + 320).toBe(360)
    })

    await it('moves for a figure off the canvas too', async () => {
      expect(uncoverTarget({ x: 900, y: 500 }, tile, view)).toStrictEqual({ x: 900, y: 460 })
    })
  })

  await describe('scrollAlong', async () => {
    const view = { left: 100, top: 100, width: 64, height: 48 }
    const tile = (left: number, top: number) => ({ left, top, width: 16, height: 16 })

    await it('stays while the tile is in view', async () => {
      expect(scrollAlong(tile(100, 132), view)).toStrictEqual({ x: 0, y: 0 })
    })

    await it('goes as far as it has to, on each side', async () => {
      expect(scrollAlong(tile(92, 140), view)).toStrictEqual({ x: -8, y: 8 })
      expect(scrollAlong(tile(160, 90), view)).toStrictEqual({ x: 12, y: -10 })
    })

    await it('puts what is bigger than the view in the middle', async () => {
      expect(scrollAlong({ left: 0, top: 100, width: 100, height: 48 }, view)).toStrictEqual({ x: -82, y: 0 })
    })
  })

  await describe('uncoveredView', async () => {
    await it('is what the chrome leaves, in world pixels', async () => {
      const inset = normalizeViewportInset({ top: 80, bottom: 200 })
      const view = { pos: { x: 500, y: 500 }, zoom: 2, resolution: { width: 360, height: 640 }, inset }
      expect(uncoveredView(view)).toStrictEqual({ left: 410, top: 380, width: 180, height: 180 })
    })
  })
}
