import { describe, expect, it } from '@gjsify/unit'

import {
  DRAWING_SIZES,
  isOneDrawing,
  isSizedSheet,
  paperOf,
  shrunkPicture,
  visibleBox,
  sizeChoices,
  worldHeightAt,
} from './drawing.model.ts'
import type { SpriteSetData } from '@pixelrpg/engine'
import type { SheetPicture } from './sheet-profile.ts'

type Rgba = readonly [number, number, number, number]
type Block = readonly [x: number, y: number, width: number, height: number, colour: Rgba]

const WHITE: Rgba = [255, 255, 255, 255]
const CLEAR: Rgba = [255, 255, 255, 0]
const GREEN: Rgba = [40, 140, 60, 255]

function paint(width: number, height: number, ground: Rgba, ...blocks: Block[]): SheetPicture {
  const data = new Uint8Array(width * height * 4)
  const fill = ([x0, y0, w, h, colour]: Block) => {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) data.set(colour, (y * width + x) * 4)
  }
  for (const block of [[0, 0, width, height, ground] as const, ...blocks]) fill(block)
  return { data, width, height }
}

/** Three across and four down, a figure in each, with air around it. */
const sheet = (ground: Rgba) =>
  paint(
    48,
    64,
    ground,
    ...Array.from({ length: 12 }, (_, i): Block => [(i % 3) * 16 + 3, Math.floor(i / 3) * 16 + 2, 10, 12, GREEN]),
  )

export default async () => {
  await describe('one drawing or a sheet', async () => {
    await it('takes a figure on paper, and a photo, for one drawing', async () => {
      expect(isOneDrawing(paint(540, 720, WHITE, [100, 200, 300, 400, GREEN]))).toBe(true)
      expect(isOneDrawing(paint(540, 720, CLEAR, [100, 200, 300, 400, GREEN]))).toBe(true)
      expect(isOneDrawing(paint(540, 720, WHITE, [100, 200, 300, 400, GREEN], [500, 20, 12, 12, GREEN]))).toBe(true)
      expect(isOneDrawing(paint(400, 300, GREEN, [0, 0, 400, 150, [90, 150, 230, 255]]))).toBe(true)
    })

    await it('does not take several figures in rows for one', async () => {
      expect(isOneDrawing(sheet(WHITE))).toBe(false)
      expect(isOneDrawing(sheet(CLEAR))).toBe(false)
      expect(isOneDrawing(paint(64, 64, WHITE))).toBe(false)
    })

    await it('knows the paper by the edges, also when something touches one', async () => {
      expect(paperOf(paint(100, 100, WHITE, [40, 40, 20, 60, GREEN]))).toBe(-1)
      expect(paperOf(paint(100, 100, WHITE, [0, 0, 100, 60, GREEN]))).toBe(null)
    })
  })

  await describe('shrunkPicture', async () => {
    await it('keeps the shape and leaves a small picture alone', async () => {
      const { width, height, data } = shrunkPicture(paint(1080, 1440, WHITE, [300, 300, 400, 900, GREEN]))
      expect([width, height, data.length]).toStrictEqual([144, 192, 144 * 192 * 4])
      expect([...data.slice(0, 4)]).toStrictEqual([...WHITE])
      const small = sheet(CLEAR)
      expect(shrunkPicture(small)).toBe(small)
      const pole = shrunkPicture(paint(30, 3000, GREEN))
      expect([pole.width, pole.height]).toStrictEqual([2, 192])
    })

    await it('lets clear pixels lend no colour', async () => {
      // Half of every new pixel is clear white, half green.
      const stripes = Array.from({ length: 192 }, (_, i): Block => [0, i * 2, 384, 1, GREEN])
      const { data } = shrunkPicture(paint(384, 384, CLEAR, ...stripes))
      expect([...data.slice(0, 4)]).toStrictEqual([40, 140, 60, 128])
    })
  })

  await describe('how large a drawing stands', async () => {
    await it('is measured in heroes, and a long one stays in the room', async () => {
      expect(DRAWING_SIZES.map((size) => worldHeightAt(size, 24, 144, 192))).toStrictEqual([12, 24, 48, 72])
      expect(worldHeightAt(1, 24, 3000, 300)).toBe(5)
    })

    await it('has the height a picture stands at among the choices, once', async () => {
      const area = { width: 16, height: 16 }
      const usual = [
        { size: 0.5, height: 11 },
        { size: 1, height: 21 },
        { size: 2, height: 42 },
        { size: 3, height: 63 },
      ]
      const choices = (now?: number, drawn?: number) => sizeChoices({ heroHeight: 21, area, now, drawn })
      expect(choices()).toStrictEqual(usual)
      expect(choices(42)).toStrictEqual(usual)
      // 16 px are neither small nor as large as this hero.
      expect(choices(16, 16)).toStrictEqual([{ size: 'drawn', height: 16 }, ...usual])
      expect(choices(21, 16)).toStrictEqual([{ size: 'drawn', height: 16 }, ...usual])
      expect(choices(30, 16)).toStrictEqual([{ size: 'drawn', height: 16 }, { size: 'now', height: 30 }, ...usual])
    })

    await it('is asked for one picture and for large ones, not for somebody who walks', async () => {
      const sheet = (over: Partial<SpriteSetData>) =>
        isSizedSheet({
          kind: 'character',
          columns: 3,
          rows: 4,
          spriteWidth: 16,
          spriteHeight: 32,
          ...over,
        } as SpriteSetData)
      expect(sheet({})).toBe(false)
      expect(sheet({ columns: 1, rows: 1 })).toBe(true)
      expect(sheet({ spriteWidth: 500, spriteHeight: 500 })).toBe(true)
      expect(sheet({ worldHeight: 48 })).toBe(true)
      expect(sheet({ columns: 1, rows: 1, kind: 'tileset' })).toBe(false)
    })

    await it('measures a figure without the air around it', async () => {
      const cell = { x: 16, y: 16, width: 16, height: 16 }
      expect(visibleBox(sheet(CLEAR), cell)).toStrictEqual({ x: 19, y: 18, width: 10, height: 12 })
      expect(visibleBox(paint(16, 16, CLEAR), { ...cell, x: 0, y: 0 })).toStrictEqual({ ...cell, x: 0, y: 0 })
    })
  })
}
