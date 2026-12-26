import Gdk from '@girs/gdk-4.0'

/**
 * What a renderer drew, as a picture that needs no graphics card any more.
 *
 * One that stays on the card is freed whenever the garbage collector comes by,
 * and GTK makes its own graphics context current for that, in the middle of
 * whatever our code does then. An engine that was being built went on in the
 * wrong context, and its map stayed blank. So nothing we draw is left to the
 * collector while it is on the card: call this for what is kept, and
 * `run_dispose()` for the rest.
 */
export function offTheCard(drawn: Gdk.Texture, isOnCard = drawn instanceof Gdk.GLTexture): Gdk.Texture {
  if (!isOnCard) return drawn
  const downloader = Gdk.TextureDownloader.new(drawn)
  const format = Gdk.MemoryFormat.R8G8B8A8_PREMULTIPLIED
  downloader.set_format(format)
  const [bytes, stride] = downloader.download_bytes()
  const kept = Gdk.MemoryTexture.new(drawn.get_width(), drawn.get_height(), format, bytes, stride)
  drawn.run_dispose()
  return kept
}
