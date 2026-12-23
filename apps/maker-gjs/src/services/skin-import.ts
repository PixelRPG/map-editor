import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import { isSkinFile, pngSize, SKIN_SHEET_SIZE, type SkinPicture } from '@pixelrpg/engine'

/** Why a file cannot be the picture of the windows. */
export type SkinFileProblem =
  | { readonly kind: 'no-picture' }
  | { readonly kind: 'wrong-size'; readonly width: number; readonly height: number }

/**
 * Turn the file somebody picked into the one that goes into the project. It is
 * decoded and written anew, which proves that it can be drawn and leaves
 * behind whatever else a paint program put into it.
 */
export function importSkinFile(bytes: Uint8Array): Uint8Array | SkinFileProblem {
  const size = pngSize(bytes)
  if (!size) return { kind: 'no-picture' }
  if (size.width !== SKIN_SHEET_SIZE.width || size.height !== SKIN_SHEET_SIZE.height) {
    return { kind: 'wrong-size', ...size }
  }
  try {
    const png = Gdk.Texture.new_from_bytes(new GLib.Bytes(bytes)).save_to_png_bytes().get_data()
    return png && isSkinFile(png) ? png : { kind: 'no-picture' }
  } catch {
    return { kind: 'no-picture' }
  }
}

/** A sheet as a PNG file, to paint on. */
export function skinTemplate({ width, height, data }: SkinPicture): Uint8Array {
  const bytes = new GLib.Bytes(new Uint8Array(data.buffer, data.byteOffset, data.byteLength))
  const texture = Gdk.MemoryTexture.new(width, height, Gdk.MemoryFormat.R8G8B8A8, bytes, width * 4)
  return texture.save_to_png_bytes().get_data() ?? new Uint8Array()
}
