import { describe, expect, it } from '@gjsify/unit'

import {
  CANVAS_EDGE,
  FINGERTIP,
  heldInside,
  LENS_RING,
  LENS_SIZE,
  lensFor,
  MAX_PIXEL,
  movedBy,
  placeAt,
  wholeView,
  withPlaceInView,
  zoomedAbout,
} from './pixel-canvas.geometry.ts'

const PICTURE = { width: 16, height: 16 }
const PHONE = { width: 360, height: 400 }

export default async () => {
  await describe('how a picture lies on the canvas', async () => {
    await it('is whole, in the middle, with pixels of a whole size', async () => {
      expect(wholeView(PICTURE, PHONE)).toStrictEqual({ zoom: 21, x: 12, y: 32 })
      expect(wholeView(PICTURE, { width: 5000, height: 5000 }).zoom).toBe(MAX_PIXEL)
      expect(wholeView({ width: 64, height: 64 }, { width: 50, height: 50 }).zoom).toBe(1)
    })

    await it('finds the pixel under a finger, also beside the picture', async () => {
      const view = wholeView(PICTURE, PHONE)
      expect(placeAt(view, 12, 32)).toStrictEqual({ row: 0, column: 0 })
      expect(placeAt(view, 12 + 21, 32 + 20)).toStrictEqual({ row: 0, column: 1 })
      expect(placeAt(view, 11, 32 + 16 * 21)).toStrictEqual({ row: 16, column: -1 })
    })

    await it('keeps the pixel under the fingers while they zoom', async () => {
      const view = wholeView(PICTURE, PHONE)
      const before = placeAt(view, 200, 150)
      expect(placeAt(zoomedAbout(view, 47, 200, 150), 200, 150)).toStrictEqual(before)
    })

    await it('never goes away: moved far, its edge stops at that of the canvas', async () => {
      const large = zoomedAbout(wholeView(PICTURE, PHONE), 40, 180, 200)
      const right = heldInside(movedBy(large, -9999, 9999), PICTURE, PHONE)
      expect(right.x + 16 * 40).toBe(PHONE.width - CANVAS_EDGE)
      expect(right.y).toBe(CANVAS_EDGE)
      // One that has room enough cannot be moved at all.
      expect(heldInside(movedBy(wholeView(PICTURE, PHONE), 50, -80), PICTURE, PHONE)).toStrictEqual(
        wholeView(PICTURE, PHONE),
      )
    })

    await it('follows the keys to a pixel that is not seen, and rests otherwise', async () => {
      const view = { zoom: 40, x: CANVAS_EDGE, y: CANVAS_EDGE }
      expect(withPlaceInView(view, { row: 2, column: 3 }, PHONE)).toStrictEqual(view)
      const moved = withPlaceInView(view, { row: 2, column: 15 }, PHONE)
      expect(moved.x + 16 * 40).toBe(PHONE.width - CANVAS_EDGE)
      expect(moved.y).toBe(view.y)
    })

    await it('shows what a finger hides beside it, whole and with room for its ring, wherever the finger is', async () => {
      const half = LENS_SIZE / 2
      // Upright and on its side.
      for (const room of [PHONE, { width: 310, height: 330 }]) {
        const view = wholeView(PICTURE, room)
        for (let at = 0; at < 256; at++) {
          const place = { row: Math.floor(at / 16), column: at % 16 }
          const [x, y] = [view.x + (place.column + 0.5) * view.zoom, view.y + (place.row + 0.5) * view.zoom]
          const lens = lensFor(place, x, y, room)
          const [right, bottom] = [lens.x + LENS_SIZE + LENS_RING, lens.y + LENS_SIZE + LENS_RING]
          const isWhole = lens.x >= LENS_RING && lens.y >= LENS_RING && right <= room.width && bottom <= room.height
          const isBeside = Math.hypot(lens.x + half - x, lens.y + half - y) >= half + FINGERTIP / 2
          expect({ place, isWhole, isBeside }).toStrictEqual({ place, isWhole: true, isBeside: true })
          // The pixel under the finger is in its middle.
          expect(placeAt(lens.view, lens.x + half, lens.y + half)).toStrictEqual(place)
        }
      }
    })

    await it('stands above the finger while there is room, for the hand is below', async () => {
      const lens = lensFor({ row: 12, column: 8 }, 180, 300, PHONE)
      expect(lens.x + LENS_SIZE / 2).toBe(180)
      expect(lens.y + LENS_SIZE < 300 - FINGERTIP / 2).toBe(true)
    })
  })
}
