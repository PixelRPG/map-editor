import { context2d } from './canvas-2d.ts'

export interface SheetPixels {
  width: number
  data: ImageData
  words: Uint32Array
}

const sourcePixels = new WeakMap<object, SheetPixels | null>()

/**
 * Pixels of a sprite sheet, read once. Drawing tile by tile with
 * `drawImage` would make the GJS canvas convert the WHOLE sheet per call
 * (~370 ms per chunk), so chunks are composed from this copy instead.
 */
export function pixelsOf(image: CanvasImageSource & { width: number; height: number }): SheetPixels | null {
  const cached = sourcePixels.get(image)
  if (cached !== undefined) return cached
  let data: SheetPixels | null = null
  const canvas = document.createElement('canvas') as HTMLCanvasElement
  canvas.width = image.width
  canvas.height = image.height
  const ctx = context2d(canvas)
  if (ctx) {
    ctx.drawImage(image, 0, 0)
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const bytes = img.data
    data = { width: img.width, data: img, words: new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.length >> 2) }
  }
  sourcePixels.set(image, data)
  return data
}

/** Alpha below this is a hole: a hair off 255 is a lossy picture, not a gap. */
const OPAQUE_FLOOR = 250

/** Whether nothing shows through a pixel. */
export const isOpaque = (word: number): boolean => word >>> 24 >= OPAQUE_FLOOR

/** Whether any pixel of `area` lets something through. */
export function hasTransparency(
  image: CanvasImageSource & { width: number; height: number },
  area: { x: number; y: number; width: number; height: number },
): boolean {
  const pixels = pixelsOf(image)
  if (!pixels) return false
  const right = Math.min(area.x + area.width, pixels.width)
  const bottom = Math.min(area.y + area.height, pixels.data.height)
  for (let y = area.y; y < bottom; y++) {
    for (let x = area.x; x < right; x++) {
      if (!isOpaque(pixels.words[y * pixels.width + x])) return true
    }
  }
  return false
}
