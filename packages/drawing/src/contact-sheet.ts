import { type Colour, rgbaOf } from './colour.ts'
import type { Picture } from './picture.ts'

export interface ContactSheetOptions {
  /** Edge of one pixel, in pixels of the answer. Default 6. */
  readonly scale?: number
  /** Between the pictures and around them, in pixels of the pictures. Default 2. */
  readonly gap?: number
  /** What the pictures stand on. Default a grass green, for a figure is looked at on the ground it walks on. */
  readonly ground?: Colour
}

const GRASS: Colour = '#6db34f'

/**
 * Several pictures at one look, row by row, without lines or numbers: the views of a figure, or
 * before and after. Smaller ones stand at the lower edge of their row, as figures do.
 */
export function contactSheet(
  rows: readonly (readonly Picture[])[],
  { scale = 6, gap = 2, ground = GRASS }: ContactSheetOptions = {},
): Picture {
  const heights = rows.map((row) => Math.max(0, ...row.map(({ height }) => height)))
  const columns = Math.max(0, ...rows.map(({ length }) => length))
  const widths = Array.from({ length: columns }, (_, i) => Math.max(0, ...rows.map((row) => row[i]?.width ?? 0)))
  const long = (lengths: readonly number[]) => lengths.reduce((sum, length) => sum + length + gap, gap)
  const [width, height] = [long(widths) * scale, long(heights) * scale]
  const data = new Uint8Array(width * height * 4)
  const under = rgbaOf(ground)
  for (let at = 0; at < data.length; at += 4) data.set([under[0], under[1], under[2], 255], at)
  rows.forEach((row, line) => {
    row.forEach((picture, i) => {
      const left = long(widths.slice(0, i))
      const top = long(heights.slice(0, line)) + heights[line] - picture.height
      paint({ data, width }, picture, { left, top, scale })
    })
  })
  return { data, width, height }
}

function paint(
  onto: { readonly data: Uint8Array; readonly width: number },
  { data, width, height, stride = width * 4 }: Picture,
  { left, top, scale }: { readonly left: number; readonly top: number; readonly scale: number },
): void {
  for (let y = 0; y < height * scale; y++) {
    for (let x = 0; x < width * scale; x++) {
      const from = Math.floor(y / scale) * stride + Math.floor(x / scale) * 4
      const to = ((top * scale + y) * onto.width + left * scale + x) * 4
      const share = data[from + 3] / 255
      for (let part = 0; part < 3; part++) {
        onto.data[to + part] = Math.round(data[from + part] * share + onto.data[to + part] * (1 - share))
      }
    }
  }
}
