import type { PixelRows } from '@pixelrpg/engine'
import type Gdk from '@girs/gdk-4.0'

import { textureOf } from '../widgets/cast/drawing-picture.ts'

const CHANNELS = 4

/** A picture written down as rows of letters, each of its pixels `size` wide, in the middle of a square: beside each other all begin at the same place. */
export function pixelTexture({ rows, colours }: PixelRows, size: number): Gdk.Texture {
  const [width, height] = [rows[0].length, rows.length]
  const side = Math.max(width, height)
  const [left, top] = [(side - width) >> 1, (side - height) >> 1]
  const edge = side * size
  const bytes = new Uint8Array(edge * edge * CHANNELS)
  for (let y = 0; y < edge; y++) {
    for (let x = 0; x < edge; x++) {
      const colour = colours[rows[Math.floor(y / size) - top]?.[Math.floor(x / size) - left] ?? '']
      if (colour) bytes.set([...rgbOf(colour), 255], (y * edge + x) * CHANNELS)
    }
  }
  return textureOf({ data: bytes, width: edge, height: edge })
}

/** Of a colour written as `#rrggbb`. */
const rgbOf = (colour: string) => [1, 3, 5].map((at) => Number.parseInt(colour.slice(at, at + 2), 16))
