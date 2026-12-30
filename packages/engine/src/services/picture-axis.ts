import { type Graphic, Sprite } from 'excalibur'
import { FAINT } from './picture-ink.ts'
import { pixelsOf, type SheetPixels } from './sheet-pixels.ts'
import type { UiRect } from './ui-anchor.ts'

/**
 * So many times longer than wide a thing has to be before it has a far end. Of the pictures we
 * ship a can is 1.35, soap bubbles are 1.5, a candle is 1.7, a spoon 2.8 and a sword 3.3.
 */
const CLEARLY_LONGER = 1.6

/** How a picture lies: how many times longer than wide it is, and where its higher end points, in radians, clockwise from the right. */
export interface PictureAxis {
  readonly longer: number
  readonly pointing: number
}

/** The axis along which what is drawn in `area` is longest, by the second moments of its pixels; `null` where nothing is drawn. */
export function axisOf(
  { words, width: rowLength }: Pick<SheetPixels, 'words' | 'width'>,
  area: UiRect,
): PictureAxis | null {
  let [count, sumX, sumY, sumXX, sumYY, sumXY] = [0, 0, 0, 0, 0, 0]
  for (let y = 0; y < area.height; y++) {
    for (let x = 0; x < area.width; x++) {
      if (words[(area.y + y) * rowLength + area.x + x] >>> 24 <= FAINT) continue
      count++
      sumX += x
      sumY += y
      sumXX += x * x
      sumYY += y * y
      sumXY += x * y
    }
  }
  if (count === 0) return null
  const [midX, midY] = [sumX / count, sumY / count]
  // A pixel is a square and no point, so a line one pixel wide has a width, too.
  const xx = sumXX / count - midX * midX + 1 / 12
  const yy = sumYY / count - midY * midY + 1 / 12
  const xy = sumXY / count - midX * midY
  const spread = Math.hypot((xx - yy) / 2, xy)
  const middle = (xx + yy) / 2
  const along = Math.atan2(2 * xy, xx - yy) / 2
  return {
    longer: Math.sqrt((middle + spread) / (middle - spread)),
    // y grows downwards: of the two ends the one that is higher.
    pointing: along > 0 ? along - Math.PI : along,
  }
}

/**
 * Where the far end of a long thing points on its picture, in radians, clockwise from the right:
 * the end that is higher, for the lower one is in the hand. `null` for a thing that is not clearly
 * longer than wide, and where nobody can look into the picture.
 *
 * It asks the picture and no convention, because an imported one keeps none. A thing drawn with its
 * handle up, as a key or a broom that stands on its bristles, is therefore held by the wrong end.
 */
export function farEndOf(graphic: Graphic): number | null {
  if (!(graphic instanceof Sprite) || !graphic.image.isLoaded) return null
  let pixels: SheetPixels | null
  try {
    pixels = pixelsOf(graphic.image.image)
  } catch {
    // A browser keeps the pixels of a picture from elsewhere to itself.
    return null
  }
  const axis = pixels && axisOf(pixels, graphic.sourceView)
  return axis && axis.longer >= CLEARLY_LONGER ? axis.pointing : null
}
