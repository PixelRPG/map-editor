import { describe, expect, it } from '@gjsify/unit'
import type { Scene } from 'excalibur'

import { askLayout } from './ask-layout.ts'
import { rasterAskRow } from './ask-raster.ts'
import { DIALOGUE_LINES, DIALOGUE_PADDING_Y, DIALOGUE_TAB_HEIGHT, dialogueGeometry } from './dialogue-layout.ts'
import { rasterFrame, rasterPage } from './dialogue-raster.ts'
import { loadPixelFont, pixelAdvance } from './pixel-font.ts'
import { drawPixelText, PIXEL_LINE_HEIGHT } from './pixel-text.ts'
import { sceneSkin } from './scene-skin.ts'
import { paintBaseSkin } from './skin-picture.ts'
import { skipLayout } from './skip-layout.ts'
import { rasterSkip } from './skip-raster.ts'
import { rasterCue } from './sound-cue-view.ts'
import { BUILT_IN_SKIN_IDS, resolveUiSkin } from './ui-skin.ts'

/**
 * Letters that reach the first and the last row of the line. Not Å and Ů: font
 * hinting lifts their ring by one device pixel, whatever the picture leaves room for.
 */
const TALL = 'ÄÖÜÉgţ'
const scene = { engine: {} } as Scene
const DARK = [0x15, 0x19, 0x2b]

type Ink = (r: number, g: number, b: number, a: number) => boolean
const opaque: Ink = (_r, _g, _b, a) => a > 127
const light: Ink = (r) => r > 127
const dark: Ink = (r, g, b) => r === DARK[0] && g === DARK[1] && b === DARK[2]

/** Ink pixels per UI pixel row of `canvas`, inside the UI pixel columns `from` to `to`. */
function inkRows(canvas: HTMLCanvasElement, k: number, isInk: Ink, from: number, to: number): number[] {
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const rows = new Array<number>(Math.ceil(height / k)).fill(0)
  for (let y = 0; y < height; y++) {
    for (let x = from * k; x < Math.min(width, to * k); x++) {
      const i = (y * width + x) * 4
      if (isInk(data[i], data[i + 1], data[i + 2], data[i + 3])) rows[Math.floor(y / k)]++
    }
  }
  return rows
}

/** The rows of {@link TALL} on a canvas with room to spare on every side. */
function wholeGlyphs(k: number): number[] {
  const canvas = document.createElement('canvas') as HTMLCanvasElement
  canvas.width = 100 * k
  canvas.height = 3 * PIXEL_LINE_HEIGHT * k
  drawPixelText(canvas.getContext('2d') as CanvasRenderingContext2D, TALL, 10, PIXEL_LINE_HEIGHT, k)
  return inkRows(canvas, k, opaque, 0, 100)
}

