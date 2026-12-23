/**
 * Every anchor on the screens people play on: inside the safe area and on
 * whole UI pixels, whatever the display scale.
 */

import { describe, expect, it } from '@gjsify/unit'

import { deviceViewport, uiScale } from '../utils/pixel-scale.ts'
import { placeUi, type UiAnchor, type UiRect, uiSafeArea } from './ui-anchor.ts'

const ANCHORS: readonly UiAnchor[] = [
  'top-left',
  'top',
  'top-right',
  'left',
  'center',
  'right',
  'bottom-left',
  'bottom',
  'bottom-right',
]
const SCREENS = [
  { width: 360, height: 640 },
  { width: 640, height: 360 },
  { width: 1920, height: 1080 },
]
const RATIOS = [1, 1.25, 1.5, 2]
/** CSS pixels: none, and a notch with a home bar and rounded sides. */
const INSETS = [
  { top: 0, right: 0, bottom: 0, left: 0 },
  { top: 47, right: 21, bottom: 34, left: 13 },
]
/** UI pixels; the last is larger than any screen. */
const SIZES = [
  { width: 40, height: 16 },
  { width: 41.5, height: 17 },
  { width: 4000, height: 4000 },
]

const inside = (a: UiRect, b: UiRect): boolean =>
  a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width && a.y + a.height <= b.y + b.height

const apart = (a: UiRect, b: UiRect): boolean =>
  a.x >= b.x + b.width || b.x >= a.x + a.width || a.y >= b.y + b.height || b.y >= a.y + a.height

export default async () => {
  await describe('ui anchors', async () => {
    for (const screen of SCREENS) {
      for (const ratio of RATIOS) {
        for (const inset of INSETS) {
          const name = `${screen.width}x${screen.height} at ${ratio}x, inset ${inset.top}`
          await it(`stays in the safe area on whole UI pixels: ${name}`, async () => {
            const viewport = deviceViewport(screen, ratio)
            const k = uiScale(viewport)
            const device = {
              top: inset.top * ratio,
              right: inset.right * ratio,
              bottom: inset.bottom * ratio,
              left: inset.left * ratio,
            }
            const { safe, originX, originY } = uiSafeArea(viewport, k, device)
            for (const anchor of ANCHORS) {
              for (const size of SIZES) {
                for (const offset of [
                  { x: 0, y: 0 },
                  { x: 8, y: 14 },
                  { x: -5000, y: 5000 },
                ]) {
                  const at = placeUi(anchor, size, offset, safe)
                  expect(inside(at, safe)).toBe(true)
                  expect([at.x, at.y, at.width, at.height].every(Number.isInteger)).toBe(true)
                  // The same in device pixels, against what the device leaves free.
                  expect(originX + at.x * k >= device.left).toBe(true)
                  expect(originY + at.y * k >= device.top).toBe(true)
                  expect(originX + (at.x + at.width) * k <= viewport.width - device.right).toBe(true)
                  expect(originY + (at.y + at.height) * k <= viewport.height - device.bottom).toBe(true)
                }
              }
            }
          })
        }
      }
    }

    const safe = { x: 10, y: 20, width: 100, height: 60 }
    const size = { width: 20, height: 10 }

    await it('hangs each anchor on its own edge, the offset pointing inwards', async () => {
      const at = (anchor: UiAnchor) => {
        const { x, y } = placeUi(anchor, size, { x: 3, y: 2 }, safe)
        return [x, y]
      }
      expect(ANCHORS.map(at)).toStrictEqual([
        [13, 22],
        [53, 22],
        [87, 22],
        [13, 47],
        [53, 47],
        [87, 47],
        [13, 68],
        [53, 68],
        [87, 68],
      ])
    })

    await it('moves off a reserved rectangle by as little as it can', async () => {
      // A button in the top right corner: what hangs there drops under it.
      const button = { x: 92, y: 20, width: 18, height: 6 }
      const at = placeUi('top-right', size, { x: 0, y: 0 }, safe, [button])
      expect([at.x, at.y]).toStrictEqual([90, 26])
    })

    await it('stays inside and clear of several reserved rectangles', async () => {
      const reserved = [
        { x: 10, y: 20, width: 100, height: 12 },
        { x: 10, y: 32, width: 50, height: 20 },
      ]
      for (const anchor of ANCHORS) {
        const at = placeUi(anchor, size, { x: 0, y: 0 }, safe, reserved)
        expect(inside(at, safe)).toBe(true)
        expect(reserved.every((other) => apart(at, other))).toBe(true)
      }
    })

    await it('stays where it was asked when nothing is free', async () => {
      expect(placeUi('top-left', size, { x: 0, y: 0 }, safe, [safe])).toStrictEqual(
        placeUi('top-left', size, { x: 0, y: 0 }, safe),
      )
    })
  })
}
