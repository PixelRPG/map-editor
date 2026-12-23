import { FUSION_PIXEL_12_METRICS } from './fusion-pixel-12-metrics.ts'
import { PIXEL_FONT_FAMILY } from './pixel-font.ts'

const { size, ascent, descent } = FUSION_PIXEL_12_METRICS

/**
 * Height in UI pixels of one line of in-game text: all the font needs, from
 * the ring on a capital to the lowest tail. A picture this tall cuts nothing.
 */
export const PIXEL_LINE_HEIGHT = ascent + descent

/**
 * Draw one line in the pixel font, in the context's fill colour. `x` and `y`
 * are the top left of its {@link PIXEL_LINE_HEIGHT} tall line in UI pixels,
 * one UI pixel being `k` device pixels; `maxWidth` squeezes a longer line where
 * the canvas can.
 */
export function drawPixelText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  k: number,
  maxWidth?: number,
): void {
  ctx.font = `${size * k}px "${PIXEL_FONT_FAMILY}", sans-serif`
  ctx.textBaseline = 'alphabetic'
  // The canvas's own ascent, not the font's: the maker's canvas places the
  // baseline by an ascent that changes with the person's language, and only
  // the same number takes that out again.
  const baseline = Math.round(y * k) + ctx.measureText(text).fontBoundingBoxAscent
  ctx.fillText(text, Math.round(x * k), baseline, maxWidth && maxWidth * k)
}
