import Gdk from '@girs/gdk-4.0'
import GdkPixbuf from '@girs/gdkpixbuf-2.0'
import { type GameProjectResource, resolveTitle } from '@pixelrpg/engine'

/** Where the title picture of the game lies, or `null` when it has none. */
export function titlePicturePath(resource: GameProjectResource): string | null {
  const image = resolveTitle(resource.data.startup?.title).image
  return image ? resource.resolvePath(image.path) : null
}

/** The title picture with its own size, small enough for a card; `null` when there is none that can be read. */
export function titleTexture(path: string | null, maxEdge: number) {
  if (!path) return null
  try {
    const [, width, height] = GdkPixbuf.Pixbuf.get_file_info(path)
    const small = GdkPixbuf.Pixbuf.new_from_file_at_size(path, Math.min(width, maxEdge), Math.min(height, maxEdge))
    return small ? { texture: Gdk.Texture.new_for_pixbuf(small), mapWidth: width, mapHeight: height } : null
  } catch (error) {
    console.warn('[MapPreview] Cannot read the title picture:', error)
    return null
  }
}
