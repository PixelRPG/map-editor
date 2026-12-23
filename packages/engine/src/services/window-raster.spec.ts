import { describe, expect, it } from '@gjsify/unit'

import type { SkinPicture } from './skin-picture.ts'
import { SKIN_SHEET_SIZE } from './skin-sheet.ts'
import { composeWindow, rasterWindow } from './window-raster.ts'

/** A sheet whose every pixel names its own column (red) and row (green). */
function mapSheet(): SkinPicture {
  const { width, height } = SKIN_SHEET_SIZE
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++) data.set([i % width, Math.floor(i / width), 0, 255], i * 4)
  return { width, height, data }
}

const sheet = mapSheet()
const tile = { insets: 8, edges: 'tile' } as const
const stretch = { insets: 8, edges: 'stretch' } as const

/** The sheet columns the first row of `window` shows, one per UI pixel. */
const columns = (window: SkinPicture, k = 1) =>
  Array.from({ length: window.width / k }, (_, x) => window.data[x * k * 4])
const rows = (window: SkinPicture, k = 1) =>
  Array.from({ length: window.height / k }, (_, y) => window.data[y * k * window.width * 4 + 1])
const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i)

export default async () => {
  await describe('composeWindow', async () => {
    await it('keeps the corners and repeats the edges in whole sheet pixels', async () => {
      const window = composeWindow(sheet, tile, 'window', { width: 35, height: 24 }, 1)
      expect(columns(window)).toStrictEqual([
        ...range(0, 8),
        ...range(8, 16),
        ...range(8, 16),
        ...range(8, 11),
        ...range(16, 24),
      ])
      expect(rows(window)).toStrictEqual(range(0, 24))
    })

    await it('stretches the edges and never the corners', async () => {
      const window = composeWindow(sheet, stretch, 'window', { width: 32, height: 24 }, 1)
      const doubled = range(8, 16).flatMap((column) => [column, column])
      expect(columns(window)).toStrictEqual([...range(0, 8), ...doubled, ...range(16, 24)])
    })

    await it('draws each sheet pixel as k by k device pixels', async () => {
      const size = { width: 30, height: 27 }
      const one = composeWindow(sheet, tile, 'tab', size, 1)
      const three = composeWindow(sheet, tile, 'tab', size, 3)
      expect([three.width, three.height]).toStrictEqual([90, 81])
      const wrong = range(0, 90 * 81).filter((i) => {
        const x = i % 90
        const y = Math.floor(i / 90)
        const at = (Math.floor(y / 3) * 30 + Math.floor(x / 3)) * 4
        return three.data[i * 4] !== one.data[at] || three.data[i * 4 + 1] !== one.data[at + 1]
      })
      expect(wrong).toStrictEqual([])
    })

    await it('gives a window with no room for two corners the outer part of each', async () => {
      const window = composeWindow(sheet, tile, 'window', { width: 5, height: 2 }, 1)
      expect(columns(window)).toStrictEqual([0, 1, 2, 22, 23])
      expect(rows(window)).toStrictEqual([0, 23])
    })

    await it('never makes a size that is not whole or not there', async () => {
      const size = (width: number, height: number, k: number) => {
        const window = composeWindow(sheet, tile, 'window', { width, height }, k)
        return [window.width, window.height]
      }
      expect(size(30.4, 20.6, 2)).toStrictEqual([60, 42])
      expect(size(0, -4, 1)).toStrictEqual([1, 1])
      expect(size(Number.NaN, 3, 0)).toStrictEqual([1, 3])
    })

    await it('leaves an icon as it is, whatever the insets', async () => {
      for (const insets of [1, 8, 11]) {
        const icon = composeWindow(sheet, { insets, edges: 'tile' }, 'coin', { width: 16, height: 16 }, 1)
        expect(columns(icon)).toStrictEqual(range(32, 48))
        expect(rows(icon)).toStrictEqual(range(24, 40))
      }
    })
  })

  // Node has no canvas: the picture is checked in the GJS run.
  if (typeof document === 'undefined' || !document.createElement('canvas').getContext('2d')) return

  await describe('rasterWindow', async () => {
    await it('puts the same pixels on a canvas', async () => {
      const window = [sheet, tile, 'plate', { width: 41, height: 19 }, 2] as const
      const canvas = rasterWindow(...window) as HTMLCanvasElement
      const ctx = canvas.getContext('2d') as CanvasRenderingContext2D
      expect([canvas.width, canvas.height]).toStrictEqual([82, 38])
      expect([...ctx.getImageData(0, 0, 82, 38).data]).toStrictEqual([...composeWindow(...window).data])
    })
  })
}
