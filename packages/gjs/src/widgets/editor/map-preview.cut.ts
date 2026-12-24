import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'

import type { DrawOp } from './map-preview.ops.ts'

const BYTES_PER_PIXEL = 4

/**
 * Cuts single sprites out of their sheets, each only once.
 *
 * Without a graphics card GTK reads a texture back in full for every tile
 * drawn from it: a map of 20,000 tiles drawn from whole sheets held the main
 * loop for seconds. A cut shares the memory of its sheet, so it costs nothing.
 */
export class SpriteCutter {
  private readonly sheets = new Map<Gdk.Texture, { bytes: GLib.Bytes; stride: number; format: Gdk.MemoryFormat }>()
  private readonly sprites = new Map<Gdk.Texture, Map<string, Gdk.Texture | null>>()

  /** The sprite of `op` as a texture of its own; `null` when it does not lie in its sheet. */
  cut({ texture, sx, sy, sw, sh }: DrawOp): Gdk.Texture | null {
    let ofSheet = this.sprites.get(texture)
    if (!ofSheet) {
      ofSheet = new Map()
      this.sprites.set(texture, ofSheet)
    }
    const key = `${sx},${sy},${sw},${sh}`
    let sprite = ofSheet.get(key)
    if (sprite === undefined) {
      sprite = this.take(texture, sx, sy, sw, sh)
      ofSheet.set(key, sprite)
    }
    return sprite
  }

  private take(texture: Gdk.Texture, x: number, y: number, declaredW: number, declaredH: number): Gdk.Texture | null {
    // A sheet can name tiles its picture no longer reaches.
    const w = Math.min(declaredW, texture.get_width() - x)
    const h = Math.min(declaredH, texture.get_height() - y)
    if (x < 0 || y < 0 || w <= 0 || h <= 0) return null
    const { bytes, stride, format } = this.pixels(texture)
    const start = y * stride + x * BYTES_PER_PIXEL
    const length = (h - 1) * stride + w * BYTES_PER_PIXEL
    return Gdk.MemoryTexture.new(w, h, format, GLib.Bytes.new_from_bytes(bytes, start, length), stride)
  }

  private pixels(texture: Gdk.Texture) {
    let sheet = this.sheets.get(texture)
    if (!sheet) {
      const downloader = Gdk.TextureDownloader.new(texture)
      const format = Gdk.MemoryFormat.R8G8B8A8_PREMULTIPLIED
      downloader.set_format(format)
      const [bytes, stride] = downloader.download_bytes()
      sheet = { bytes, stride, format }
      this.sheets.set(texture, sheet)
    }
    return sheet
  }
}
