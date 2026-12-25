import { describe, expect, it } from '@gjsify/unit'

import {
  clampCameraFocus,
  easeProgress,
  PLAY_MIN_TILES,
  PLAY_ZOOM_MS,
  playSteps,
  restCameraAxis,
  transitionScale,
  wholeMapZoom,
} from './play-camera.ts'

const MAP = { width: 640, height: 480 }
const MAX_ZOOM = 8
const TILE = { width: 16, height: 16 }

export default async () => {
  await describe('clampCameraFocus', async () => {
    await it('leaves a focus well inside the map untouched', async () => {
      const focus = clampCameraFocus({ x: 320, y: 240 }, MAP, { width: 400, height: 300 })
      expect(focus.x).toBe(320)
      expect(focus.y).toBe(240)
    })

    await it('pushes the view off the left and top edges back in', async () => {
      const focus = clampCameraFocus({ x: 10, y: 5 }, MAP, { width: 400, height: 300 })
      expect(focus.x).toBe(200)
      expect(focus.y).toBe(150)
    })

    await it('pushes the view off the right and bottom edges back in', async () => {
      const focus = clampCameraFocus({ x: 9000, y: 9000 }, MAP, { width: 400, height: 300 })
      expect(focus.x).toBe(440)
      expect(focus.y).toBe(330)
    })

    // The case excalibur's LimitCameraBoundsStrategy is missing: its
    // branches would answer 400/300 here — the view's own half-size —
    // which parks a small room against the top-left of the window.
    await it('centres a map smaller than the view on both axes', async () => {
      const focus = clampCameraFocus({ x: 0, y: 0 }, { width: 160, height: 128 }, { width: 800, height: 600 })
      expect(focus.x).toBe(80)
      expect(focus.y).toBe(64)
    })

    await it('centres on one axis while clamping the other', async () => {
      const focus = clampCameraFocus({ x: 0, y: 9000 }, { width: 160, height: 480 }, { width: 800, height: 300 })
      expect(focus.x).toBe(80)
      expect(focus.y).toBe(330)
    })

    await it('centres when the view is exactly the size of the map', async () => {
      const focus = clampCameraFocus({ x: 11, y: 11 }, MAP, MAP)
      expect(focus.x).toBe(320)
      expect(focus.y).toBe(240)
    })

    // A map that has not loaded reports zero columns; moving the camera
    // to the origin for it would be a visible jump on every Play.
    await it('leaves the focus alone when the map has no size yet', async () => {
      const focus = clampCameraFocus({ x: 123, y: 456 }, { width: 0, height: 0 }, { width: 800, height: 600 })
      expect(focus.x).toBe(123)
      expect(focus.y).toBe(456)
    })

    await it('leaves the focus alone when the view has no size yet', async () => {
      const focus = clampCameraFocus({ x: 123, y: 456 }, MAP, { width: 0, height: 0 })
      expect(focus.x).toBe(123)
      expect(focus.y).toBe(456)
    })

    await it('survives a non-finite focus', async () => {
      const focus = clampCameraFocus({ x: Number.NaN, y: 240 }, MAP, { width: 400, height: 300 })
      expect(Number.isNaN(focus.x)).toBe(true)
      expect(focus.y).toBe(240)
    })
  })

  await describe('playSteps', async () => {
    const desktop = { width: 1280, height: 800 }
    const phone = { width: 360, height: 640 }

    await it('opens a big map at the tile budget on a desktop window', async () => {
      // 800 / (10 rows × 16 px) = 5 exactly; width would allow 5.33.
      const { rest } = playSteps({
        resolution: desktop,
        map: { width: 1600, height: 1280 },
        tile: TILE,
        maxZoom: MAX_ZOOM,
      })
      expect(rest).toBe(5)
    })

    await it('zooms further in so a map smaller than the budget fills the window', async () => {
      // A 10 × 8 interior: the tile budget would leave it floating in a
      // frame of void, so the whole-map-fits floor (6.25) wins instead.
      const { rest } = playSteps({
        resolution: desktop,
        map: { width: 160, height: 128 },
        tile: TILE,
        maxZoom: MAX_ZOOM,
      })
      expect(rest).toBe(6)
    })

    await it('fills an upright phone with a map that is larger than what it shows', async () => {
      const on = (map: { width: number; height: number }, pixelRatio = 1) =>
        playSteps({ resolution: phone, pixelRatio, map, tile: TILE, maxZoom: MAX_ZOOM }).rest
      // 30 rows are 480 px high at 1, and 640 is there to fill.
      expect(on(MAP)).toBe(2)
      expect(on(MAP, 2)).toBe(3)
      expect(on({ width: 320, height: 240 })).toBe(3)
      // Enough rows as it is.
      expect(on({ width: 640, height: 640 })).toBe(1)
    })

    await it('makes no tile larger than a thumb for that, and shows a small map whole', async () => {
      const on = (map: { width: number; height: number }, pixelRatio = 1) =>
        playSteps({ resolution: phone, pixelRatio, map, tile: TILE, maxZoom: MAX_ZOOM }).rest
      expect(on({ width: 640, height: 160 })).toBe(3)
      expect(on({ width: 640, height: 160 }, 2)).toBe(6)
      expect(on({ width: 160, height: 128 })).toBe(2)
    })

    await it('never shows fewer tiles than promised', async () => {
      for (const resolution of [desktop, phone, { width: 720, height: 540 }, { width: 1920, height: 1080 }]) {
        const { rest } = playSteps({ resolution, map: { width: 3200, height: 3200 }, tile: TILE, maxZoom: MAX_ZOOM })
        expect(resolution.width / (rest * TILE.width) >= PLAY_MIN_TILES.columns).toBe(true)
        expect(resolution.height / (rest * TILE.height) >= PLAY_MIN_TILES.rows).toBe(true)
      }
    })

    await it('scales the budget with the tile size', async () => {
      // 32 px tiles want twice the room, so half the magnification.
      const { rest } = playSteps({
        resolution: desktop,
        map: { width: 3200, height: 3200 },
        tile: { width: 32, height: 32 },
        maxZoom: MAX_ZOOM,
      })
      expect(rest).toBe(2)
    })

    await it('ignores a map whose size is not known yet', async () => {
      const { rest } = playSteps({ resolution: desktop, map: { width: 0, height: 0 }, tile: TILE, maxZoom: MAX_ZOOM })
      expect(rest).toBe(5)
    })

    await it('falls back to 1 when the window has not been sized yet', async () => {
      const { rest } = playSteps({ resolution: { width: 0, height: 0 }, map: MAP, tile: TILE, maxZoom: MAX_ZOOM })
      expect(rest).toBe(1)
    })

    await it('falls back to 1 on a garbage tile size', async () => {
      const { rest } = playSteps({
        resolution: desktop,
        map: MAP,
        tile: { width: Number.NaN, height: 16 },
        maxZoom: MAX_ZOOM,
      })
      expect(rest).toBe(1)
    })

    await it('stays inside the zoom bounds at both ends', async () => {
      const { rest: tooBig } = playSteps({
        resolution: { width: 40000, height: 40000 },
        map: { width: 80000, height: 80000 },
        tile: TILE,
        maxZoom: MAX_ZOOM,
      })
      expect(tooBig).toBe(MAX_ZOOM)

      const { rest: tooSmall } = playSteps({
        resolution: { width: 24, height: 16 },
        map: MAP,
        tile: TILE,
        maxZoom: MAX_ZOOM,
      })
      // A window smaller than one game screen crops at 1:1, never below.
      expect(tooSmall).toBe(1)
    })
  })

  await describe('playSteps — how far the player may zoom', async () => {
    const steps = (width: number, height: number, map: { width: number; height: number }, pixelRatio = 1) =>
      playSteps({ resolution: { width, height }, pixelRatio, map, tile: TILE, maxZoom: MAX_ZOOM })
    const BIG = { width: 3200, height: 3200 }

    await it('is one step either side, in device pixels, at every display scale', async () => {
      // Hand-computed: floor(800 × ratio / 160).
      for (const [ratio, rest] of [
        [1, 5],
        [1.25, 6],
        [1.5, 7],
        [2, 10],
      ] as const) {
        expect(steps(1280, 800, BIG, ratio)).toStrictEqual({ rest, min: rest - 1, max: rest + 1 })
      }
    })

    await it('never goes past the whole map', async () => {
      // The whole 16 x 10 tile map just fits at 5, so there is nothing further out.
      expect(steps(1280, 800, { width: 256, height: 160 })).toStrictEqual({ rest: 5, min: 5, max: 6 })
      expect(steps(1280, 800, { width: 160, height: 128 })).toStrictEqual({ rest: 6, min: 6, max: 7 })
    })

    await it('never goes below one device pixel or above the largest zoom', async () => {
      expect(steps(360, 640, BIG)).toStrictEqual({ rest: 1, min: 1, max: 2 })
      expect(steps(40000, 40000, BIG)).toStrictEqual({ rest: 8, min: 8, max: 8 })
    })
  })

  await describe('transitionScale', async () => {
    await it('starts where it was, ends exactly on the whole step and never leaves the way between', async () => {
      for (const [from, to] of [
        [2, 3],
        [3, 2],
        [2.37, 1],
        [7.6, 8],
      ] as const) {
        expect(Math.abs(transitionScale(from, to, 0) - from) < 1e-9).toBe(true)
        expect(transitionScale(from, to, PLAY_ZOOM_MS)).toBe(to)
        expect(transitionScale(from, to, 5000)).toBe(to)
        let last: number = from
        for (let ms = 10; ms <= PLAY_ZOOM_MS; ms += 10) {
          const now = transitionScale(from, to, ms)
          expect(Math.sign(now - last)).toBe(Math.sign(to - from))
          last = now
        }
      }
    })

    await it('is even in log space: in and out are mirror images', async () => {
      for (const ms of [30, 100, 150]) {
        const product = transitionScale(2, 4, ms) * transitionScale(4, 2, ms)
        expect(Math.abs(product - 8) < 1e-9).toBe(true)
      }
    })
  })

  await describe('restCameraAxis', async () => {
    /** Distance of the view's left edge from the map's, in device pixels. */
    const edge = (focus: number, map: number, viewport: number, k: number) =>
      restCameraAxis(focus, map, viewport / k, k) * k - viewport / 2

    await it('puts the view on whole device pixels wherever the hero is', async () => {
      for (const viewport of [800, 1001]) {
        for (const k of [1, 3, 4]) {
          for (let focus = 0; focus <= 1600; focus += 7.3) {
            const at = edge(focus, 1600, viewport, k)
            expect(Math.abs(at - Math.round(at)) < 1e-6).toBe(true)
          }
        }
      }
    })

    await it('never shows the void, also on an odd surface', async () => {
      expect(edge(0, 1600, 1001, 3)).toBe(0)
      expect(Math.round(edge(9999, 1600, 1001, 3))).toBe(4800 - 1001)
    })

    await it('centres a map smaller than the view, to the pixel', async () => {
      expect(Math.round(edge(0, 160, 1001, 3))).toBe(-261) // 521 px left over: 261 and 260
    })

    await it('does not clamp to a map without a size', async () => {
      expect(restCameraAxis(100, 0, 200, 2)).toBe(100)
      expect(Number.isNaN(restCameraAxis(Number.NaN, 1600, 200, 2))).toBe(true)
    })
  })

  await describe('easeProgress', async () => {
    await it('runs from 0 to 1, slow at both ends', async () => {
      expect(easeProgress(0, 400)).toBe(0)
      expect(easeProgress(100, 400)).toBe(0.15625)
      expect(easeProgress(200, 400)).toBe(0.5)
      expect(easeProgress(300, 400)).toBe(0.84375)
      expect(easeProgress(400, 400)).toBe(1)
      expect(easeProgress(900, 400)).toBe(1)
    })

    await it('is a jump for no duration, or an unusable one', async () => {
      expect(easeProgress(0, 0)).toBe(1)
      expect(easeProgress(0, -5)).toBe(1)
      expect(easeProgress(0, Number.NaN)).toBe(1)
    })
  })

  await describe('wholeMapZoom', async () => {
    await it('fits the map to the tighter axis', async () => {
      expect(wholeMapZoom({ width: 800, height: 400 }, { width: 400, height: 400 })).toBe(1)
    })

    await it('leaves the margin on both sides', async () => {
      expect(wholeMapZoom({ width: 1000, height: 1000 }, { width: 800, height: 800 }, 0.1)).toBe(1)
    })

    await it('answers 0 for unusable input', async () => {
      expect(wholeMapZoom({ width: 0, height: 400 }, { width: 400, height: 400 })).toBe(0)
    })
  })
}
