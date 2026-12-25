import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import { MAX_PICTURE_SIDE, pngSize, type SpriteSetData } from '@pixelrpg/engine'
import { pixelsOf, textureOf } from '@pixelrpg/gjs/drawing-picture'
import { relaidSheet, sheetSize } from '@pixelrpg/gjs/sheet-layout'

/**
 * The picture of a sheet, cut as `from` says, as it is with `pictures` in it
 * and the cells of `to`. `null` when one of them cannot be read.
 */
export function regrownSheet(
  image: Uint8Array,
  from: SpriteSetData,
  to: SpriteSetData,
  pictures: readonly { readonly id: number; readonly png: Uint8Array }[],
): Uint8Array | null {
  for (const grid of [from, to]) {
    const size = sheetSize(grid)
    // No larger than what a friend takes; and a friend's app must not make ours fill the memory.
    if (!size || Math.max(size.width, size.height) > MAX_PICTURE_SIDE) return null
  }
  // Small files can hold huge pictures, so they are measured together before one is opened. Those of a figure fit on a sheet.
  const measures = pictures.map(({ png }) => pngSize(png))
  const area = measures.reduce((sum, size) => sum + (size ? size.width * size.height : Number.POSITIVE_INFINITY), 0)
  if (area > MAX_PICTURE_SIDE ** 2) return null
  const read = (bytes: Uint8Array) => pixelsOf(Gdk.Texture.new_from_bytes(new GLib.Bytes(bytes)))
  try {
    const added = new Map(pictures.map(({ id, png }) => [id, read(png)]))
    return textureOf(relaidSheet(read(image), from, to, added))
      .save_to_png_bytes()
      .get_data()
  } catch (error) {
    console.warn('[regrownSheet] a picture cannot be read:', error)
    return null
  }
}
