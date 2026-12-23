import type { Scene } from 'excalibur'
import { drawPixelText, PIXEL_LINE_HEIGHT } from './pixel-text.ts'
import { sceneSkin, windowSurface } from './scene-skin.ts'
import { SKIP_ICON_WIDTH, SKIP_PADDING_X, type SkipLayout } from './skip-layout.ts'

/** Two arrow heads and a bar, as columns of UI pixels: [x, height]. */
const ICON: readonly (readonly [number, number])[] = [
  [0, 7],
  [1, 5],
  [2, 3],
  [3, 1],
  [4, 7],
  [5, 5],
  [6, 3],
  [7, 1],
  [8, 7],
  [9, 7],
]

/** The whole control drawn once, a device-pixel canvas of the layout's size. */
export function rasterSkip(scene: Scene, layout: SkipLayout): HTMLCanvasElement | null {
  const surface = windowSurface(scene, 'window', layout, layout.k)
  if (!surface) return null
  const { canvas, ctx } = surface
  const { k, width, height } = layout
  ctx.fillStyle = sceneSkin(scene).skin.palette.text
  drawPixelText(ctx, layout.label, SKIP_PADDING_X, (height / k - PIXEL_LINE_HEIGHT) / 2, k)
  const left = width - (SKIP_PADDING_X + SKIP_ICON_WIDTH) * k
  for (const [x, tall] of ICON) ctx.fillRect(left + x * k, Math.floor((height / k - tall) / 2) * k, k, tall * k)
  return canvas
}
