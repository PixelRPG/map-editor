import { describe, expect, it } from '@gjsify/unit'

import {
  type FigurePage,
  figurePage,
  figuresIn,
  isCleanCut,
  picturesForCell,
  severalFigures,
  stripOf,
  tidySheet,
} from './drawn-figure.model.ts'
import { visibleBox } from './drawing.model.ts'
import { relaidSheet, sheetSize } from './sheet-layout.ts'
import type { SheetPicture } from './sheet-profile.ts'

type Rgba = readonly [number, number, number, number]
type Block = readonly [x: number, y: number, width: number, height: number, colour?: Rgba]

const WHITE: Rgba = [255, 255, 255, 255]
const CLEAR: Rgba = [0, 0, 0, 0]
const GREEN: Rgba = [40, 140, 60, 255]
const RED: Rgba = [200, 30, 30, 255]

function paint(width: number, height: number, ground: Rgba, ...blocks: Block[]): SheetPicture {
  const data = new Uint8Array(width * height * 4)
  for (const [x0, y0, w, h, colour = GREEN] of [[0, 0, width, height, ground] as const, ...blocks]) {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) data.set(colour, (y * width + x) * 4)
  }
  return { data, width, height }
}

const drawn = (picture: SheetPicture) =>
  visibleBox(picture, { x: 0, y: 0, width: picture.width, height: picture.height })
const colourAt = ({ data, width }: SheetPicture, x: number, y: number) => [
  ...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4),
]
const cut = (spriteWidth: number, spriteHeight: number) => ({ spriteWidth, spriteHeight, spacing: 0, margin: 0 })

