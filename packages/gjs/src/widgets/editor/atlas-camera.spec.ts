import { describe, expect, it } from '@gjsify/unit'

import type { SceneRect } from './atlas-canvas.geometry.ts'
import {
  ATLAS_ZOOM_MAX,
  ATLAS_ZOOM_MIN,
  boundsOf,
  clampAtlasZoom,
  drawnRects,
  fitZoom,
  settled,
  startZoom,
  surfaceAround,
  viewAround,
  viewOfAll,
  viewOfStart,
  withinReach,
  worldFitsViewport,
  zoomedView,
} from './atlas-camera.ts'

const rect = (x: number, y: number, w: number, h: number): SceneRect => ({ x, y, w, h })

const DESKTOP = { w: 1280, h: 720 }
const PHONE = { w: 360, h: 640 }

/** Three fields and three rooms, wider than high. */
const world = [
  rect(0, 0, 64, 48),
  rect(90, 0, 24, 18),
  rect(130, 0, 60, 48),
  rect(0, 70, 68, 52),
  rect(90, 70, 20, 16),
  rect(130, 70, 80, 60),
]

export default async () => {
  await describe('atlas-camera', async () => {
    await it('keeps a zoom inside its range, also one that is no number', async () => {
      expect(clampAtlasZoom(0.75)).toBe(0.75)
      expect([clampAtlasZoom(0), clampAtlasZoom(99)]).toStrictEqual([ATLAS_ZOOM_MIN, ATLAS_ZOOM_MAX])
      expect(clampAtlasZoom(Number.NaN)).toBe(ATLAS_ZOOM_MIN)
    })

    await describe('drawnRects', async () => {
      await it('scales every map alike, in whole px and in the order they came', async () => {
        expect(drawnRects(world.slice(0, 2), 1.5)).toStrictEqual([rect(0, 0, 96, 72), rect(135, 0, 36, 27)])
      })

      await it('draws a map without tiles as nothing', async () => {
        expect(drawnRects([rect(5, 5, 0, 20)], 2)[0]).toStrictEqual(rect(10, 10, 0, 0))
      })
    })

    await describe('withinReach', async () => {
      await it('leaves a map alone that a finger hits', async () => {
        const cards = [rect(0, 0, 40, 30), rect(100, 0, 300, 200)]
        expect(withinReach(cards)).toStrictEqual(cards)
      })

      await it('lets a small one grow about its middle, in its own proportions', async () => {
        expect(withinReach([rect(100, 100, 20, 10)])).toStrictEqual([rect(80, 90, 60, 30)])
      })

      await it('lets it grow only as far as nothing is in its way', async () => {
        const [grown, other] = withinReach([rect(0, 0, 15, 15), rect(23, 0, 60, 60)])
        expect(grown.w > 15 && grown.w < 30).toBe(true)
        expect(grown.x + grown.w + 4 <= other.x).toBe(true)
        expect(withinReach([rect(0, 0, 15, 15), rect(19, 0, 60, 60)])[0]).toStrictEqual(rect(0, 0, 15, 15))
      })
    })

    await describe('worldFitsViewport', async () => {
      const world = [rect(1000, 1000, 100, 100), rect(1200, 1000, 100, 80)]

      await it('measures the cards, not their distance from the origin', async () => {
        expect(worldFitsViewport(world, { w: 300, h: 100 })).toBe(true)
        expect(worldFitsViewport(world, { w: 299, h: 100 })).toBe(false)
        expect(worldFitsViewport(world, { w: 300, h: 99 })).toBe(false)
      })

      await it('ignores cards with no drawn size, and counts an empty world as fitting', async () => {
        expect(worldFitsViewport([...world, rect(0, 0, 0, 0)], { w: 300, h: 100 })).toBe(true)
        expect(worldFitsViewport([], { w: 0, h: 0 })).toBe(true)
      })
    })

    await describe('the whole world', async () => {
      await it('is as large as the window allows, with room for the header and the names', async () => {
        for (const page of [{ w: 900, h: 500 }, PHONE]) {
          const cards = drawnRects(world, fitZoom(world, page))
          const { w, h } = boundsOf(cards)
          expect(w <= page.w - 47 && h <= page.h - 115).toBe(true)
          expect(w > page.w - 50 || h > page.h - 118).toBe(true)
        }
      })

      await it('does not depend on where the world lies', async () => {
        const moved = world.map((one) => ({ ...one, x: one.x - 500, y: one.y + 900 }))
        expect(fitZoom(moved, PHONE)).toBe(fitZoom(world, PHONE))
      })

      await it('stays in the range of the camera, also without a map or a window', async () => {
        expect(fitZoom([rect(0, 0, 9e5, 9e5)], DESKTOP)).toBe(ATLAS_ZOOM_MIN)
        expect(fitZoom([rect(0, 0, 4, 4)], DESKTOP)).toBe(ATLAS_ZOOM_MAX)
        expect(fitZoom([], DESKTOP)).toBe(1)
        expect(fitZoom(world, { w: 0, h: 0 })).toBe(ATLAS_ZOOM_MIN)
      })

      await it('is in the middle of the window, or begins below the header where it is too high', async () => {
        expect(viewOfAll([rect(100, 100, 200, 100)], { w: 400, h: 300 })).toStrictEqual(rect(0, 0, 400, 300))
        expect(viewOfAll([rect(0, 0, 200, 5000)], { w: 400, h: 300 }).y).toBe(-48)
      })
    })

    await describe('what a game opens with', async () => {
      await it('is the whole world where one knows the maps by it', async () => {
        expect(startZoom(world, DESKTOP)).toBe(fitZoom(world, DESKTOP))
      })

      await it('is closer where they would be too small, on a phone a little less', async () => {
        // The map of middling size has a shorter side of 48.
        const large = [...world, ...world.map((one) => ({ ...one, y: one.y + 5000 }))]
        expect(startZoom(large, DESKTOP)).toBe(64 / 48)
        expect(startZoom(large, PHONE, true)).toBe(52 / 48)
      })

      await it('has the start in the middle, but not the empty edge of the world', async () => {
        const cards = world.map((one) => rect(one.x * 4, one.y * 4, one.w * 4, one.h * 4))
        const page = { w: 400, h: 300 }
        const atCorner = viewOfStart(cards, cards[0], page)
        expect([atCorner.x, atCorner.y]).toStrictEqual([-24, -48])
        const atSide = viewOfStart(cards, cards[5], page)
        expect([atSide.x, atSide.y]).toStrictEqual([210 * 4 + 24 - 400, 100 * 4 - 150])
      })

      await it('has what one sees in the middle of the height, not all there is', async () => {
        const cards = [rect(0, 0, 300, 100), rect(0, 150, 300, 100), rect(2000, 900, 300, 300)]
        // Two maps are seen, 250 px high together.
        expect(viewOfStart(cards, cards[0], PHONE)).toStrictEqual({ x: -24, y: (250 - 640) / 2, ...PHONE })
      })
    })

    await describe('zooming', async () => {
      const view = rect(400, 300, 800, 600)

      await it('keeps what lies under the pointer there', async () => {
        const next = zoomedView(view, { x: 200, y: 100 }, 1, 2.5)
        expect([(next.x + 200) / 2.5, (next.y + 100) / 2.5]).toStrictEqual([600, 400])
      })

      await it('goes back to where it was', async () => {
        const back = zoomedView(zoomedView(view, { x: 37, y: 91 }, 1, 2), { x: 37, y: 91 }, 2, 1)
        expect(back).toStrictEqual(view)
      })
    })

    await describe('settled', async () => {
      const page = { w: 400, h: 300 }

      await it('leaves a world smaller than the window in its middle', async () => {
        const wide = { w: 600, h: 400 }
        expect(settled({ x: 77, y: -31, ...wide }, [rect(0, 0, 30, 30)])).toStrictEqual({ x: -285, y: -185, ...wide })
      })

      await it('does not go far beyond the last map of a larger one', async () => {
        const cards = [rect(0, 0, 2000, 2000)]
        expect(settled({ x: 700, y: 800, ...page }, cards)).toStrictEqual({ x: 700, y: 800, ...page })
        expect(settled({ x: -900, y: 9000, ...page }, cards)).toStrictEqual({ x: -180, y: 1880, ...page })
      })

      await it('lets every map come out from under a bar, however large the world is', async () => {
        const BAR = 60
        for (const side of [10, 239, 241, 400, 600, 601, 5000]) {
          const cards = [rect(0, 0, side, side)]
          const [low, high] = [
            settled({ x: -9e9, y: -9e9, ...page }, cards),
            settled({ x: 9e9, y: 9e9, ...page }, cards),
          ]
          const free = [-low.x, -low.y, high.x + high.w - side, high.y + high.h - side]
          expect(free.every((px) => px >= BAR)).toBe(true)
        }
      })
    })

    await it('has a surface with room for the world and for what the window shows', async () => {
      const cards = [rect(0, 0, 100, 100)]
      expect(surfaceAround(cards, rect(0, 0, 50, 50))).toStrictEqual(rect(-180, -180, 460, 460))
      expect(surfaceAround(cards, rect(-300.5, 0, 50, 900))).toStrictEqual(rect(-301, -180, 581, 1080))
    })

    await it('puts the middle of a map in the middle of the window', async () => {
      expect(viewAround(rect(100, 100, 50, 20), { w: 400, h: 300 })).toStrictEqual(rect(-75, -40, 400, 300))
    })
  })
}
