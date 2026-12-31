import { describe, expect, it } from '@gjsify/unit'
import { Glide } from './glide.ts'
import type { Place, Places } from './messages.ts'

const place = (key: number, x: number, more: Partial<Place> = {}): Place => ({
  key,
  x,
  y: 0,
  facing: 'right',
  walks: true,
  posed: false,
  onFoot: false,
  tileX: 0,
  tileY: 0,
  hearts: null,
  blinkMs: 0,
  restMs: 0,
  carries: null,
  ...more,
})
const state = (number: number, all: Place[], jumps = 0): Places => ({
  scene: 1,
  number,
  atMs: number * 50,
  jumps,
  playedMs: null,
  all,
})
/** Where the first one is at `atMs`. */
const xAt = (glide: Glide, atMs: number) => glide.at(atMs)[0]?.x

export default async () => {
  await describe('gliding between two states', async () => {
    await it('is in between at a time in between', async () => {
      const glide = new Glide()
      expect(glide.at(0)).toStrictEqual([])
      glide.hear(state(1, [place(0, 10)]))
      glide.hear(state(2, [place(0, 20)]))
      expect([xAt(glide, 50), xAt(glide, 75), xAt(glide, 100)]).toStrictEqual([10, 15, 20])
    })

    await it('puts a late one in its place and takes none twice', async () => {
      const glide = new Glide()
      for (const number of [1, 3, 2, 3, 2]) glide.hear(state(number, [place(0, number === 2 ? 14 : number * 10)]))
      expect([xAt(glide, 75), xAt(glide, 125)]).toStrictEqual([12, 22])
      // That is over.
      glide.hear(state(1, [place(0, 99)]))
      expect(xAt(glide, 125)).toBe(22)
    })

    await it('does not glide where somebody was put elsewhere', async () => {
      const jumped = new Glide()
      jumped.hear(state(1, [place(0, 10)]))
      jumped.hear(state(2, [place(0, 20)], 1))
      expect([xAt(jumped, 99), xAt(jumped, 100)]).toStrictEqual([10, 20])
      // Nobody said so, but nobody walks that fast.
      const thrown = new Glide()
      thrown.hear(state(1, [place(0, 10), place(1, 10)]))
      thrown.hear(state(2, [place(0, 200), place(1, 12)]))
      expect(thrown.at(75).map(({ x }) => x)).toStrictEqual([10, 11])
    })

    await it('takes nobody along who sits out, there or back', async () => {
      const glide = new Glide()
      const rests = { restMs: 5000 }
      glide.hear(state(1, [place(0, 10), place(1, 10, rests), place(2, 10, rests)]))
      glide.hear(state(2, [place(0, 20, rests), place(1, 20), place(2, 20, rests)]))
      expect(glide.at(75).map(({ x }) => x)).toStrictEqual([10, 10, 10])
      expect(glide.at(100).map(({ x }) => x)).toStrictEqual([20, 20, 20])
    })

    await it('stands still in a hole, and walks on where it ends', async () => {
      const glide = new Glide()
      glide.hear(state(1, [place(0, 10)]))
      expect(glide.at(200)[0].walks).toBe(true)
      expect(glide.at(400)[0]).toStrictEqual(place(0, 10, { walks: false }))
      glide.hear(state(10, [place(0, 60)]))
      expect([xAt(glide, 450), xAt(glide, 500)]).toStrictEqual([10, 60])
    })

    await it('forgets everything with a new scene', async () => {
      const glide = new Glide()
      glide.hear(state(9, [place(0, 10)]))
      glide.clear()
      expect(glide.at(1000)).toStrictEqual([])
      glide.hear(state(1, [place(0, 5)]))
      expect(xAt(glide, 1000)).toBe(5)
    })
  })
}
