import Gdk from '@girs/gdk-4.0'

/**
 * What a renderer drew, as a picture that needs no graphics card any more.
 *
 * One that stays on the card takes its memory until the garbage collector comes
 * by, and the collector does not see how large it is. So nothing we draw is left
 * to it while it is on the card: call this for what is kept, and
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
