/** A stroke that is seen before the hand goes up, in messages that may be lost or overtake each other. */

import { describe, expect, it } from '@gjsify/unit'
import type { ChangedPixel } from '@pixelrpg/drawing'
import { type AwarenessStroke, isAwarenessMessage } from '@pixelrpg/engine'

import { MOST_LETTERS, StrokeListener, StrokeTeller, type TileHere } from './stroke-frames.ts'

const [RED, BLUE] = ['#d2504f', '#3a6fb0']
const WIDTH = 128
const SIZE = { width: WIDTH, height: WIDTH }
const tileOf = (cell: ChangedPixel) => ({ place: 'tree', cell })
const here = (place: string): TileHere | null =>
  place === 'tree' ? { at: 0, step: null, left: 0, top: 0, size: SIZE } : null

/** A hand, and what it paints. */
function handOf(teller: StrokeTeller) {
  let cells = new Map<number, ChangedPixel>()
  return {
    paint(now: number, ...added: ChangedPixel[]) {
      for (const cell of added) cells.set(cell[1] * WIDTH + cell[0], cell)
      teller.draw(cells, now)
    },
    /** As a shape is laid: another one in the place of the one before. */
    shape(now: number, ...all: ChangedPixel[]) {
      cells = new Map(all.map((cell) => [cell[1] * WIDTH + cell[0], cell]))
      teller.draw(cells, now)
    },
    count: () => cells.size,
  }
}
const sorted = (listener: StrokeListener) =>
  (listener.of('mia')?.cells ?? []).map(([x, y, colour]) => `${x},${y},${colour}`).sort()
const lettersOf = (stroke: AwarenessStroke | null) => JSON.stringify(stroke?.tiles ?? []).length

