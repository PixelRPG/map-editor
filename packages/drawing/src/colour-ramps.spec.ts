import { describe, expect, it } from '@gjsify/unit'

import { rgbaOf } from './colour.ts'
import { coloursIn, RAMP_LENGTH, rampAround, rampsOf } from './colour-ramps.ts'
import { drawing } from './drawing.ts'
import { pictureOf } from './picture.ts'

const brightness = (colour: string) => rgbaOf(colour).reduce((sum, value) => sum + value, 0)

export default async () => {
  await describe('the colours to draw with', async () => {
    await it('are counted in the pictures of the game, without the ones one sees through', async () => {
      const picture = pictureOf(drawing(['aab', '..h'], { a: '#ff0000', b: '#0000ff', h: '#00ff0080' }))
      expect([...coloursIn([picture, picture])]).toStrictEqual([
        ['#ff0000', 4],
        ['#0000ff', 2],
      ])
    })

    await it('are counted row by row where the rows have padding', async () => {
      const data = new Uint8Array([1, 2, 3, 255, 9, 9, 9, 255, 1, 2, 3, 255, 9, 9, 9, 255])
      expect([...coloursIn([{ data, width: 1, height: 2, stride: 8 }])]).toStrictEqual([['#010203', 2]])
    })

    await it('are the same ramps for every game, each full and from dark to light', async () => {
      for (const counts of [new Map<string, number>(), new Map([['#2f7d3f', 3]])]) {
        const ramps = rampsOf(counts)
        expect(ramps.map(({ name }) => name)).toStrictEqual(rampsOf(new Map()).map(({ name }) => name))
        for (const { colours } of ramps) {
          expect(new Set(colours).size).toBe(RAMP_LENGTH)
          expect(brightness(colours[0]) < brightness(colours[RAMP_LENGTH - 1])).toBe(true)
        }
      }
    })

    await it('take the colours of the game before the usual ones', async () => {
      const own = ['#144a20', '#1f6b2c', '#3f9a4a']
      const green = rampsOf(new Map(own.map((colour) => [colour, 1]))).find(({ name }) => name === 'green')
      expect(own.every((colour) => green?.colours.includes(colour))).toBe(true)
    })

    await it('are of many greens the ones there is most of, one for each shade', async () => {
      const greens = Array.from({ length: 50 }, (_, i) => `#00${(80 + i * 3).toString(16)}00`)
      const counts = new Map(greens.map((colour, i) => [colour, i % 10 === 4 ? 100 : 1]))
      const green = rampsOf(counts).find(({ name }) => name === 'green')
      expect(green?.colours).toStrictEqual([4, 14, 24, 34, 44].map((i) => greens[i]))
    })

    await it('that look alike are one, the one there is most of', async () => {
      const counts = new Map([
        ['#a05090', 5],
        ['#a4548e', 9],
      ])
      const pink = rampsOf(counts).flatMap(({ colours }) => colours.filter((colour) => counts.has(colour)))
      expect(pink).toStrictEqual(['#a4548e'])
    })

    await it('get a ramp for a colour of one’s own, which is in it as it was chosen', async () => {
      for (const colour of ['#4a90e0', '#000000', '#ffffff']) {
        const { colours } = rampAround(colour)
        expect(colours[2]).toBe(colour)
        expect(colours.length).toBe(RAMP_LENGTH)
      }
    })
  })
}