export default async () => {
  await describe('drawn-figure.model', async () => {
    await describe('figuresIn', async () => {
      await it('finds two figures of about one height side by side, from left to right', async () => {
        const page = paint(400, 260, CLEAR, [30, 30, 100, 200], [240, 40, 120, 190])
        expect(figuresIn(page)).toStrictEqual([
          { x: 30, y: 30, width: 100, height: 200 },
          { x: 240, y: 40, width: 120, height: 190 },
        ])
      })

      await it('gives a drop beside a figure to the nearest', async () => {
        const page = paint(400, 260, CLEAR, [30, 30, 100, 200], [150, 60, 8, 8], [240, 40, 120, 190])
        expect(figuresIn(page)?.map(({ x, width }) => [x, width])).toStrictEqual([
          [30, 128],
          [240, 120],
        ])
      })

      const none: Record<string, SheetPicture> = {
        'one figure': paint(400, 260, CLEAR, [30, 30, 100, 200]),
        'a big one and a small one': paint(400, 260, CLEAR, [30, 30, 100, 200], [240, 130, 90, 100]),
        'a figure and its spear': paint(400, 260, CLEAR, [30, 30, 100, 200], [240, 30, 20, 200]),
        'rows of figures': paint(400, 400, CLEAR, [30, 10, 90, 170], [30, 210, 90, 170], [240, 10, 90, 380]),
        'pixel art': paint(64, 32, CLEAR, [4, 2, 20, 28], [36, 2, 20, 28]),
        'an empty page': paint(400, 260, CLEAR),
      }
      for (const [what, page] of Object.entries(none)) {
        await it(`is not sure of ${what}`, async () => {
          expect(figuresIn(page)).toBeNull()
        })
      }
    })

    await it('looks at a page of two figures without its paper', async () => {
      const page = severalFigures(paint(400, 260, WHITE, [30, 30, 100, 200], [240, 40, 120, 190]))
      expect([page?.figures.length, page?.cut !== null]).toStrictEqual([2, true])
      expect(severalFigures(paint(400, 260, WHITE, [30, 30, 100, 200]))).toBeNull()
      // One stands, one takes a wide step.
      expect(severalFigures(paint(600, 260, WHITE, [30, 30, 90, 200], [300, 30, 210, 200]))?.figures.length).toBe(2)
    })

    await describe('stripOf', async () => {
      const page = (height: number, ...figures: Block[]): FigurePage =>
        figurePage(paint(300, height, WHITE, ...figures))

      await it('puts the figures of all files in one row, feet on one line, and leaves a crouch small', async () => {
        const strip = stripOf([page(300, [50, 40, 100, 220]), page(300, [80, 100, 140, 160, RED])])
        expect([strip.columns, strip.width, strip.height]).toStrictEqual([2, 140, 220])
        expect(colourAt(strip.picture, 70, 219)).toStrictEqual([...GREEN])
        expect(colourAt(strip.picture, 140 + 70, 219)).toStrictEqual([...RED])
        expect(colourAt(strip.picture, 140 + 70, 50)[3]).toBe(0)
      })

      await it('makes figures from pages of different sizes as tall as each other', async () => {
        const strip = stripOf([page(300, [50, 40, 100, 220]), page(500, [80, 100, 50, 110, RED])])
        expect(strip.height).toBe(220)
        expect(colourAt(strip.picture, strip.width * 1.5, 5)).toStrictEqual([...RED])
      })

      await it('keeps the paper when somebody wants it', async () => {
        const strip = stripOf([page(300, [50, 40, 100, 220])], false)
        expect(strip.picture.width).toBe(100)
      })
    })

    await describe('tidySheet', async () => {
      await it('takes the air all cells have and makes the sheet as small as a drawing, however it is cut', async () => {
        const page = paint(2000, 1200, CLEAR, [100, 100, 400, 1000], [1200, 200, 600, 900, RED])
        const { picture, columns, width, height } = tidySheet(page, cut(1000, 1200))
        expect([columns, picture.width, picture.height]).toStrictEqual([2, width * 2, height])
        expect(Math.max(width, height) <= 192).toBe(true)
        expect(drawn(picture)).toStrictEqual({ x: 0, y: 0, width: width * 2, height })
      })
    })

    await it('tells a cut between the figures from one through them', async () => {
      const page = paint(400, 260, CLEAR, [30, 30, 100, 200], [240, 40, 120, 190])
      expect([cut(200, 260), cut(100, 130), cut(133, 260), cut(40, 26)].map((c) => isCleanCut(page, c))).toStrictEqual([
        true,
        false,
        false,
        false,
      ])
    })

    await describe('picturesForCell', async () => {
      const page = figurePage(paint(1000, 1200, WHITE, [100, 100, 800, 1000]))
      const cell = { width: 60, height: 100, stands: { x: 10, y: 10, width: 40, height: 80 }, isFixed: false }

      await it('makes a drawing as tall as the figure and puts it on the same ground', async () => {
        const [picture] = picturesForCell([page], cell)
        expect(picture.height).toBe(100)
        expect(drawn(picture)).toStrictEqual({ x: 0, y: 10, width: picture.width, height: 80 })
        // Wider than the cell: the figure spreads its legs, and the cell gets wider for it.
        expect(picture.width).toBe(64)
      })

      await it('stays as narrow as a cell with boxes in it', async () => {
        const [picture] = picturesForCell([page], { ...cell, isFixed: true })
        expect(picture.width).toBe(60)
      })

      await it('leaves pixel art its pixels', async () => {
        const small = figurePage(paint(16, 20, CLEAR, [2, 1, 10, 19]))
        const [picture] = picturesForCell([small], {
          ...cell,
          width: 16,
          height: 24,
          stands: { x: 0, y: 0, width: 16, height: 24 },
        })
        expect(drawn(picture).height).toBe(19)
      })
    })
  })

  await describe('relaidSheet', async () => {
    const grid = (columns: number, rows: number, spriteWidth: number) => ({
      columns,
      rows,
      spriteWidth,
      spriteHeight: 20,
      spacing: 0,
      margin: 0,
    })
    const sheet = paint(10, 20, CLEAR, [2, 4, 6, 16])
    const pictures = {
      host: [1, paint(14, 20, CLEAR, [0, 4, 14, 16, RED])],
      guest: [2, paint(11, 20, CLEAR, [0, 4, 11, 16, WHITE])],
    } as const

    await it('looks the same whoever added a picture first', async () => {
      const add = (from: SheetPicture, a: ReturnType<typeof grid>, b: ReturnType<typeof grid>, who: 'host' | 'guest') =>
        relaidSheet(from, a, b, new Map([pictures[who]]))
      const start = grid(1, 1, 10)
      const all = grid(1, 3, 14)
      const hostFirst = add(add(sheet, start, grid(1, 2, 14), 'host'), grid(1, 2, 14), all, 'guest')
      const guestFirst = add(add(sheet, start, grid(1, 3, 12), 'guest'), grid(1, 3, 12), all, 'host')
      expect([hostFirst.width, hostFirst.height]).toStrictEqual([14, 60])
      expect([...hostFirst.data]).toStrictEqual([...guestFirst.data])
      expect(colourAt(hostFirst, 7, 19)).toStrictEqual([...GREEN])
      expect(colourAt(hostFirst, 0, 39)).toStrictEqual([...RED])
      expect(colourAt(hostFirst, 7, 59)).toStrictEqual([...WHITE])
    })

    await it('knows how large a sheet is with gaps and border, and that some numbers make none', async () => {
      expect(sheetSize({ ...grid(3, 2, 10), spacing: 1000, margin: 5 })).toStrictEqual({ width: 2040, height: 1050 })
      const wrong = [{ rows: 0 }, { columns: 1.5 }, { spriteWidth: Number.NaN }, { spacing: -1 }, { margin: Infinity }]
      expect(wrong.map((part) => sheetSize({ ...grid(1, 1, 10), ...part }))).toStrictEqual(wrong.map(() => null))
    })

    await it('keeps gaps and border of the sheet', async () => {
      const spaced = { ...grid(2, 1, 10), spacing: 2, margin: 1 }
      const before = paint(24, 22, CLEAR, [1, 1, 10, 20], [13, 1, 10, 20, RED])
      const after = relaidSheet(before, spaced, { ...spaced, rows: 2 }, new Map())
      expect([after.width, after.height]).toStrictEqual([24, 44])
      expect([colourAt(after, 1, 1), colourAt(after, 13, 20)]).toStrictEqual([[...GREEN], [...RED]])
    })
  })
}
