import {
  DIALOGUE_LINES,
  DIALOGUE_PADDING_X,
  DIALOGUE_PADDING_Y,
  DIALOGUE_TAB_HEIGHT,
  DIALOGUE_TAB_PADDING_X,
  type DialogueGeometry,
} from './dialogue-layout.ts'
import { drawPixelText, PIXEL_LINE_HEIGHT } from './pixel-text.ts'

/** Dark blue-black panel with cream text: contrast ≈ 15:1, readable on any map and in either app theme. */
const PANEL = '#15192b'
const BORDER = '#f2e8cf'
const TEXT = '#fff8e6'
const TAB = '#f2e8cf'
const TAB_TEXT = '#15192b'

export interface RasterSize {
  readonly width: number
  readonly height: number
}

/** Device-pixel size of the frame and text images for `geometry` (whole numbers). */
export function rasterSize(geometry: DialogueGeometry): RasterSize {
  return { width: geometry.boxWidth * geometry.k, height: (geometry.boxHeight + DIALOGUE_TAB_HEIGHT) * geometry.k }
}

function makeCanvas(size: RasterSize): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  const canvas = document.createElement('canvas') as HTMLCanvasElement
  canvas.width = Math.max(1, Math.round(size.width))
  canvas.height = Math.max(1, Math.round(size.height))
  const ctx = canvas.getContext('2d')
  return ctx ? { canvas, ctx } : null
}

/** The panel, border, and the speaker's tab. Drawn once when the box opens. */
export function rasterFrame(
  geometry: DialogueGeometry,
  speaker: string | null,
  advance: (ch: string) => number,
): HTMLCanvasElement | null {
  const made = makeCanvas(rasterSize(geometry))
  if (!made) return null
  const { canvas, ctx } = made
  const k = geometry.k
  const top = DIALOGUE_TAB_HEIGHT
  ctx.fillStyle = BORDER
  ctx.fillRect(0, top * k, geometry.boxWidth * k, geometry.boxHeight * k)
  ctx.fillStyle = PANEL
  ctx.fillRect(2 * k, (top + 2) * k, (geometry.boxWidth - 4) * k, (geometry.boxHeight - 4) * k)
  if (speaker) {
    let width = 0
    for (const ch of speaker) width += advance(ch)
    const tabWidth = Math.min(geometry.boxWidth, Math.ceil(width) + 2 * DIALOGUE_TAB_PADDING_X)
    ctx.fillStyle = TAB
    // The tab covers the box's border, so its name has the font's whole line.
    const tabHeight = top + 2
    ctx.fillRect(0, 0, tabWidth * k, tabHeight * k)
    ctx.fillStyle = TAB_TEXT
    drawPixelText(ctx, speaker, DIALOGUE_TAB_PADDING_X, (tabHeight - PIXEL_LINE_HEIGHT) / 2, k)
  }
  return canvas
}

/** One page's lines on a transparent image, laid out at the box's text origin. Drawn once per page. */
export function rasterPage(geometry: DialogueGeometry, lines: readonly string[]): HTMLCanvasElement | null {
  const made = makeCanvas(rasterSize(geometry))
  if (!made) return null
  const { canvas, ctx } = made
  ctx.fillStyle = TEXT
  const y0 = DIALOGUE_TAB_HEIGHT + DIALOGUE_PADDING_Y
  for (let i = 0; i < Math.min(lines.length, DIALOGUE_LINES); i++) {
    drawPixelText(ctx, lines[i], DIALOGUE_PADDING_X, y0 + i * PIXEL_LINE_HEIGHT, geometry.k)
  }
  return canvas
}
