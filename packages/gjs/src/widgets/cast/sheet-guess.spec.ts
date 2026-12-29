import { describe, expect, it } from '@gjsify/unit'

import { guessTiles, type SheetGuess } from './sheet-guess.ts'
import {
  CLEAR,
  type Colour,
  figureSheet,
  paintPicture,
  scatter,
  shippedPicture,
  tileSheet,
  withGaps,
} from './sheet-pictures.test-data.ts'
import type { SheetPicture } from './sheet-profile.ts'

const PINK: Colour = [255, 0, 255, 255]
const STARTER = 'blank-starter/spritesets/roguelike.png'
/** Houses with windows and stones of half a tile. */
const VILLAGE = 'harvest/spritesets/village.png'

/** `16+1m2` is a 16 px tile, 1 px apart, in a frame of 2 px. */
const cut = ({ slicing }: SheetGuess) => `${slicing.spriteWidth}+${slicing.spacing}m${slicing.margin}`
const best = (picture: SheetPicture, own = 16) => {
  const [guess] = guessTiles(picture, own)
  return `${cut(guess)}${guess.sure ? '' : ' unsure'}`
}
const isUnsure = (picture: SheetPicture) => guessTiles(picture, 16).every((guess) => !guess.sure)
const clamp = (value: number) => Math.max(0, Math.min(255, Math.round(value)))

