import type { Scene } from 'excalibur'
import { ASK_ROW_PADDING_X, type AskRowLayout, rowTextTop } from './ask-layout.ts'
import { drawPixelText, PIXEL_LINE_HEIGHT } from './pixel-text.ts'
import { sceneSkin, windowSurface } from './scene-skin.ts'

/** One row drawn once, in the idle or the highlighted look. Device-pixel canvas of the row's size. */
export function rasterAskRow(
  scene: Scene,
  row: AskRowLayout,
  k: number,
  highlighted: boolean,
): HTMLCanvasElement | null {
  const surface = windowSurface(scene, highlighted ? 'cursor' : 'window', row, k)
  if (!surface) return null
  const { canvas, ctx } = surface
  const { palette } = sceneSkin(scene).skin
  ctx.fillStyle = highlighted ? palette.shadow : palette.text
  // The mark that tells the selected row apart without its colour.
  if (highlighted) ctx.fillRect(6 * k, canvas.height / 2 - 2 * k, 4 * k, 4 * k)
  const top = rowTextTop(canvas.height / k, row.lines.length)
  row.lines.forEach((line, i) => {
    drawPixelText(ctx, line, ASK_ROW_PADDING_X, top + i * PIXEL_LINE_HEIGHT, k)
  })
  return canvas
}
