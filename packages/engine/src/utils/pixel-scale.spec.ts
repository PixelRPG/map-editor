import { describe, expect, it } from '@gjsify/unit'

import {
  deviceViewport,
  largeUiScale,
  letterbox,
  pixelScale,
  UI_DESIGN,
  uiDesignFor,
  uiScale,
  zoomForPixelScale,
} from './pixel-scale.ts'

// 15 × 10 tiles of 16 px: the smallest window a run promises.
const BUDGET = { width: 240, height: 160 }
const BIG_MAP = { width: 3200, height: 3200 }

const PHONE = { width: 400, height: 880 }
const DESKTOP = { width: 1920, height: 1200 }

// Hand-computed: min(vw / 240, vh / 160), floored.
const EXPECTED: ReadonlyArray<{ ratio: number; phone: number; desktop: number }> = [
  { ratio: 1, phone: 1, desktop: 7 },
  { ratio: 1.25, phone: 2, desktop: 9 },
  { ratio: 1.5, phone: 2, desktop: 11 },
  { ratio: 2, phone: 3, desktop: 15 },
]

export default async () => {
  await describe('pixelScale', async () => {
    for (const { ratio, phone, desktop } of EXPECTED) {
      await it(`picks a whole k at ${ratio * 100} % display scale`, async () => {
        expect(pixelScale({ viewport: deviceViewport(PHONE, ratio), content: BUDGET })).toBe(phone)
        expect(pixelScale({ viewport: deviceViewport(DESKTOP, ratio), content: BUDGET })).toBe(desktop)
      })
    }

    await it('never drops below 1 for a viewport smaller than one game screen', async () => {
      expect(pixelScale({ viewport: { width: 100, height: 50 }, content: BUDGET })).toBe(1)
      expect(pixelScale({ viewport: { width: 1, height: 1 }, content: BUDGET })).toBe(1)
    })

    await it('falls back to 1 on unusable input', async () => {
      expect(pixelScale({ viewport: { width: 0, height: 100 }, content: BUDGET })).toBe(1)
      expect(pixelScale({ viewport: DESKTOP, content: { width: 0, height: 0 } })).toBe(1)
      expect(pixelScale({ viewport: { width: Number.NaN, height: 100 }, content: BUDGET })).toBe(1)
    })

    await it('lets the tighter axis decide', async () => {
      expect(pixelScale({ viewport: { width: 2400, height: 400 }, content: BUDGET })).toBe(2)
      expect(pixelScale({ viewport: { width: 480, height: 4000 }, content: BUDGET })).toBe(2)
    })

    await it('honours a cap, but never below 1', async () => {
      expect(pixelScale({ viewport: DESKTOP, content: BUDGET, max: 4 })).toBe(4)
      expect(pixelScale({ viewport: DESKTOP, content: BUDGET, max: 0 })).toBe(7)
    })

    await it('shows a map smaller than the budget as large as it fits', async () => {
      expect(pixelScale({ viewport: DESKTOP, content: { width: 160, height: 128 } })).toBe(9)
    })

    await it('is the same for a map that is bigger than the viewport', async () => {
      expect(pixelScale({ viewport: DESKTOP, content: BIG_MAP })).toBe(1)
    })
  })

  await describe('deviceViewport', async () => {
    await it('rounds like the GL drawing buffer', async () => {
      const v = deviceViewport({ width: 401, height: 881 }, 1.25)
      expect(v.width).toBe(501)
      expect(v.height).toBe(1101)
    })

    await it('treats a garbage ratio as 1', async () => {
      expect(deviceViewport(PHONE, 0).width).toBe(400)
      expect(deviceViewport(PHONE, Number.NaN).height).toBe(880)
    })
  })

  await describe('zoom conversion', async () => {
    await it('turns k into a logical-pixel camera zoom', async () => {
      for (const ratio of [1, 1.25, 1.5, 2]) {
        for (const k of [1, 2, 3, 7, 15]) {
          expect(Math.abs(zoomForPixelScale(k, ratio) * ratio - k) < 1e-9).toBe(true)
        }
      }
    })
  })

  await describe('uiScale', async () => {
    await it('lays a tall surface out against the tall design', async () => {
      expect(uiDesignFor({ width: 1080, height: 2340 })).toBe(UI_DESIGN.portrait)
      expect(uiDesignFor({ width: 2340, height: 1080 })).toBe(UI_DESIGN.landscape)
      expect(uiDesignFor({ width: 600, height: 600 })).toBe(UI_DESIGN.landscape)
    })

    await it('gives a dense phone the same scale either way up', async () => {
      expect(uiScale(deviceViewport({ width: 360, height: 780 }, 3))).toBe(3)
      expect(uiScale(deviceViewport({ width: 780, height: 360 }, 3))).toBe(3)
    })

    await it('keeps its size in a window that is lower by the bars of a browser', async () => {
      const at = (width: number, height: number) => uiScale({ width, height })
      expect([600, 633, 720, 800].map((height) => at(1280, height))).toStrictEqual([2, 2, 2, 2])
      expect(at(1366, 625)).toBe(2)
      expect([at(1920, 950), at(1920, 1080), at(3840, 2160)]).toStrictEqual([3, 3, 6])
    })

    await it('stays small where the next size has no room', async () => {
      expect([uiScale({ width: 800, height: 500 }), uiScale({ width: 360, height: 640 })]).toStrictEqual([1, 1])
    })

    await it('never goes below one device pixel per UI pixel', async () => {
      expect(uiScale({ width: 200, height: 100 })).toBe(1)
      expect(uiScale({ width: 100, height: 200 })).toBe(1)
    })
  })

  await describe('largeUiScale', async () => {
    await it('is half as large again or more, in whole pixels', async () => {
      const at = (width: number, height: number) => [uiScale({ width, height }), largeUiScale({ width, height })]
      expect(at(360, 640)).toStrictEqual([1, 2])
      expect(at(1280, 720)).toStrictEqual([2, 3])
      expect(at(1920, 1080)).toStrictEqual([3, 5])
      expect(at(1080, 2340)).toStrictEqual([3, 5])
    })

    await it('keeps the room a text box needs, and never gets smaller', async () => {
      expect([largeUiScale({ width: 300, height: 170 }), largeUiScale({ width: 100, height: 60 })]).toStrictEqual([
        1, 1,
      ])
      expect(largeUiScale({ width: 640, height: 360, x: 0, y: 0, k: 4 })).toBe(4)
      expect(largeUiScale({ width: 1280, height: 720, x: 0, y: 0, k: 4 })).toBe(6)
    })
  })

  await describe('letterbox', async () => {
    await it('centres the leftover on whole device pixels', async () => {
      const box = letterbox({ width: 500, height: 1100 }, { width: 480, height: 320 })
      expect(box.left).toBe(10)
      expect(box.right).toBe(10)
      expect(box.top).toBe(390)
      expect(box.bottom).toBe(390)
    })

    await it('puts an odd extra pixel on the right and bottom', async () => {
      const box = letterbox({ width: 501, height: 301 }, { width: 480, height: 300 })
      expect(box.left).toBe(10)
      expect(box.right).toBe(11)
      expect(box.top).toBe(0)
      expect(box.bottom).toBe(1)
    })

    await it('has no border on an axis the picture overflows', async () => {
      const box = letterbox({ width: 100, height: 100 }, { width: 240, height: 160 })
      expect(box.left + box.right + box.top + box.bottom).toBe(0)
    })
  })
}
