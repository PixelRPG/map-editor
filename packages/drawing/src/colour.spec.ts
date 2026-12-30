import { describe, expect, it } from '@gjsify/unit'

import { blended, colourOf, colourOfRgba, rgbaOf } from './colour.ts'

export default async () => {
  await describe('colour', async () => {
    await it('writes a colour in one way only', async () => {
      expect(['#ABCDEF', '#abcdefff', '#abcdef80'].map(colourOf)).toStrictEqual(['#abcdef', '#abcdef', '#abcdef80'])
    })

    await it('goes to numbers and back', async () => {
      expect(rgbaOf('#01020a')).toStrictEqual([1, 2, 10, 255])
      expect(['#01020a', '#01020a00', '#ffffff46'].map((colour) => colourOfRgba(rgbaOf(colour)))).toStrictEqual([
        '#01020a',
        '#01020a00',
        '#ffffff46',
      ])
    })

    await it('mixes to the very numbers Pillow has', async () => {
      // Each worked out with `Image.alpha_composite` of Pillow 12.3.
      for (const [over, under, mixed] of [
        ['#14322846', '#6fb552', '#569146'],
        ['#ff000080', '#0000ff80', '#aa0055c0'],
        ['#123456', '#ffffff', '#123456'],
        ['#12345600', '#abcdef', '#abcdef'],
      ]) {
        expect(blended(over, under)).toBe(mixed)
      }
    })
  })
}
