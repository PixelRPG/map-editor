import { describe, expect, it } from '@gjsify/unit'

import { shrunkPicture } from './drawing.model.ts'
import { withoutPaper } from './paper.model.ts'
import type { SheetPicture } from './sheet-profile.ts'

const SIZE = 40

/** A picture by a rule: how much ink of `ink` lies at a place, on `paper`. */
function drawn(inkAt: (x: number, y: number) => number, ink = [40, 140, 60], paper = [255, 255, 255]): SheetPicture {
  const data = new Uint8Array(SIZE * SIZE * 4)
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const share = inkAt(x, y)
      const colour = paper.map((channel, i) => Math.round(channel * (1 - share) + ink[i] * share))
      data.set([...colour, 255], (y * SIZE + x) * 4)
    }
  }
  return { data, width: SIZE, height: SIZE }
}

/** A ring with a soft edge; inside it there is paper again, like the white of an eye. */
const ring = (x: number, y: number) => {
  const away = Math.hypot(x - 19.5, y - 19.5)
  return Math.max(0, Math.min(1, 14 - away, away - 6))
}
const at = ({ data, width }: SheetPicture, x: number, y: number) => {
  const start = (y * width + x) * 4
  return [...data.slice(start, start + 4)]
}

export default async () => {
  await describe('withoutPaper', async () => {
    await it('takes the paper around the drawing, not the white inside it', async () => {
      const cut = withoutPaper(drawn(ring))
      if (!cut) throw new Error('found no paper')
      expect(at(cut, 0, 0)[3]).toBe(0)
      expect(at(cut, 38, 38)[3]).toBe(0)
      expect(at(cut, 19, 19)).toStrictEqual([255, 255, 255, 255])
      expect(at(cut, 29, 19)).toStrictEqual([40, 140, 60, 255])
    })

    await it('leaves no light rim, also after it was made small', async () => {
      const cut = withoutPaper(drawn(ring))
      if (!cut) throw new Error('found no paper')
      for (const picture of [cut, shrunkPicture(cut, 13)]) {
        const scale = picture.width / SIZE
        let lightest = 0
        for (let y = 0; y < picture.height; y++) {
          for (let x = 0; x < picture.width; x++) {
            const [red, , , alpha] = at(picture, x, y)
            // The white inside is meant to be light.
            const away = Math.hypot((x + 0.5) / scale - 20, (y + 0.5) / scale - 20)
            if (alpha > 0 && away > 11.5) lightest = Math.max(lightest, red)
          }
        }
        expect(lightest <= 60).toBe(true)
      }
    })

    await it('keeps a light colour of its own at the edge', async () => {
      // Yellow beside black: no mix of white and black.
      const picture = drawn((x, y) => (x > 9 && x < 30 && y > 9 && y < 30 ? 1 : 0), [250, 215, 90])
      picture.data.set([0, 0, 0, 255], (15 * SIZE + 12) * 4)
      const cut = withoutPaper(picture)
      expect(cut && at(cut, 10, 15)).toStrictEqual([250, 215, 90, 255])
    })

    await it('finds none on a clear picture, or when the edges differ', async () => {
      const clear = { data: new Uint8Array(SIZE * SIZE * 4), width: SIZE, height: SIZE }
      expect(withoutPaper(clear)).toBe(null)
      expect(withoutPaper(drawn((_x, y) => (y > 20 ? 1 : 0)))).toBe(null)
    })
  })
}
