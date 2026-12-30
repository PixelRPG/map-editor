import { type Graphic, Sprite } from 'excalibur'
import { context2d } from './canvas-2d.ts'
import { FAINT, inkOf } from './picture-ink.ts'
import { CanvasPicture } from './pixel-picture.ts'
import { pixelsOf, type SheetPixels } from './sheet-pixels.ts'
import type { UiRect } from './ui-anchor.ts'

/** Pixels of a small picture, row by row. */
export interface Pixels {
  readonly words: Uint32Array
  readonly width: number
  readonly height: number
}

/** The picture of an item, and all that can be read off it. */
export interface ItemPixels {
  readonly pixels: SheetPixels
  /** Where in its sheet it is. */
  readonly area: UiRect
  /** Where in its sheet something is drawn, in whole px. */
  readonly ink: UiRect
}

/** `null` where nobody can look into the picture, or nothing is on it. */
export function itemPixels(item: Graphic): ItemPixels | null {
  if (!(item instanceof Sprite) || !item.image.isLoaded || typeof document === 'undefined') return null
  let pixels: SheetPixels | null
  try {
    pixels = pixelsOf(item.image.image)
  } catch {
    // A browser keeps the pixels of a picture from elsewhere to itself.
    return null
  }
  const area = item.sourceView
  const { x, y, width, height } = pixels ? inkOf(item) : { x: 0, y: 0, width: 0, height: 0 }
  if (!pixels || width === 0) return null
  const ink = {
    x: area.x + Math.round(x * area.width),
    y: area.y + Math.round(y * area.height),
    width: Math.round(width * area.width),
    height: Math.round(height * area.height),
  }
  return { pixels, area, ink }
}

/** Whether one sees anything of a pixel. */
export const isInk = (word: number) => word >>> 24 > FAINT

/**
 * `area` of a sheet in `width` by `height` pixels. Each has the colour that fills most of the ground it
 * stands for, and never a mixture: so it stays pixel art in the colours it was drawn in.
 */
export function shrunk(
  { words, width: row }: Pick<SheetPixels, 'words' | 'width'>,
  area: UiRect,
  width: number,
  height: number,
): Pixels {
  const small = new Uint32Array(width * height)
  const [stepX, stepY] = [area.width / width, area.height / height]
  const shareOf = (at: number, from: number, to: number) => Math.min(at + 1, to) - Math.max(at, from)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [left, right, top, bottom] = [x * stepX, (x + 1) * stepX, y * stepY, (y + 1) * stepY]
      const ground = new Map<number, number>()
      for (let sy = Math.floor(top); sy < Math.min(area.height, bottom - 1e-9); sy++) {
        for (let sx = Math.floor(left); sx < Math.min(area.width, right - 1e-9); sx++) {
          const word = words[(area.y + sy) * row + area.x + sx]
          const colour = isInk(word) ? word : 0
          ground.set(colour, (ground.get(colour) ?? 0) + shareOf(sx, left, right) * shareOf(sy, top, bottom))
        }
      }
      let [most, best] = [0, 0]
      for (const [colour, share] of ground) if (share > most + 1e-9) [most, best] = [share, colour]
      small[y * width + x] = best
    }
  }
  return { words: small, width, height }
}

/** Such pixels to be drawn; `null` where nothing can be. */
export function pictureOfPixels({ words, width, height }: Pixels): Graphic | null {
  const canvas = document.createElement('canvas') as HTMLCanvasElement
  // An even number each way, or the middle of the picture lies between two pixels of the map.
  canvas.width = width + (width % 2)
  canvas.height = height + (height % 2)
  const ctx = context2d(canvas)
  if (!ctx) return null
  const image = ctx.createImageData(width, height)
  image.data.set(new Uint8ClampedArray(words.buffer, words.byteOffset, words.byteLength))
  ctx.putImageData(image, 0, 0)
  return new CanvasPicture(canvas)
}
