/** Where the marks over the heads go: never on each other, on a face or on what has its place already. */

import { describe, expect, it } from '@gjsify/unit'
import { type MarkedHead, type MarkGround, placeMarks } from './hero-mark-places.ts'
import { overlaps } from './ui-anchor.ts'

const [NAME, NUMBER] = [
  { width: 80, height: 28 },
  { width: 16, height: 28 },
]
const GROUND: MarkGround = {
  safe: { x: 0, y: 0, width: 600, height: 400 },
  taken: [],
  drop: { width: 28, height: 20 },
  number: NUMBER,
  gap: 4,
  air: { x: 2, y: 6 },
}
/** A figure of 48 by 80 pixels whose feet stand at `x`, `y`. */
const head = (x: number, y: number, more: Partial<MarkedHead> = {}): MarkedHead => ({
  x,
  top: y - 80,
  bottom: y,
  face: { x: x - 24, y: y - 80, width: 48, height: 40 },
  words: [NAME, NUMBER],
  isMine: false,
  wasBelow: false,
  ...more,
})
/** What is read over each: 0 the name, 1 the number, `null` nothing, `-` where the mark waits. */
const read = (heads: MarkedHead[], ground: Partial<MarkGround> = {}) =>
  placeMarks(heads, { ...GROUND, ...ground }).map((place) => (place ? (place.word?.index ?? null) : '-'))

export default async () => {
  await describe('the marks over the heads', async () => {
    await it('stand over the head, the word over the drop', async () => {
      const [place] = placeMarks([head(300, 300)], GROUND)
      expect(place).toStrictEqual({
        isBelow: false,
        drop: { x: 286, y: 196, width: 28, height: 20 },
        word: { at: { x: 260, y: 174, ...NAME }, index: 0 },
      })
      expect(placeMarks([head(300, 300, { words: [] })], GROUND)[0]?.word).toBeNull()
    })

    await it('are numbers for all of a group as soon as two names meet', async () => {
      expect(read([head(100, 300), head(200, 300), head(500, 300)])).toStrictEqual([0, 0, 0])
      expect(read([head(100, 300), head(160, 300), head(220, 300), head(500, 300)])).toStrictEqual([1, 1, 1, 0])
    })

    await it('let my own word stand, which gives way only to a number', async () => {
      const mine = { isMine: true, words: [{ width: 36, height: 28 }, NUMBER] }
      expect(read([head(100, 300, mine), head(160, 300), head(220, 300)])).toStrictEqual([0, 1, 1])
      const wide = { isMine: true, words: [{ width: 60, height: 28 }, NUMBER] }
      expect(read([head(100, 300, wide), head(130, 300)])).toStrictEqual([1, 1])
    })

    await it('move a name inwards at the edge, and the drop stays over the head', async () => {
      const [left, right] = placeMarks([head(30, 300), head(580, 300)], GROUND)
      expect([left?.word?.at.x, left?.drop.x, left?.word?.index]).toStrictEqual([0, 16, 0])
      expect([right?.word?.at.x, right?.drop.x, right?.word?.index]).toStrictEqual([520, 566, 0])
      const narrow = { ...GROUND.safe, width: 70 }
      expect(read([head(35, 300)], { safe: narrow })).toStrictEqual([1])
    })

    await it('go under the feet where the picture ends above, and come back only where there is more room', async () => {
      const at = (y: number, wasBelow: boolean) => placeMarks([head(300, y, { wasBelow })], GROUND)[0]
      const below = at(120, false)
      expect([below?.isBelow, below?.drop.y, below?.word?.at.y]).toStrictEqual([true, 124, 138])
      expect([at(132, false)?.isBelow, at(132, true)?.isBelow, at(148, true)?.isBelow]).toStrictEqual([
        false,
        true,
        false,
      ])
    })

    await it('lie on no face: whoever stands in front has theirs under the feet', async () => {
      const heads = [head(300, 200), head(300, 264), head(330, 330)]
      const places = placeMarks(heads, GROUND)
      expect(places.map((place) => place?.isBelow)).toStrictEqual([false, false, true])
      places.forEach((place, i) => {
        const rects = place ? [place.drop, ...(place.word ? [place.word.at] : [])] : []
        const others = heads.filter((_, j) => j !== i).map(({ face }) => face)
        expect(rects.some((rect) => others.some((face) => overlaps(rect, face)))).toBe(false)
      })
    })

    await it('wait while something else is over the head, or shorten the name for it', async () => {
      const sign = { x: 290, y: 190, width: 20, height: 20 }
      expect(read([head(300, 300)], { taken: [sign] })).toStrictEqual(['-'])
      expect(read([head(300, 300)], { taken: [{ x: 320, y: 170, width: 90, height: 20 }] })).toStrictEqual([1])
      expect(read([head(300, 300)], { taken: [{ x: 270, y: 170, width: 90, height: 20 }] })).toStrictEqual([null])
    })

    await it('are not there for whoever is out of the picture', async () => {
      expect(read([head(-10, 300), head(300, 520), head(300, -40)])).toStrictEqual(['-', '-', '-'])
    })

    await it('tell two on one spot apart: one is marked above, one below', async () => {
      const places = placeMarks([head(300, 300), head(304, 302, { isMine: true })], GROUND)
      expect(new Set(places.map((place) => place?.isBelow))).toStrictEqual(new Set([true, false]))
    })
  })
}