export default async () => {
  await loadPixelFont()
  // Node has no canvas: the pictures are checked in the GJS run.
  if (typeof document === 'undefined' || !document.createElement('canvas').getContext('2d')) return

  const right = 10 + [...TALL].reduce((sum, ch) => sum + pixelAdvance(ch), 0)

  for (const k of [1, 2, 3]) {
    const spare = wholeGlyphs(k)
    const line = spare.slice(PIXEL_LINE_HEIGHT, 2 * PIXEL_LINE_HEIGHT)
    const geometry = dialogueGeometry({ width: 360 * k, height: 640 * k })

    await describe(`in-game text at ${k} device pixels per UI pixel`, async () => {
      await it('fills its line from the first row to the last and never leaves it', async () => {
        expect(geometry.k).toBe(k)
        expect(line[0] > 0).toBe(true)
        expect(line[PIXEL_LINE_HEIGHT - 1] > 0).toBe(true)
        expect(spare.reduce((a, b) => a + b, 0)).toBe(line.reduce((a, b) => a + b, 0))
      })

      await it('shows whole letters on every line of the text box', async () => {
        const page = rasterPage(sceneSkin(scene), geometry, new Array(DIALOGUE_LINES).fill(TALL)) as HTMLCanvasElement
        const rows = inkRows(page, k, opaque, 0, geometry.boxWidth)
        for (let i = 0; i < DIALOGUE_LINES; i++) {
          const top = DIALOGUE_TAB_HEIGHT + DIALOGUE_PADDING_Y + i * PIXEL_LINE_HEIGHT
          expect(rows.slice(top, top + PIXEL_LINE_HEIGHT)).toStrictEqual(line)
        }
      })

      await it('shows whole letters on the speaker tab', async () => {
        const frame = rasterFrame(sceneSkin(scene), geometry, TALL, pixelAdvance) as HTMLCanvasElement
        expect(inkRows(frame, k, dark, 0, right - 4).slice(0, PIXEL_LINE_HEIGHT)).toStrictEqual(line)
      })

      await it('shows whole letters in a question row, highlighted or not', async () => {
        const [row] = askLayout(geometry, [`${TALL}\n${TALL}\n${TALL}`], pixelAdvance).rows
        const top = (row.height / k - 3 * PIXEL_LINE_HEIGHT) / 2
        const idle = inkRows(
          rasterAskRow(sceneSkin(scene), row, k, false) as HTMLCanvasElement,
          k,
          light,
          12,
          right + 6,
        )
        const lit = inkRows(rasterAskRow(sceneSkin(scene), row, k, true) as HTMLCanvasElement, k, dark, 12, right + 6)
        const three = [...line, ...line, ...line]
        expect(idle.slice(top, top + three.length)).toStrictEqual(three)
        expect(lit.slice(top, top + three.length)).toStrictEqual(three)
      })

      await it('shows whole letters on the Skip control', async () => {
        const layout = skipLayout(geometry, TALL, 1, pixelAdvance)
        const top = (layout.height / k - PIXEL_LINE_HEIGHT) / 2
        const rows = inkRows(rasterSkip(sceneSkin(scene), layout) as HTMLCanvasElement, k, light, 4, right + 2)
        expect(rows.slice(top, top + PIXEL_LINE_HEIGHT)).toStrictEqual(line)
      })

      await it('shows whole letters in a sound caption', async () => {
        const rows = inkRows(rasterCue(sceneSkin(scene), TALL, k) as HTMLCanvasElement, k, light, 2, right - 4)
        expect(rows.slice(1, 1 + PIXEL_LINE_HEIGHT)).toStrictEqual(line)
      })
    })
  }

  /** UI pixels of `canvas` whose device pixels are not all the same. */
  const split = (canvas: HTMLCanvasElement, k: number): number => {
    const { data, width, height } = (canvas.getContext('2d') as CanvasRenderingContext2D).getImageData(
      0,
      0,
      canvas.width,
      canvas.height,
    )
    const words = new Uint32Array(data.buffer, data.byteOffset, width * height)
    let count = 0
    for (let y = 0; y < height; y += k) {
      for (let x = 0; x < width; x += k) {
        const first = words[y * width + x]
        let whole = true
        for (let i = 0; i < k * k; i++) whole &&= words[(y + Math.floor(i / k)) * width + x + (i % k)] === first
        if (!whole) count++
      }
    }
    return count
  }

  for (const base of BUILT_IN_SKIN_IDS) {
    const skin = resolveUiSkin({ base })
    const skinned = { skin, picture: paintBaseSkin(skin) }

    await describe(`the text surfaces in the skin "${base}"`, async () => {
      const k = 3
      const geometry = dialogueGeometry({ width: 360 * k, height: 640 * k })
      const [row] = askLayout(geometry, ['Ja, gern!'], pixelAdvance).rows
      const idle = rasterAskRow(skinned, row, k, false) as HTMLCanvasElement
      const selected = rasterAskRow(skinned, row, k, true) as HTMLCanvasElement

      await it('puts every letter and every border on whole UI pixels', async () => {
        const text = 'Hello! 128'
        const surfaces = [
          rasterFrame(skinned, geometry, text, pixelAdvance),
          rasterPage(skinned, geometry, [text, text, text]),
          rasterSkip(skinned, skipLayout(geometry, text, k, pixelAdvance)),
          rasterCue(skinned, text, k),
          idle,
          selected,
        ]
        expect(surfaces.map((canvas) => split(canvas as HTMLCanvasElement, k))).toStrictEqual([0, 0, 0, 0, 0, 0])
      })

      await it('marks the selected row with a shape, not with its colour alone', async () => {
        /** The colours in the 8 × 8 UI pixels around the place of the mark. */
        const colours = (canvas: HTMLCanvasElement) => {
          const { data } = (canvas.getContext('2d') as CanvasRenderingContext2D).getImageData(
            5 * k,
            canvas.height / 2 - 4 * k,
            6 * k,
            8 * k,
          )
          return new Set(new Uint32Array(data.buffer, data.byteOffset, data.length / 4)).size
        }
        expect(colours(idle)).toBe(1)
        expect(colours(selected)).toBe(2)
      })
    })
  }
}
