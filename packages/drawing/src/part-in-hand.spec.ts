import { describe, expect, it } from '@gjsify/unit'

import { emptyPicture } from './montage.ts'
import { PartInHand } from './part-in-hand.ts'
import { colourAt } from './picture.ts'
import { Strokes } from './strokes.ts'

const RED = '#d2504f'
const BLUE = '#3a6fb0'
const at = (row: number, column: number) => ({ row, column })

/** A red corner on the left, a blue column on the right. */
function rig() {
  const strokes = new Strokes(emptyPicture({ width: 5, height: 3 }))
  strokes.paint([at(0, 0), at(0, 1), at(1, 0)], RED)
  strokes.paint([at(0, 3), at(1, 3), at(2, 3)], BLUE)
  strokes.end()
  const hand = new PartInHand(() => strokes)
  const drag = (from: [number, number], to: [number, number]) => {
    hand.begin(at(...from))
    const isStep = hand.move(at(...to))
    return hand.end() || isStep
  }
  const seen = () =>
    [0, 1, 2].map((y) =>
      [0, 1, 2, 3, 4].map((x) => ({ [RED]: 'r', [BLUE]: 'b' })[colourAt(strokes.picture, x, y) ?? ''] ?? '.').join(''),
    )
  return { strokes, hand, drag, seen }
}

const START = ['rr.b.', 'r..b.', '...b.']

export default async () => {
  await describe('a part of a picture in the hand', async () => {
    await it('leaves a clear place and covers nothing for good until it is put down', async () => {
      const { strokes, hand, drag, seen } = rig()
      expect(drag([0, 0], [1, 1])).toBe(false)
      expect(hand.frame).toStrictEqual({ row: 0, column: 0, width: 2, height: 2 })
      expect(seen()).toStrictEqual(START)
      drag([0, 0], [0, 3])
      expect(seen()).toStrictEqual(['...rr', '...r.', '...b.'])
      drag([0, 3], [1, 2])
      expect(seen()).toStrictEqual(['...b.', '..rr.', '..rb.'])
      expect(hand.putDown()).toBe(true)
      strokes.undo()
      expect(seen()).toStrictEqual(START)
    })

    await it('is put down by a tap beside it, and by a new frame', async () => {
      const { hand, drag, seen } = rig()
      drag([0, 0], [1, 1])
      hand.push(1, 0)
      hand.begin(at(0, 4))
      expect(hand.frame?.row).toBe(1)
      expect([hand.end(), hand.frame]).toStrictEqual([true, null])
      expect(seen()).toStrictEqual(['...b.', 'rr.b.', 'r..b.'])
      drag([1, 0], [2, 1])
      hand.push(-1, 0)
      expect(drag([0, 3], [2, 4])).toBe(true)
      expect(hand.frame?.column).toBe(3)
      expect(seen()).toStrictEqual(START)
    })

    await it('is no step when it did not move, or came back', async () => {
      const { strokes, hand, drag } = rig()
      drag([0, 0], [1, 1])
      expect(hand.putDown()).toBe(false)
      drag([0, 0], [1, 1])
      hand.push(0, 1)
      hand.push(0, -1)
      expect(hand.putDown()).toBe(false)
      strokes.undo()
      expect(strokes.canUndo).toBe(false)
    })

    await it('is where it was when the hand comes to zoom instead', async () => {
      const { hand, drag, seen } = rig()
      drag([0, 0], [1, 1])
      hand.push(1, 0)
      const was = [seen(), hand.frame]
      hand.begin(at(1, 0))
      hand.move(at(1, 3))
      hand.drop()
      expect([seen(), hand.frame]).toStrictEqual(was)
      hand.begin(at(0, 4))
      hand.drop()
      expect([seen(), hand.frame]).toStrictEqual(was)
    })

    await it('is cleared wherever it is', async () => {
      const { strokes, hand, drag, seen } = rig()
      drag([0, 0], [1, 1])
      hand.push(0, 3)
      expect(hand.clear()).toBe(true)
      expect([seen(), hand.frame]).toStrictEqual([['...b.', '...b.', '...b.'], null])
      strokes.undo()
      expect(seen()).toStrictEqual(START)
    })

    await it('keeps what hangs over the edge, and never goes out of reach', async () => {
      const { hand, drag, seen } = rig()
      drag([0, 0], [1, 1])
      hand.push(-9, -9)
      expect(hand.frame).toStrictEqual({ row: -1, column: -1, width: 2, height: 2 })
      hand.push(1, 1)
      expect(seen()).toStrictEqual(START)
      hand.putDown()
      drag([-2, 3], [9, 9])
      expect(hand.frame).toStrictEqual({ row: 0, column: 3, width: 2, height: 3 })
    })
  })
}
