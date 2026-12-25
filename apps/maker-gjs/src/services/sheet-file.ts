import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import type { SpriteSetData } from '@pixelrpg/engine'
import { pixelsOf, textureOf } from '@pixelrpg/gjs/drawing-picture'
import { relaidSheet } from '@pixelrpg/gjs/sheet-layout'

/** No sheet of drawings gets here; a friend's app must not make ours fill the memory. */
const MOST_PIXELS = 4096 * 4096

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
  if (to.columns * to.spriteWidth * to.rows * to.spriteHeight > MOST_PIXELS) return null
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
