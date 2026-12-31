import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import { MAX_PICTURE_SIDE, pngSize, type SpriteSetData } from '@pixelrpg/engine'
import { isClear, type Picture, type PixelChange, rgbaOf } from '@pixelrpg/drawing'
import { pixelsOf, textureOf } from '@pixelrpg/gjs/drawing-picture'
import { placeOf, relaidSheet, sheetSize } from '@pixelrpg/gjs/sheet-layout'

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
  if (![from, to].every(isOfSize)) return null
  // Small files can hold huge pictures, so they are measured together before one is opened. Those of a figure fit on a sheet.
  const measures = pictures.map(({ png }) => pngSize(png))
  const area = measures.reduce((sum, size) => sum + (size ? size.width * size.height : Number.POSITIVE_INFINITY), 0)
  if (area > MAX_PICTURE_SIDE ** 2) return null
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

/** No larger than what a friend takes; and a friend's app must not make ours fill the memory. */
function isOfSize(grid: SpriteSetData): boolean {
  const size = sheetSize(grid)
  return size !== null && Math.max(size.width, size.height) <= MAX_PICTURE_SIDE
}

const read = (bytes: Uint8Array) => pixelsOf(Gdk.Texture.new_from_bytes(new GLib.Bytes(bytes)))

/** These pictures of a sheet, `null` when the file lacks one of them. Windows into its pixels, not copies. */
export function readPictures(image: Uint8Array, sheet: SpriteSetData, ids: readonly number[]): Picture[] | null {
  try {
    const all = read(image)
    const pictures = ids.map((id) => windowOf(all, sheet, id))
    return pictures.every((picture) => picture !== null) ? pictures : null
  } catch (error) {
    console.warn('[readPictures] a picture cannot be read:', error)
    return null
  }
}

/**
 * The places of a sheet that have something drawn in them and no number: a
 * sheet from elsewhere can have more pictures than its descriptor names.
 */
export function unnamedPictures(image: Uint8Array, sheet: SpriteSetData): ReadonlySet<number> {
  if (!isOfSize(sheet)) return new Set()
  try {
    const all = read(image)
    const named = new Set(sheet.sprites.map(({ row, col }) => row * sheet.columns + col))
    const places = Array.from({ length: sheet.columns * sheet.rows }, (_, id) => id).filter((id) => !named.has(id))
    return new Set(
      places.filter((id) => {
        const picture = windowOf(all, sheet, id)
        return picture !== null && !isClear(picture)
      }),
    )
  } catch (error) {
    console.warn('[unnamedPictures] a picture cannot be read:', error)
    return new Set()
  }
}

/**
 * The picture of a sheet with what `edit` makes of those called `ids`, and every
 * other pixel as it was. `null` when nothing changed, or when one of them cannot
 * be read: then `edit` is not asked.
 */
export function editedPictures(
  image: Uint8Array,
  sheet: SpriteSetData,
  ids: readonly number[],
  edit: (picture: Picture, id: number) => PixelChange,
): Uint8Array | null {
  try {
    const all = read(image)
    const pictures = ids.map((id) => windowOf(all, sheet, id))
    if (!pictures.every((picture) => picture !== null)) return null
    const changes = pictures.map((picture, at) => ({ id: ids[at], cells: edit(picture, ids[at]).cells }))
    if (changes.every(({ cells }) => cells.length === 0)) return null
    const data = Uint8Array.from(all.data)
    const stride = all.stride ?? all.width * 4
    for (const { id, cells } of changes) {
      const { x: left, y: top } = placeOf(sheet, id)
      for (const [x, y, colour] of cells) {
        data.set(colour === null ? [0, 0, 0, 0] : rgbaOf(colour), (top + y) * stride + (left + x) * 4)
      }
    }
    return textureOf({ ...all, data })
      .save_to_png_bytes()
      .get_data()
  } catch (error) {
    console.warn('[editedPictures] a picture cannot be read:', error)
    return null
  }
}

function windowOf(all: ReturnType<typeof read>, sheet: SpriteSetData, id: number): Picture | null {
  if (!sheetSize(sheet)) return null
  const { x, y, width, height } = placeOf(sheet, id)
  if (x + width > all.width || y + height > all.height) return null
  const stride = all.stride ?? all.width * 4
  return { data: all.data.subarray(y * stride + x * 4), width, height, stride }
}
