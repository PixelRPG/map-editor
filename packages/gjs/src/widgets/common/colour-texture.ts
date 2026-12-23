import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'

/** A square of one colour, for where a picture is wanted and there is only a colour. */
export function colourTexture(colour: string, size = 16): Gdk.Texture {
  const rgba = new Gdk.RGBA()
  rgba.parse(colour)
  const pixel = [rgba.red, rgba.green, rgba.blue, rgba.alpha].map((part) => Math.round(part * 255))
  const bytes = new Uint8Array(size * size * 4)
  for (let i = 0; i < bytes.length; i++) bytes[i] = pixel[i % 4]
  return Gdk.MemoryTexture.new(size, size, Gdk.MemoryFormat.R8G8B8A8, new GLib.Bytes(bytes), size * 4)
}
