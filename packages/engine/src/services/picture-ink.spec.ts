import { describe, expect, it } from '@gjsify/unit'
import { inkIn } from './picture-ink.ts'

const INK = 0xff000000
const HAZE = 0x10000000

/** A sheet of two pictures of 4 by 8 beside each other: the second has a figure in its lower half. */
function sheet(): { words: Uint32Array; width: number } {
  const words = new Uint32Array(8 * 8)
  for (let y = 4; y < 8; y++) for (let x = 5; x < 7; x++) words[y * 8 + x] = INK
  words[1 * 8 + 4] = HAZE
  return { words, width: 8 }
}

export default async () => {
  await describe('what is drawn in a picture', async () => {
    await it('leaves out the empty room around a figure, and what nobody sees', async () => {
      expect(inkIn(sheet(), { x: 4, y: 0, width: 4, height: 8 })).toStrictEqual({
        x: 0.25,
        y: 0.5,
        width: 0.5,
        height: 0.5,
      })
    })

    await it('is nothing in an empty picture', async () => {
      expect(inkIn(sheet(), { x: 0, y: 0, width: 4, height: 8 })).toStrictEqual({ x: 0, y: 0, width: 0, height: 0 })
    })
  })
}