export default async () => {
  await describe('guessTiles: the shipped sheets', async () => {
    await it('finds the 1 px gutters of the starter sheet, whatever size the project has', async () => {
      const picture = shippedPicture(STARTER)
      for (const own of [8, 16, 32, 48]) expect(best(picture, own)).toBe('16+1m0')
      const [guess] = guessTiles(picture, 16)
      expect([guess.columns, guess.rows]).toStrictEqual([57, 31])
    })

    await it('finds 16 px without gutters', async () => {
      for (const name of ['garden', 'kitchen', 'forest', 'glasshouse', 'hall']) {
        expect(best(shippedPicture(`harvest/spritesets/${name}.png`))).toBe('16+0m0')
      }
    })

    await it('says 16 px but is not sure where 8 px would fit almost as well', async () => {
      expect(best(shippedPicture(VILLAGE))).toBe('16+0m0 unsure')
    })
  })

  await describe('guessTiles: painted sheets', async () => {
    await it('finds every usual size, whatever size the project has', async () => {
      for (const size of [8, 16, 24, 32, 48, 64]) {
        for (const own of [8, 16, 32, 48]) {
          expect(best(tileSheet({ size, columns: 8, rows: 6 }), own)).toBe(`${size}+0m0`)
          expect(best(tileSheet({ size, columns: 8, rows: 6, spacingX: 1, spacingY: 1 }), own)).toBe(`${size}+1m0`)
        }
      }
    })

    await it('finds an unusual size when the project uses it', async () => {
      expect(best(tileSheet({ size: 20, columns: 8, rows: 6 }), 20)).toBe('20+0m0')
    })

    await it('finds gutters inside a frame, clear or coloured', async () => {
      const sheet = { size: 16, columns: 8, rows: 6, spacingX: 2, spacingY: 2, margin: 2 }
      expect(best(tileSheet(sheet))).toBe('16+2m2')
      expect(best(tileSheet({ ...sheet, gutter: PINK, spacingX: 1, spacingY: 1 }))).toBe('16+1m2')
    })

    await it('finds tight tiles inside a frame', async () => {
      expect(best(tileSheet({ size: 16, columns: 8, rows: 6, margin: 3, gutter: PINK }))).toBe('16+0m3')
    })

    await it('finds gaps around things with air inside their tiles', async () => {
      const things = figureSheet(4, 4, 16, 16)
      for (const gutter of [CLEAR, PINK]) {
        for (const [spacing, margin] of [
          [1, 0],
          [2, 2],
        ]) {
          expect(best(withGaps(things, 16, 16, { spacing, margin, gutter })).split(' ')[0]).toBe(
            `16+${spacing}m${margin}`,
          )
        }
      }
    })

    await it('finds gaps in a sheet of very few tiles', async () => {
      expect(best(tileSheet({ size: 16, columns: 2, rows: 2, spacingX: 1, spacingY: 1 })).split(' ')[0]).toBe('16+1m0')
    })

    await it('finds the border of the starter sheet laid out without gaps', async () => {
      const { data, width, height } = shippedPicture(STARTER)
      const tight = paintPicture(57 * 16, 31 * 16, (x, y) => {
        const at = ((y + Math.floor(y / 16)) * width + x + Math.floor(x / 16)) * 4
        return at < width * height * 4 ? [data[at], data[at + 1], data[at + 2], data[at + 3]] : CLEAR
      })
      expect(best(withGaps(tight, 16, 16, { spacing: 0, margin: 2, gutter: PINK })).split(' ')[0]).toBe('16+0m2')
    })

    await it('reads a strip one tile high', async () => {
      expect(best(tileSheet({ size: 32, columns: 8, rows: 1 }))).toBe('32+0m0')
      expect(best(tileSheet({ size: 16, columns: 8, rows: 1, spacingX: 1 }))).toBe('16+1m0')
    })

    await it('reads rows that a decoder padded', async () => {
      const { data, width, height } = tileSheet({ size: 16, columns: 8, rows: 6 })
      const stride = width * 4 + 12
      const padded = new Uint8Array(stride * height).fill(77)
      for (let y = 0; y < height; y++) padded.set(data.subarray(y * width * 4, (y + 1) * width * 4), y * stride)
      expect(best({ data: padded, width, height, stride })).toBe('16+0m0')
    })

    await it('ignores colours hidden below clear pixels', async () => {
      const noise: Colour[] = [
        [255, 0, 0, 0],
        [0, 255, 0, 0],
      ]
      const sheet = tileSheet({ size: 16, columns: 8, rows: 6, spacingX: 1, spacingY: 1 })
      const { data, width } = sheet
      const dirty = paintPicture(width, sheet.height, (x, y) => {
        const at = (y * width + x) * 4
        return data[at + 3] === 0 ? noise[scatter(2, x, y)] : [data[at], data[at + 1], data[at + 2], 255]
      })
      expect(best(dirty)).toBe('16+1m0')
    })
  })

  await describe('guessTiles: honest when the picture does not say', async () => {
    await it('is unsure about gutters one way only, which a sheet cannot store', async () => {
      expect(best(tileSheet({ size: 16, columns: 8, rows: 6, spacingX: 1 }))).toBe('16+0m0 unsure')
      expect(best(tileSheet({ size: 16, columns: 8, rows: 6, spacingY: 1 }))).toBe('16+0m0 unsure')
    })

    await it('is unsure when tiles are left over at the edge', async () => {
      expect(best(tileSheet({ size: 16, columns: 8, rows: 6, rest: 5 }))).toBe('16+0m0 unsure')
    })

    await it('does not take air inside the tiles for gutters or a frame', async () => {
      for (const size of [16, 24, 32]) {
        const picture = tileSheet({ size, columns: 8, rows: 6, padding: 2 })
        expect(isUnsure(picture)).toBe(true)
        expect(guessTiles(picture, 16).every(({ slicing }) => slicing.spacing === 0 && slicing.margin === 0)).toBe(true)
      }
    })

    await it('is unsure about flat colours and one hard edge on a grid line', async () => {
      expect(isUnsure(paintPicture(128, 128, () => [20, 90, 20, 255]))).toBe(true)
      expect(isUnsure(paintPicture(128, 128, (x, y) => (x < 64 !== y < 64 ? PINK : [20, 90, 20, 255])))).toBe(true)
      expect(isUnsure(paintPicture(64, 64, () => CLEAR))).toBe(true)
    })

    await it('is unsure about noise', async () => {
      const channel = (x: number, y: number, salt: number) => scatter(256, x, y, salt)
      const colours = paintPicture(256, 256, (x, y) => [channel(x, y, 1), channel(x, y, 2), channel(x, y, 3), 255])
      const blackAndWhite = paintPicture(128, 128, (x, y) => (scatter(2, x, y) ? PINK : [0, 0, 0, 255]))
      expect([isUnsure(colours), isUnsure(blackAndWhite)]).toStrictEqual([true, true])
    })

    await it('is unsure about a photo, also one stored in blocks of 8 px', async () => {
      const photo = (block: number) =>
        paintPicture(320, 240, (x, y) => {
          const [bx, by] = [Math.floor(x / block) * block, Math.floor(y / block) * block]
          const light = 120 + 80 * Math.sin(bx / 40) + 40 * Math.cos(by / 31) + scatter(9, x, y)
          return [clamp(light), clamp(light * 0.8), clamp(light * 0.6 + by / 8), 255]
        })
      expect([isUnsure(photo(1)), isUnsure(photo(8))]).toStrictEqual([true, true])
    })

    await it('is unsure about soft gradients, even when their steps lie on the grid', async () => {
      for (const shift of [0, 1, 3, 4]) {
        expect(isUnsure(paintPicture(256, 256, (x, y) => [x >> shift, y >> shift, 128, 255]))).toBe(true)
      }
    })

    await it('does not take enlarged pixels for tiles', async () => {
      for (const scale of [2, 3, 4]) {
        const shade = (x: number, y: number) => 60 + 40 * scatter(5, Math.floor(x / scale), Math.floor(y / scale))
        expect(isUnsure(paintPicture(192, 192, (x, y) => [shade(x, y), 60, 9, 255]))).toBe(true)
      }
    })
  })

  await describe('guessTiles: always an answer', async () => {
    await it('takes a picture smaller than a tile as one tile', async () => {
      const [guess] = guessTiles(
        paintPicture(1, 1, () => PINK),
        16,
      )
      expect(guess.slicing).toStrictEqual({ spriteWidth: 1, spriteHeight: 1, spacing: 0, margin: 0 })
      expect([guess.columns, guess.rows, guess.sure]).toStrictEqual([1, 1, false])
    })

    await it('answers for a picture without pixels and a useless project size', async () => {
      expect(
        best(
          paintPicture(0, 0, () => CLEAR),
          16,
        ),
      ).toBe('16+0m0 unsure')
      for (const own of [0, -4, Number.NaN, 1.5]) {
        expect(best(tileSheet({ size: 16, columns: 8, rows: 6 }), own)).toBe('16+0m0')
      }
    })

    await it('offers others after the best one: never twice, never sure', async () => {
      const guesses = guessTiles(tileSheet({ size: 16, columns: 8, rows: 6 }), 16)
      expect(guesses.map(cut)).toStrictEqual([...new Set(guesses.map(cut))])
      expect(guesses.length > 1).toBe(true)
      expect(guesses.slice(1).some(({ sure }) => sure)).toBe(false)
    })
  })
}