export default async () => {
  await describe('a stroke while it grows', async () => {
    await it('tells only what is new, and everything again after a while', async () => {
      const teller = new StrokeTeller()
      const hand = handOf(teller)
      hand.paint(0, [1, 1, RED])
      const first = teller.next(tileOf, 0)
      hand.paint(100, [2, 1, RED], [3, 1, null])
      const then = teller.next(tileOf, 100)
      const nothing = teller.next(tileOf, 200)
      const again = teller.next(tileOf, 1_100)
      expect([first, then, nothing, again].map((one) => one && [one.state, one.tiles[0]?.pixels])).toStrictEqual([
        ['whole', [[RED, 1, 1, 1]]],
        [
          'more',
          [
            [RED, 1, 2, 2],
            [null, 1, 3, 3],
          ],
        ],
        null,
        [
          'whole',
          [
            [RED, 1, 1, 2],
            [null, 1, 3, 3],
          ],
        ],
      ])
      const message = { type: 'stroke', peerId: 'mia', stroke: then }
      expect(isAwarenessMessage(JSON.parse(JSON.stringify(message)))).toBe(true)
      expect(isAwarenessMessage({ ...message, stroke: { ...then, tiles: [null] } })).toBe(false)
    })

    await it('leaves nothing behind when it is broken off, also if old messages come late', async () => {
      const [teller, listener] = [new StrokeTeller(), new StrokeListener()]
      const hand = handOf(teller)
      hand.paint(0, [1, 1, RED])
      const first = teller.next(tileOf, 0) as AwarenessStroke
      hand.paint(100, [2, 1, RED])
      const late = teller.next(tileOf, 100) as AwarenessStroke
      listener.take('mia', first, here, 0)
      const seen = sorted(listener)
      teller.lift(false)
      const words = [1, 2, 3, 4].map(() => teller.next(tileOf, 200)?.state ?? null)
      expect([seen, words]).toStrictEqual([[`1,1,${RED}`], ['gone', 'gone', 'gone', null]])
      listener.take('mia', { id: first.id, seq: 9, state: 'gone', tiles: [] }, here, 200)
      listener.take('mia', late, here, 210)
      expect(listener.of('mia')).toBe(null)
      expect(teller.isQuiet).toBe(true)
    })

    await it('stays until the picture has it, whichever comes first, and goes when nobody speaks any more', async () => {
      const cells: AwarenessStroke['tiles'] = [{ place: 'tree', pixels: [[RED, 1, 1, 1]] }]
      const end: AwarenessStroke = { id: 1, seq: 2, state: 'done', tiles: [] }
      const start = (): StrokeListener => {
        const listener = new StrokeListener()
        listener.take('mia', { id: 1, seq: 1, state: 'whole', tiles: cells }, here, 0)
        return listener
      }
      const wordFirst = start()
      wordFirst.take('mia', end, here, 10)
      const isStill = wordFirst.of('mia') !== null
      wordFirst.pictureChanged()
      const strokeFirst = start()
      strokeFirst.pictureChanged()
      const isStillToo = strokeFirst.of('mia') !== null
      strokeFirst.take('mia', end, here, 10)
      const silent = start()
      silent.look(2_000)
      const isWaiting = silent.of('mia') !== null
      silent.look(3_000)
      expect([isStill, isStillToo, isWaiting]).toStrictEqual([true, true, true])
      expect([wordFirst, strokeFirst, silent].map((one) => one.of('mia'))).toStrictEqual([null, null, null])
    })

    await it('follows a shape that is another one each time, and is whole again after a lost message', async () => {
      const [teller, listener] = [new StrokeTeller(), new StrokeListener()]
      const hand = handOf(teller)
      const hear = (now: number, isLost = false) => {
        const stroke = teller.next(tileOf, now)
        if (stroke && !isLost) listener.take('mia', JSON.parse(JSON.stringify(stroke)), here, now)
      }
      hand.shape(0, [1, 1, RED], [2, 1, RED])
      hear(0)
      hand.shape(100, [1, 1, RED], [1, 2, RED])
      hear(100)
      expect(sorted(listener)).toStrictEqual([`1,1,${RED}`, `1,2,${RED}`])
      hand.shape(200, [1, 1, RED], [1, 2, RED], [1, 3, BLUE])
      hear(200, true)
      expect(sorted(listener).length).toBe(2)
      hear(1_200)
      expect(sorted(listener)).toStrictEqual([`1,1,${RED}`, `1,2,${RED}`, `1,3,${BLUE}`])
    })

    await it('never says more at once than fits: a long line comes in parts, a large area when it is done', async () => {
      const [teller, listener] = [new StrokeTeller(), new StrokeListener()]
      const hand = handOf(teller)
      const letters: number[] = []
      const hear = (now: number) => {
        const stroke = teller.next(tileOf, now)
        letters.push(lettersOf(stroke))
        if (stroke) listener.take('mia', stroke, here, now)
      }
      hand.paint(0, [0, 0, RED])
      hear(0)
      // No two of them are neighbours in a row, so nothing of it can be told in short.
      hand.paint(
        100,
        ...Array.from({ length: 1_000 }, (_, at): ChangedPixel => [(at * 2) % WIDTH, 1 + Math.floor(at / 64), RED]),
      )
      for (let now = 100; now < 3_000; now += 100) hear(now)
      expect(listener.of('mia')?.cells.length).toBe(1_001)
      const many = Array.from(
        { length: WIDTH * 64 },
        (_, at): ChangedPixel => [at % WIDTH, Math.floor(at / WIDTH), at % 2 ? RED : BLUE],
      )
      hand.shape(3_000, ...many.slice(1))
      hear(3_000)
      expect(listener.of('mia')).toBe(null)
      expect(Math.max(...letters) <= MOST_LETTERS).toBe(true)
    })

    await it('says nothing where the name of the sheet alone is too long', async () => {
      const teller = new StrokeTeller()
      const hand = handOf(teller)
      const far = (cell: ChangedPixel) => ({ place: 'x'.repeat(MOST_LETTERS), cell })
      hand.paint(0, [1, 1, RED])
      const first = teller.next(far, 0)
      hand.paint(100, [2, 1, RED])
      expect([first?.tiles, teller.next(far, 100)]).toStrictEqual([[], null])
    })

    await it('takes each tile once from a message, and not any number of tiles', async () => {
      const listener = new StrokeListener()
      const tile = { place: 'tree', pixels: [[RED, 1, 1, 1]] }
      const stroke: AwarenessStroke = { id: 1, seq: 1, state: 'whole', tiles: [tile, tile, tile] }
      listener.take('mia', stroke, here, 0)
      expect(listener.of('mia')?.cells.length).toBe(1)
      const many = { ...stroke, tiles: Array.from({ length: 1_000 }, () => tile) }
      expect(isAwarenessMessage({ type: 'stroke', peerId: 'mia', stroke: many })).toBe(false)
    })

    await it('does nothing with what is no stroke of a picture here', async () => {
      const listener = new StrokeListener()
      const say = (place: string, pixels: unknown) =>
        listener.take('mia', { id: 1, seq: 1, state: 'more', tiles: [{ place, pixels }] }, here, 0)
      say('house', [[RED, 1, 1, 1]])
      // More than the picture holds, in a few letters.
      say('tree', [[RED, ...Array.from({ length: WIDTH + 1 }, () => [0, 0, 1e9]).flat()]])
      say('tree', 'nonsense')
      say('tree', [['no colour', 1, 1, 1]])
      say('tree', [[RED, 500, 1, 1]])
      expect(listener.of('mia')?.cells.length ?? 0).toBe(0)
    })
  })
}
