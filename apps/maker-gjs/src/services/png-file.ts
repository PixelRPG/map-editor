import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import { pngSize } from '@pixelrpg/engine'

/**
 * `bytes` as a PNG, for somebody else's computer, which takes no other
 * picture. An imported sheet is always called `.png`, whatever kind of picture
 * was chosen. Bytes that are no picture come back as they are.
 */
export function asPng(bytes: Uint8Array): Uint8Array {
  if (pngSize(bytes)) return bytes
  try {
    return Gdk.Texture.new_from_bytes(new GLib.Bytes(bytes)).save_to_png_bytes().get_data() ?? bytes
  } catch {
    return bytes
  }
}
