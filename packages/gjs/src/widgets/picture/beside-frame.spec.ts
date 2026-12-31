import { describe, expect, it } from '@gjsify/unit'
import type { Area, Size } from '@pixelrpg/drawing'

import { type Spot, spotBeside, viewWithSpot } from './beside-frame.ts'
import { wholeView } from './pixel-canvas.geometry.ts'

const tile = { width: 16, height: 16 }
/** The canvas of a phone upright, of one on its side, and of a large window. */
const ROOMS: ReadonlyArray<Size> = [
  { width: 360, height: 387 },
  { width: 299, height: 330 },
  { width: 704, height: 590 },
]

/** Whether the two buttons are in the room, and beside the frame. */
function isGood(spot: Spot, frame: Area, view: { zoom: number; x: number; y: number }, room: Size): boolean {
  const [width, height] = spot.isColumn ? [44, 92] : [92, 44]
  const [left, top] = [view.x + frame.column * view.zoom, view.y + frame.row * view.zoom]
  const [right, bottom] = [left + frame.width * view.zoom, top + frame.height * view.zoom]
  const isInside = spot.x >= 0 && spot.y >= 0 && spot.x + width <= room.width && spot.y + height <= room.height
  const isBeside = spot.x >= right || spot.x + width <= left || spot.y >= bottom || spot.y + height <= top
  return isInside && isBeside
}

export default async () => {
  await describe('the buttons beside a frame', async () => {
    await it('stand on the side with most room', async () => {
      const room = { width: 400, height: 400 }
      const view = { zoom: 20, x: 40, y: 40 }
      const at = (row: number, column: number) => spotBeside({ row, column, width: 4, height: 4 }, view, room)
      expect(at(6, 0)).toStrictEqual({ x: 125, y: 154, isColumn: true })
      expect(at(6, 12)).toStrictEqual({ x: 231, y: 154, isColumn: true })
      expect(at(0, 6)).toStrictEqual({ x: 154, y: 125, isColumn: false })
      expect(at(12, 6)).toStrictEqual({ x: 154, y: 231, isColumn: false })
    })

    await it('never lie on the part, whatever is chosen, and always find a place', async () => {
      const bad: string[] = []
      for (const room of ROOMS) {
        for (const picture of [{ width: 8, height: 8 }, tile, { width: 32, height: 16 }, { width: 48, height: 48 }]) {
          const whole = wholeView(picture, room)
          for (const frame of framesOf(picture)) {
            const view = viewWithSpot(frame, whole, picture, room)
            const spot = spotBeside(frame, view, room)
            if (!spot || !isGood(spot, frame, view, room)) bad.push(JSON.stringify({ room, picture, frame }))
          }
        }
      }
      expect(bad).toStrictEqual([])
    })

    await it('leave the picture where it is when there is room, and as large as it is when moving is enough', async () => {
      const [upright, onSide] = ROOMS
      const small = { row: 4, column: 4, width: 4, height: 4 }
      const all = { row: 0, column: 0, ...tile }
      expect(viewWithSpot(small, wholeView(tile, upright), tile, upright)).toStrictEqual(wholeView(tile, upright))
      for (const room of [upright, onSide]) {
        expect(viewWithSpot(all, wholeView(tile, room), tile, room).zoom).toBe(wholeView(tile, room).zoom)
      }
    })
  })
}

function framesOf({ width, height }: Size): Area[] {
  const sizes = (whole: number) => [1, Math.ceil(whole / 2), whole]
  return sizes(width).flatMap((wide) =>
    sizes(height).flatMap((high) =>
      [0, width - wide].flatMap((column) =>
        [0, height - high].map((row) => ({ row, column, width: wide, height: high })),
      ),
    ),
  )
}
