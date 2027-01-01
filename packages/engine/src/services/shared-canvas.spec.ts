/** Many small pictures on one canvas. */

import { describe, expect, it } from '@gjsify/unit'

import { type CanvasPlace, SharedCanvas } from './shared-canvas.ts'

/** The Node leg has no canvas. */
const DOM_AVAILABLE = typeof document !== 'undefined'

const inOneColour = (width: number, height: number, word: number) => ({
  width,
  height,
  words: new Uint32Array(width * height).fill(word),
})

/** Every different pixel in a place. */
function wordsIn({ canvas, x, y, width, height }: CanvasPlace): number[] {
  const { data } = canvas.getContext('2d')?.getImageData(x, y, width, height) ?? { data: new Uint8ClampedArray() }
  return [...new Set(new Uint32Array(Uint8Array.from(data).buffer))]
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('many small pictures on one canvas', async () => {
    await it('keeps each of them while it grows', async () => {
      const shared = new SharedCanvas('Pixel')
      const placed = Array.from({ length: 90 }, (_, i) => {
        const [width, height] = [16 * (1 + (i % 5)), 16 * (1 + (i % 3))]
        const word = (0xff000000 | (i * 2 + 1)) >>> 0
        const place = shared.place(width, height)
        if (!place) throw new Error('no room')
        shared.put(place, inOneColour(width, height, word))
        return { place, word }
      })
      const [{ place: first }] = placed
      expect(first.canvas.height > 64).toBe(true)
      expect(placed.every(({ place }) => place.canvas === first.canvas)).toBe(true)
      expect(placed.map(({ place }) => wordsIn(place))).toStrictEqual(placed.map(({ word }) => [word]))
    })

    await it('says when it has to go to the graphics card, and how it is drawn', async () => {
      const shared = new SharedCanvas('Pixel')
      const place = shared.place(16, 16)
      if (!place) throw new Error('no room')
      expect(place.canvas.getAttribute('filtering')).toBe('Pixel')
      expect(place.canvas.getAttribute('forceUpload')).toBe(null)
      shared.put(place, inOneColour(16, 16, 0xff0000ff))
      expect(place.canvas.getAttribute('forceUpload')).toBe('true')
    })

    await it('begins another one before it is higher than a phone takes', async () => {
      const shared = new SharedCanvas()
      const places = Array.from({ length: 40 }, () => shared.place(256, 256))
      const canvases = new Set(places.map((place) => place?.canvas))
      expect(canvases.size).toBe(2)
      expect([...canvases].every((canvas) => canvas && canvas.height <= 4096)).toBe(true)
      expect(places.every((place) => place && place.y + place.height <= place.canvas.height)).toBe(true)
    })
  })
}
