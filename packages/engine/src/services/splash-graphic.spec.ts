/** What one sees of something that falls into water: it ends at the line of the water, and rings end at the shore. */

import { describe, expect, it } from '@gjsify/unit'
import { ExcaliburGraphicsContext2DCanvas } from 'excalibur'
import { drawnSprite } from './drawn-sprite.fixture.ts'
import { partUnder, SPLASH_MS, SplashGraphic, SWIMS, swimmerOf } from './splash-graphic.ts'

/** Ten wide and eight high, with room around it. */
const BOX = [
  ...Array.from({ length: 5 }, () => '.'.repeat(16)),
  ...Array.from({ length: 8 }, () => `...${'#'.repeat(10)}...`),
  ...Array.from({ length: 3 }, () => '.'.repeat(16)),
]
const MOMENTS = Array.from({ length: 60 }, (_, i) => (i * SPLASH_MS) / 60)

/** The rows, from the line of the water, in which there is something of the box `ageMs` after the splash, and how dense it is. */
function boxRows(graphic: SplashGraphic, ageMs: number): { readonly rows: number[]; readonly alphas: Set<number> } {
  const { words, width } = drawn(graphic, ageMs)
  const [rows, alphas] = [new Set<number>(), new Set<number>()]
  words.forEach((word, at) => {
    // The box is black, and drops and rings are nearly white.
    if (word === 0 || (word & 0xffffff) !== 0) return
    rows.add(Math.floor(at / width) - graphic.height / 2)
    alphas.add(word >>> 24)
  })
  return { rows: [...rows], alphas }
}

function drawn(graphic: SplashGraphic, ageMs: number) {
  const canvasElement = document.createElement('canvas') as HTMLCanvasElement
  Object.assign(canvasElement, { width: graphic.width, height: graphic.height })
  const ctx = new ExcaliburGraphicsContext2DCanvas({ canvasElement })
  graphic.ageMs = ageMs
  graphic.draw(ctx, 0, 0)
  const { data, width } = ctx.__ctx.getImageData(0, 0, graphic.width, graphic.height)
  return { words: new Uint32Array(data.buffer, data.byteOffset, data.length >> 2), width }
}

const splash = ({ swims = false, isStill = false, isWater = (_x: number, _y: number) => true } = {}) =>
  new SplashGraphic({ swimmer: swimmerOf(drawnSprite(BOX)), swims, isStill, isWater })

export default async () => {
  await describe('how much of a thing is under water', async () => {
    await it('is none at first and all at the end, or what floats stays half out', async () => {
      expect([partUnder(0, false, false), partUnder(SPLASH_MS, false, false)]).toStrictEqual([0, 1])
      expect([partUnder(0, true, false), partUnder(5000, true, false)]).toStrictEqual([0, SWIMS])
      // It dips and comes up again, and then only goes down.
      const parts = MOMENTS.map((ms) => partUnder(ms, false, false))
      const lowest = parts.findIndex((part, i) => part > parts[i + 1])
      expect(lowest > 0).toBe(true)
      const up = parts.findIndex((part, i) => i > lowest && part < parts[i + 1])
      expect(parts.slice(up).every((part, i, all) => i === 0 || part >= all[i - 1])).toBe(true)
    })

    await it('does not change for who wants no motion, till it is gone', async () => {
      const parts = new Set(MOMENTS.map((ms) => partUnder(ms, false, true)))
      expect([...parts]).toStrictEqual([SWIMS, 1])
      expect(new Set(MOMENTS.map((ms) => partUnder(ms, true, true))).size).toBe(1)
    })
  })

  await describe('the rings of a splash', async () => {
    await it('are only where there is water', async () => {
      for (const isStill of [false, true]) {
        const isWater = (x: number, y: number) => x >= -5 && x < 6 && y < 3
        const graphic = splash0(isStill, isWater)
        let count = 0
        for (const ms of MOMENTS) {
          graphic.ageMs = ms
          for (const { run } of graphic.rings()) {
            const [x, y, width] = run
            count++
            expect([isWater(x, y), isWater(x + width - 1, y)]).toStrictEqual([true, true])
          }
        }
        expect(count > 20).toBe(true)
      }
    })

    await it('grow, or stay as they are for who wants no motion', async () => {
      const width = (graphic: SplashGraphic, ms: number) => {
        graphic.ageMs = ms
        return Math.max(...graphic.rings().map(({ run }) => Math.abs(run[0])))
      }
      expect(width(splash0(false), 400) > width(splash0(false), 50)).toBe(true)
      expect(width(splash0(true), 400)).toBe(width(splash0(true), 50))
    })
  })

  await describe('a thing in the water', async () => {
    if (typeof document === 'undefined') {
      await it.skip('needs a canvas')
      return
    }

    await it('is drawn without the room around it, and ends at the line of the water', async () => {
      const swimmer = swimmerOf(drawnSprite(BOX))
      expect([swimmer?.width, swimmer?.height]).toStrictEqual([10, 8])
      expect([swimmer?.above(3)?.height, swimmer?.above(8)]).toStrictEqual([5, null])
      const graphic = splash()
      for (const ms of MOMENTS) {
        const { rows, alphas } = boxRows(graphic, ms)
        // It is cut, and never fades.
        expect([rows.every((row) => row < 0), [...alphas].every((alpha) => alpha === 255)]).toStrictEqual([true, true])
      }
      expect([0, 110, SPLASH_MS - 1].map((ms) => boxRows(graphic, ms).rows.length)).toStrictEqual([8, 3, 0])
    })

    await it('has drops over it only while it moves', async () => {
      const highest = (isStill: boolean) => {
        const graphic = splash({ isStill })
        const { words, width } = drawn(graphic, 190)
        return Math.floor(words.findIndex((word) => word !== 0) / width) - graphic.height / 2
      }
      expect([highest(false) < -10, highest(true)]).toStrictEqual([true, -4])
    })
  })
}

/** Without a thing, which needs a canvas. */
const splash0 = (isStill: boolean, isWater: (x: number, y: number) => boolean = () => true) =>
  new SplashGraphic({ swimmer: null, swims: false, isStill, isWater })
