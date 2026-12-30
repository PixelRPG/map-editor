import { Animation, type Graphic, Sprite } from 'excalibur'
import { pixelsOf, type SheetPixels } from './sheet-pixels.ts'
import type { UiRect } from './ui-anchor.ts'

/** Alpha up to this is nothing one sees: the breath of a shadow around a figure. */
export const FAINT = 32

const ALL: UiRect = { x: 0, y: 0, width: 1, height: 1 }

const known = new WeakMap<object, Map<string, UiRect>>()

/**
 * The part of `graphic` with something drawn on it, in shares of the whole
 * picture. The frame of a figure is often much higher than the figure, and
 * whoever stands behind that empty room is not hidden. All of it where nobody
 * can look into the picture.
 */
export function inkOf(graphic: Graphic): UiRect {
  const shown = graphic instanceof Animation ? graphic.currentFrame?.graphic : graphic
  if (!(shown instanceof Sprite) || !shown.image.isLoaded) return ALL
  const image = shown.image.image
  const { x, y, width, height } = shown.sourceView
  const key = `${x},${y},${width},${height}`
  const ofImage = known.get(image) ?? new Map<string, UiRect>()
  known.set(image, ofImage)
  let ink = ofImage.get(key)
  if (!ink) {
    const pixels = pixelsOf(image)
    ink = pixels ? inkIn(pixels, { x, y, width, height }) : ALL
    ofImage.set(key, ink)
  }
  const isFlipped = shown.flipHorizontal !== (shown !== graphic && graphic.flipHorizontal)
  return isFlipped ? { ...ink, x: 1 - ink.x - ink.width } : ink
}

/** Where something is drawn in `area` of a sheet, in shares of the area. */
export function inkIn({ words, width: rowLength }: Pick<SheetPixels, 'words' | 'width'>, area: UiRect): UiRect {
  let [left, top, right, bottom] = [area.width, area.height, 0, 0]
  for (let y = 0; y < area.height; y++) {
    for (let x = 0; x < area.width; x++) {
      if (words[(area.y + y) * rowLength + area.x + x] >>> 24 <= FAINT) continue
      left = Math.min(left, x)
      right = Math.max(right, x + 1)
      top = Math.min(top, y)
      bottom = y + 1
    }
  }
  if (right === 0) return { x: 0, y: 0, width: 0, height: 0 }
  return {
    x: left / area.width,
    y: top / area.height,
    width: (right - left) / area.width,
    height: (bottom - top) / area.height,
  }
}
