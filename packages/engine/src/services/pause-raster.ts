import type { PauseLayout } from './pause-layout.ts'
import { drawPixelText, PIXEL_LINE_HEIGHT } from './pixel-text.ts'
import { type DrawnSkin, windowSurface } from './scene-skin.ts'

/** The window with its title. Device-pixel canvas of the window's size. */
export function rasterPauseWindow(drawn: DrawnSkin, layout: PauseLayout): HTMLCanvasElement | null {
  const surface = windowSurface(drawn, 'window', layout.window, layout.k)
  if (!surface) return null
  surface.ctx.fillStyle = drawn.skin.palette.text
  drawPixelText(surface.ctx, layout.title, layout.titleAt.x, layout.titleAt.y, layout.k)
  return surface.canvas
}

/** The button, looking like the selected row of a question; under a finger like any button held down. */
export function rasterPauseButton(drawn: DrawnSkin, layout: PauseLayout, held: boolean): HTMLCanvasElement | null {
  const { k, label, labelX, button } = layout
  const surface = windowSurface(drawn, held ? 'button-down' : 'cursor', button, k)
  if (!surface) return null
  const { canvas, ctx } = surface
  const { palette } = drawn.skin
  ctx.fillStyle = held ? palette.text : palette.shadow
  const middle = Math.floor(button.height / k / 2)
  ctx.fillRect(6 * k, (middle - 2) * k, 4 * k, 4 * k)
  drawPixelText(ctx, label, labelX, (button.height / k - PIXEL_LINE_HEIGHT) / 2 + (held ? 1 : 0), k)
  return canvas
}
