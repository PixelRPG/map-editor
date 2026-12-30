import type { Graphic } from 'excalibur'
import type { FigureLayer } from '../components/figure-layers.component.ts'
import { itemPixels, pictureOfPixels, shrunk } from './small-picture.ts'

/** How wide a hat is at most, in shares of the head: item pictures fill a tile, and so does a whole child. */
const WIDEST = 0.8
/** So much of a hat is over the hair, in shares of its height: it sits on a head and does not stand on it. */
const DOWN_IN_THE_HAIR = 0.27

/**
 * The picture of a hat on a head `headWidth` px wide, for somebody without a sheet of their own for it:
 * the item itself, made smaller, the same from all sides. `null` where nobody can look into the picture.
 */
export function hatLayer(item: Graphic, headWidth: number): FigureLayer | null {
  const seen = itemPixels(item)
  if (!seen || headWidth <= 0) return null
  const { pixels, ink } = seen
  const scale = Math.min(1, (WIDEST * headWidth) / Math.max(ink.width, ink.height))
  const sizeOf = (px: number) => Math.max(1, Math.round(px * scale))
  const [width, height] = [sizeOf(ink.width), sizeOf(ink.height)]
  const picture = pictureOfPixels(shrunk(pixels, ink, width, height))
  if (!picture) return null
  // It is drawn in the upper left of its picture, which may be a pixel larger.
  return {
    picture,
    at: 'head',
    x: (picture.width - width) / 2,
    y: Math.max(1, Math.round(height * DOWN_IN_THE_HAIR)) - height + picture.height / 2,
  }
}
