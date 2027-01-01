/** Pixels as they are kept: one word each, so that two pictures are compared and copied at once. */
export interface PixelWords {
  readonly width: number
  readonly height: number
  readonly words: Uint32Array
}

export interface PixelArea {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** Copy `part` of `from`, or all of it, to a place in `to`. */
export function layWords(
  from: PixelWords,
  to: PixelWords,
  x: number,
  y: number,
  part: PixelArea = { x: 0, y: 0, width: from.width, height: from.height },
): void {
  for (let row = 0; row < part.height; row++) {
    const at = (part.y + row) * from.width + part.x
    to.words.set(from.words.subarray(at, at + part.width), (y + row) * to.width + x)
  }
}

export const areSameWords = (one: PixelWords, other: PixelWords): boolean =>
  one.width === other.width && one.height === other.height && one.words.every((word, i) => word === other.words[i])

/** Whether two pictures of one size look the same in `area`. */
export function areSameIn(area: PixelArea, one: PixelWords, other: PixelWords): boolean {
  for (let y = area.y; y < area.y + area.height; y++) {
    for (let at = y * one.width + area.x; at < y * one.width + area.x + area.width; at++) {
      if (one.words[at] !== other.words[at]) return false
    }
  }
  return true
}
