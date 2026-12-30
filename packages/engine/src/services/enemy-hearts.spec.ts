import { describe, expect, it } from '@gjsify/unit'
import { apart, EYES } from './colour-eyes.fixture.ts'
import { figureOf } from './head-on-screen.ts'
import { BAR_COLOURS, barPlace, enemyHearts, heartsBar } from './enemy-hearts.ts'

/** The picture of `filled` of `total`, as its middle row. */
const bar = (filled: number, total: number, room = 16): string => heartsBar({ filled, total }, room).rows[2]
const notches = (row: string): string[] => row.slice(1, -1).split('o')

const SAFE = { x: 0, y: 0, width: 200, height: 100 }
const SIZE = { width: 20, height: 6 }
const head = (x: number, top: number) => ({
  x,
  top,
  bottom: top + 20,
  face: { x: x - 10, y: top, width: 20, height: 10 },
})
const ground = { safe: SAFE, figures: [], taken: [], gap: 2, wasBelow: false }

export default async () => {
  await describe('the hearts over an enemy', async () => {
    await it('are as many as it has, and none for an enemy with one', async () => {
      expect(enemyHearts(2, 3)).toStrictEqual({ filled: 2, total: 3 })
      expect(enemyHearts(10, 10)).toStrictEqual({ filled: 10, total: 10 })
      expect([enemyHearts(1, 1), enemyHearts(0, 3)]).toStrictEqual([null, null])
    })

    await it('are ten for all of them where there are more, the last one until the end', async () => {
      expect(enemyHearts(40, 40)).toStrictEqual({ filled: 10, total: 10 })
      expect(enemyHearts(20, 40)).toStrictEqual({ filled: 5, total: 10 })
      expect(enemyHearts(1, 40)).toStrictEqual({ filled: 1, total: 10 })
    })
  })

  await describe('the bar of an enemy', async () => {
    await it('has a notch for each heart while that can be told apart', async () => {
      expect([bar(2, 3), bar(3, 4)]).toStrictEqual(['o###o###o---o', 'o##o##o##o--o'])
      expect([2, 3, 4, 5].map((total) => notches(bar(total, total)).length)).toStrictEqual([2, 3, 4, 5])
      expect(notches(bar(10, 10, 32)).length).toBe(10)
    })

    await it('has a notch for two hearts where one each would be too narrow', async () => {
      expect(bar(7, 10)).toBe('o##o##o##o#-o--o')
      expect(notches(bar(7, 7))).toStrictEqual(['##', '##', '##', '#'])
    })

    await it('is never wider than it may be, and each hit takes a piece of it', async () => {
      const wrong: string[] = []
      for (let room = 8; room <= 40; room++) {
        for (let total = 2; total <= 10; total++) {
          const rows = Array.from({ length: total }, (_, i) => bar(i + 1, total, room))
          const red = rows.map((row) => row.replaceAll(/[^#]/g, '').length)
          if (rows.some((row) => row.length > room)) wrong.push(`${total} in ${room}: too wide`)
          if (red[0] < 1 || rows[0].includes('-') === false) wrong.push(`${total} in ${room}: the last heart`)
          if (room >= 16 && red.some((now, i) => i > 0 && now <= red[i - 1])) wrong.push(`${total} in ${room}: a hit`)
        }
      }
      expect(wrong).toStrictEqual([])
    })

    await it('says what is left and what is gone to every eye', async () => {
      const { '#': left, '+': light, '-': gone, o: line } = BAR_COLOURS
      const near = Object.entries(EYES).flatMap(([name, eye]) =>
        apart(left, gone, eye) < 20 || apart(light, gone, eye) < 40 || apart(line, gone, eye) < 15 ? [name] : [],
      )
      expect(near).toStrictEqual([])
    })
  })

  await describe('the place of that bar', async () => {
    await it('is over the middle of the enemy, and moves inwards at the side of the picture', async () => {
      expect(barPlace(head(100, 40), SIZE, ground)).toStrictEqual({ x: 90, y: 32, isBelow: false })
      expect(barPlace(head(195, 40), SIZE, ground)?.x).toBe(180)
      expect(barPlace(head(4, 40), SIZE, ground)?.x).toBe(0)
    })

    await it('is under the feet where the picture ends above, or where a face or another bar is', async () => {
      expect(barPlace(head(100, 5), SIZE, ground)).toStrictEqual({ x: 90, y: 27, isBelow: true })
      const taken = [head(100, 25).face]
      expect(barPlace(head(100, 40), SIZE, { ...ground, taken })?.isBelow).toBe(true)
    })

    await it('lies on nobody where it can, and rather on a body than on a face', async () => {
      const [above, under] = [head(100, 18), head(100, 62)]
      const figures = [figureOf(above)]
      expect(barPlace(head(100, 40), SIZE, { ...ground, figures })?.isBelow).toBe(true)
      const both = { ...ground, figures: [above, under].map(figureOf), taken: [above.face, under.face] }
      expect(barPlace(head(100, 40), SIZE, both)?.isBelow).toBe(false)
    })

    await it('stays under the feet until somebody is there', async () => {
      const wasBelow = { ...ground, wasBelow: true }
      expect(barPlace(head(100, 40), SIZE, wasBelow)?.isBelow).toBe(true)
      expect(barPlace(head(100, 40), SIZE, { ...wasBelow, taken: [head(100, 62).face] })?.isBelow).toBe(false)
    })

    await it('is over the head where both are taken, and nowhere for an enemy out of the picture', async () => {
      const taken = [head(100, 25).face, head(100, 62).face]
      expect(barPlace(head(100, 40), SIZE, { ...ground, taken })?.isBelow).toBe(false)
      const away = [head(-5, 40), head(205, 40), head(100, -30), head(100, 101)]
      expect(away.map((one) => barPlace(one, SIZE, ground))).toStrictEqual([null, null, null, null])
    })
  })
}
