import type { Scene } from 'excalibur'
import {
  DIALOGUE_LINES,
  DIALOGUE_PADDING_X,
  DIALOGUE_PADDING_Y,
  DIALOGUE_TAB_HEIGHT,
  DIALOGUE_TAB_PADDING_X,
  type DialogueGeometry,
} from './dialogue-layout.ts'
import { drawPixelText, PIXEL_LINE_HEIGHT } from './pixel-text.ts'
import { sceneSkin, sceneWindow } from './scene-skin.ts'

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

/** The window and the speaker's tab. Drawn once when the box opens. */
export function rasterFrame(
  scene: Scene,
  geometry: DialogueGeometry,
  speaker: string | null,
  advance: (ch: string) => number,
): HTMLCanvasElement | null {
  const made = makeCanvas(rasterSize(geometry))
  if (!made) return null
  const { canvas, ctx } = made
  const { k, boxWidth, boxHeight } = geometry
  const window = sceneWindow(scene, 'window', { width: boxWidth, height: boxHeight }, k)
  if (window) ctx.drawImage(window, 0, DIALOGUE_TAB_HEIGHT * k)
  if (speaker) {
    let width = 0
    for (const ch of speaker) width += advance(ch)
    const tabWidth = Math.min(boxWidth, Math.ceil(width) + 2 * DIALOGUE_TAB_PADDING_X)
    // The tab covers the window's border, so its name has the font's whole line.
    const tabHeight = DIALOGUE_TAB_HEIGHT + 2
    const tab = sceneWindow(scene, 'tab', { width: tabWidth, height: tabHeight }, k)
    if (tab) ctx.drawImage(tab, 0, 0)
    ctx.fillStyle = sceneSkin(scene).skin.palette.shadow
    drawPixelText(ctx, speaker, DIALOGUE_TAB_PADDING_X, (tabHeight - PIXEL_LINE_HEIGHT) / 2, k)
  }
  return canvas
}

/** One page's lines on a transparent image, laid out at the box's text origin. Drawn once per page. */
export function rasterPage(
  scene: Scene,
  geometry: DialogueGeometry,
  lines: readonly string[],
): HTMLCanvasElement | null {
  const made = makeCanvas(rasterSize(geometry))
  if (!made) return null
  const { canvas, ctx } = made
  ctx.fillStyle = sceneSkin(scene).skin.palette.text
  const y0 = DIALOGUE_TAB_HEIGHT + DIALOGUE_PADDING_Y
  for (let i = 0; i < Math.min(lines.length, DIALOGUE_LINES); i++) {
    drawPixelText(ctx, lines[i], DIALOGUE_PADDING_X, y0 + i * PIXEL_LINE_HEIGHT, geometry.k)
  }
  return canvas
}
